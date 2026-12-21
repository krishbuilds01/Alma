# Alma Recommendation Engine — Technical Specification & Architecture

> **Module:** M4 (Mentor Discovery & Matching)  
> **Repository:** `Alumni-Mentorship-and-Career-Network`  
> **Architecture:** 4-Stage Funnel (Eligibility Filtering $\to$ Hybrid + BGE Semantic Retrieval $\to$ 9-Factor Ranking $\to$ MMR Diversity & Explanations)  
> **ML Service:** Python FastAPI + FastEmbed (`BAAI/bge-small-en-v1.5`, 384-d ONNX CPU) + SQLite (`backend/data/alma_profiles.db`)

---

## 1. Executive Summary & Product Objective

The **Alma Recommendation Engine** is an outcome-driven, explainable mentorship matching system designed to connect university students with verified alumni mentors.

Traditional directory searches rank alumni solely based on static profile keyword overlap. Alma's engine pairs a **Next.js TypeScript 4-stage pipeline** (`src/lib/recommendation/`) with a separately deployed **Python FastAPI BGE ML microservice** (`backend/`, hosted on Render via `render.yaml`):

> *"Recommend the alumni mentor who is best positioned to help a particular student achieve a particular academic or career goal."*

### Key Tenets:
1. **Request-Centric Matching**: A student's static profile is separated from their specific learning objectives (`MentorshipGoalRequest`). Each request generates tailored recommendations.
2. **Real 384-d BGE Semantic Inference + Local Fallback**: Dense vectors (`BAAI/bge-small-en-v1.5`, 384-d float32 via FastEmbed ONNX CPU) are pre-computed in SQLite (`alma_profiles.db`) and queried over HTTP (`POST /api/mentors/search`, `2500ms` timeout, `20s` circuit breaker). When offline or degraded, retrieval degrades cleanly to local skill/keyword matching (`mlServiceAvailable: false`).
3. **Hard Eligibility Guarantees**: Absolute protection of mentor capacity invariants (`available_slots > 0`), verification checks, and tenant isolation before computing similarity.
4. **Deterministic 9-Factor Scoring**: Transparent 9-component ranking combining semantic similarity (`45%`), skill coverage (`20%`), career relevance (`10%`), interest alignment (`5%`), mentoring capability (`5%`), Gaussian seniority (`5%`), availability (`5%`), Laplace reliability (`2.5%`), and Bayesian ratings (`2.5%`).
5. **Diversity & Zero-Hallucination Explanations**: Maximal Marginal Relevance (MMR, $\lambda = 0.75$) prevents employer monopolies, and every score is backed by verified database facts.

---

## 2. System Architecture & The 4-Stage Funnel

```mermaid
flowchart TD
    subgraph Input
        A["Mentee Goal Request / Profile"]
        M["Mentor Candidate Pool (Database)"]
    end

    subgraph "Stage 1: Hard Eligibility Filters"
        B["Verification & Tenant Scoping"]
        C["Capacity Invariant Calculation<br/>available_slots = max - active - pending"]
        D["Duplicate Request & Active Relationship Guard"]
    end

    subgraph "Stage 2: Hybrid + BGE Semantic Retrieval"
        E["Structured Pseudo-Document Generation"]
        F["FastAPI BGE Service (BAAI/bge-small-en-v1.5, 384-d)"]
        G["Canonical Skill Taxonomy & Synonym Normalization"]
        H["Candidate Pool Truncation (retrievalCandidatePoolSize = 75)"]
    end

    subgraph "Stage 3: 9-Factor Mentorship-Fit Ranking"
        I["Semantic Similarity (45%)"]
        J["Skill Coverage (20%)"]
        K["Career-Path Relevance (10%)"]
        M2["Interest Alignment (5%)"]
        L["Mentoring Capability (5%)"]
        N["Seniority Compatibility (Gaussian 5%)"]
        O["Availability Windows (5%)"]
        P["Laplace Reliability (2.5%)"]
        Q["Bayesian Rating (2.5%)"]
    end

    subgraph "Stage 4: Diversity & Explanations"
        R["MMR Company & Background Diversification"]
        S["Fact-Grounded Evidence Generation"]
        T["Reproducible 9-Dimension Score Breakdown"]
    end

    A --> B
    M --> B
    B --> C --> D --> E
    E --> F & G --> H
    H --> I & J & K & M2 & L & N & O & P & Q
    I & J & K & M2 & L & N & O & P & Q --> R
    R --> S --> T --> U["Final Top Recommendations Output"]
```

---

## 3. Detailed Funnel Stages

### Stage 1: Structured Profiles & Hard Eligibility Filters

Before executing any vector similarity or scoring, the engine applies hard eligibility filters in `src/lib/recommendation/filters.ts`:

1. **Multi-Tenant Scoping**: `mentor.institutionId === mentee.institutionId`.
2. **Verification Guard**: Mentors must have `isVerified === true` and `verificationStatus === "verified"`.
3. **Account Status**: Excludes soft-deleted accounts (`isDeleted !== true`).
4. **Availability Status**: Excludes mentors who are `"stopped"`, `"paused"`, or `"waitlist"`.
5. **Capacity Invariant Guard**:
   $$\text{available\_slots} = \text{total\_capacity} - \text{active\_mentees} - \text{pending\_reservations}$$
   Mentors with $\text{available\_slots} \le 0$ are immediately excluded.
6. **Relationship Guards**: Mentors already mentoring the student or with an active pending request from the student are excluded.
7. **Soft Preferences**: Department, graduation year, and company are **never** used as mandatory exclusion filters; they are evaluated in Stage 3 ranking.

---

### Stage 2: 384-Dimensional Dense Embedding & Hybrid Retrieval

#### Profile Asymmetry & Pseudo-Documents
Students describe aspirations; alumni describe history. In `src/lib/recommendation/pseudo-doc.ts`, we generate symmetric pseudo-documents:
* **Mentee Query Document**: Formatted with BGE search query instruction:
  `"Represent this sentence for searching relevant passages: [MENTEE GOAL REQUEST] Department: ... Target Role: ... Knowledge Gaps: ..."`
* **Mentor Capability Document**:
  `"[MENTOR CAPABILITY PROFILE] Current Role: ... Can Teach: ... Topics Willing to Mentor: ... Experience: ..."`

#### Dense Vector Similarity & FastAPI ML Backend (`backend/`)
* **Model & Dimension**: `BAAI/bge-small-en-v1.5` (`384` dimensions, float32 ONNX CPU via `fastembed` in `backend/app/services/embedding_service.py`).
* **Normalization**: Vectors are strictly $L_2$-normalized ($\|v\|_2 = 1.0$) so cosine similarity equals dot product $\in [-1.0, 1.0]$.
* **FastAPI Endpoints (`backend/app/routes/mentor_routes.py`, authenticated via `X-Alma-Internal-Secret`)**:
  * `GET /api/health` & `GET /api/model-info` — Liveness, SQLite profile counts, and loaded model verification.
  * `POST /api/mentors/search` — Vector retrieval against synced SQLite embeddings (`backend/data/alma_profiles.db`).
  * `POST /api/mentors/sync` & `POST /api/mentors/reembed` — Upsert and hash-deduplicate mentor embeddings on signup/profile updates (`syncedMentorFingerprints`, cap `2000`).
  * `POST /api/embeddings/query` & `POST /api/embeddings/document` — Direct text vectorization.
* **TypeScript Client Fault Tolerance (`src/lib/recommendation/embedding.ts`)**: `2500ms` search timeout (`ALMA_ML_SEARCH_TIMEOUT_MS`), `5000ms` sync timeout (`ALMA_ML_SYNC_TIMEOUT_MS`), and `20,000ms` circuit breaker (`ALMA_ML_CIRCUIT_RESET_MS`). If unavailable, ranking proceeds without failing requests (`mlServiceAvailable: false`, semantic weight zeroed in snapshots).

#### Canonical Skill Taxonomy & Normalization
Located in `src/lib/recommendation/taxonomy.ts`:
* Maps synonyms and acronyms to canonical identifiers:
  * `k8s`, `kube`, `k8s cluster` $\to$ `Kubernetes`
  * `js`, `ecmascript` $\to$ `JavaScript`
  * `ts` $\to$ `TypeScript`
  * `aws cloud`, `amazon web services` $\to$ `AWS`
  * `dsa`, `leetcode` $\to$ `Data Structures and Algorithms`
  * `system design`, `hlld`, `sys design` $\to$ `System Design`
* **Skill Coverage Formula**:
  $$\text{Skill Coverage} = \frac{|\text{Canonical}(\text{RequiredSkills}) \cap \text{Canonical}(\text{MentorCanTeach})|}{|\text{Canonical}(\text{RequiredSkills})|}$$
* **Jaccard Similarity Formula**:
  $$\text{Jaccard}(A, B) = \frac{|A \cap B|}{|A \cup B|}$$

---

### Stage 3: 9-Factor Mentorship-Fit Ranking

In `src/lib/recommendation/ranking.ts`, retrieved candidates (`retrievalCandidatePoolSize = 75`) are evaluated across **9 dimensions** (`ScoreBreakdown` in `types.ts`, preserving raw cosine similarity $\in [-1.0, 1.0]$ and computing the weighted `finalScore`):

$$\text{Final Score} = \sum_{i=1}^{9} w_i \cdot s_i$$

| Component | Default Weight (`DEFAULT_ENGINE_CONFIG`) | Mathematical Formula / Mechanism |
|---|---:|---|
| **Semantic Relevance (`semantic`)** | **45%** | Dot product cosine similarity of 384-d BGE pseudo-documents $\in [-1.0, 1.0]$ |
| **Skill Coverage (`skillCoverage`)** | **20%** | Ratio of student's desired canonical skills that mentor explicitly teaches |
| **Career-Path Relevance (`careerRelevance`)** | **10%** | Token and domain overlap between student target role/industry and mentor role/industry |
| **Interest Alignment (`interestAlignment`)** | **5%** | Overlap between student interests and mentor interests/topics |
| **Mentoring Capability (`mentoringCapability`)** | **5%** | Verified `skillsCanTeach` overlap + `topicsCanMentor` + active mentoring track record |
| **Seniority Compatibility (`seniority`)** | **5%** | Gaussian curve: $S = \exp\left(-\frac{(\Delta - \mu)^2}{2\sigma^2}\right)$ with $\mu = 3.5\text{ yrs}, \sigma = 2.0\text{ yrs}$ |
| **Availability Compatibility (`availability`)**| **5%** | Ratio of overlapping 30+ min time windows on mutual days + meeting mode preference |
| **Reliability (`reliability`)** | **2.5%** | Bayesian Laplace smoothed response rate & session completion rate |
| **Bayesian-Smoothed Rating (`rating`)** | **2.5%** | Shrinkage: $\frac{C \cdot \text{PriorMean} + N \cdot \text{AvgRating}}{C + N}$ ($\text{PriorMean}=4.0, C=3.0$) divided by `5.0` |
| **Total** | **100%** | Configured in `DEFAULT_ENGINE_CONFIG` (plus `EXPERIMENTAL_HYBRID_WEIGHTS`: `65/20/10/5`) |

---

### Stage 4: Diversity Reranking (MMR) & Factual Explanations

#### Maximal Marginal Relevance (MMR)
In `src/lib/recommendation/diversity.ts`, greedy diversification prevents 5 consecutive mentors from the same employer when other relevant options exist:
$$\text{MMR}(d) = \lambda \cdot \text{Score}(d) - (1 - \lambda) \cdot \max_{s \in \text{Selected}} \text{Sim}(d, s)$$
where $\lambda = 0.75$ and:
$$\text{Sim}(d, s) = 0.40 \cdot I(\text{company}_d = \text{company}_s) + 0.30 \cdot I(\text{industry}_d = \text{industry}_s) + 0.30 \cdot \text{Jaccard}(\text{skills}_d, \text{skills}_s)$$

#### Fact-Grounded Evidence
In `src/lib/recommendation/explanations.ts`, recommendations generate explanations strictly using database facts:
* *"Can help you master Go, Kubernetes, and System Design"*
* *"Practical experience as Staff Software Engineer at Stripe"*
* *"Compatible schedule: Sat 10:30–12:00"*
* Transparent `scoreBreakdown` object matching the composite score exactly.

---

## 4. Database Models & Schema Extensions

### 1. `MentorshipGoalRequest` (`src/lib/models/MentorshipGoalRequest.ts`)
```typescript
interface IMentorshipGoalRequest extends Document {
  studentId: mongoose.Types.ObjectId;
  institutionId: string;
  title: string;
  goal: string;
  needs: string[];
  targetRole?: string;
  targetIndustry?: string;
  problemDescription?: string;
  preferredMentoringStyle?: "hands_on" | "strategic" | "structured" | "casual" | "any";
  preferredLanguage?: string;
  meetingPreference?: "remote" | "in_person" | "hybrid";
  availabilitySchedule?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
  status: "active" | "draft" | "fulfilled" | "archived";
}
```

### 2. `RecommendationSnapshot` (`src/lib/models/RecommendationSnapshot.ts`)
```typescript
interface IRecommendationSnapshot extends Document {
  requestId?: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  institutionId: string;
  recommendedMentors: Array<{
    mentorId: mongoose.Types.ObjectId;
    rank: number;
    finalScore: number;
    scoreBreakdown: Record<string, number>;
    reasons: string[];
  }>;
  selectedMentorId?: mongoose.Types.ObjectId;
  requestOutcome: "none" | "requested" | "accepted" | "rejected" | "session_completed" | "goal_achieved";
  weightsUsed: Record<string, number>;
  generatedAt: Date;
}
```

### 3. Non-Breaking Extensions to `User.ts`
* `MentorProfile`: Added `skillsCanTeach`, `topicsCanMentor`, `yearsOfExperience`, `preferredMentoringStyle`, `languages`, `meetingPreference`, `timezone`, `availabilitySchedule`, `reliabilityStats`, and `capabilityEmbedding`.
* `MentorCapacity`: Added `pendingReservations` to protect atomic slots during pending request lifecycles.

---

## 5. API Reference & Code Usage

### 1. Request-Centric Recommendations Endpoint
`POST /api/v1/mentorships/recommendations`

```json
{
  "title": "Prepare for SDE Backend Interviews",
  "goal": "Master distributed systems, microservices, and system design for product companies",
  "needs": ["Go", "Kubernetes", "System Design", "Distributed Systems"],
  "targetRole": "Backend Software Engineer",
  "targetIndustry": "Technology",
  "preferredMentoringStyle": "hands_on",
  "meetingPreference": "remote"
}
```

**Response:**
```json
{
  "success": true,
  "requestId": "6747514a0f44bc753f2001aa",
  "goalRequest": {
    "title": "Prepare for SDE Backend Interviews",
    "needs": ["Go", "Kubernetes", "System Design", "Distributed Systems"]
  },
  "recommendations": [
    {
      "mentorId": "6747514a0f44bc753f200101",
      "name": "Priya Nair",
      "company": "Stripe",
      "jobTitle": "Staff Software Engineer",
      "finalScore": 0.8924,
      "scoreBreakdown": {
        "semantic": 0.88,
        "skillCoverage": 1.0,
        "careerRelevance": 0.90,
        "interestAlignment": 0.75,
        "mentoringCapability": 0.85,
        "seniority": 0.92,
        "availability": 0.85,
        "reliability": 0.96,
        "rating": 0.94
      },
      "reasons": [
        "Can help you master Go, Kubernetes, and System Design",
        "Practical experience as Staff Software Engineer at Stripe",
        "Compatible schedule: Sat 10:00–11:30"
      ],
      "sharedSkills": ["Go", "Kubernetes", "Distributed Systems", "System Design"],
      "remainingSpots": 3
    }
  ],
  "metrics": {
    "timing": {
      "filteringMs": 0.20,
      "retrievalMs": 21.02,
      "rankingMs": 0.63,
      "diversityMs": 6.67,
      "totalMs": 28.57
    }
  }
}
```

### 2. Programmatic Usage in Server Actions
```typescript
import { recommendMentors, MenteeGoalInput, MentorCandidate } from "@/lib/recommendation";

const menteeGoal: MenteeGoalInput = {
  studentId: "user_123",
  targetRole: "Backend Engineer",
  skillsToLearn: ["Go", "Kubernetes"],
  careerGoal: "Pass product company system design interviews",
};

const result = await recommendMentors(menteeGoal, mentorList, {
  limit: 10,
  applyDiversity: true,
});

console.log(result.recommendations); // Top ranked explainable mentors
console.log(result.metrics.timing);  // Execution latency breakdown
```

---

## 6. Automated Verification & Test Suites

The recommendation architecture is covered across both TypeScript unit/E2E suites (`tests/`) and Python FastAPI `pytest` suites (`backend/tests/`):

### TypeScript Test Suites (`pnpm test` / `tsx --test`)
- [`tests/recommendation_engine.test.ts`](../tests/recommendation_engine.test.ts): Hard eligibility filters, canonical taxonomy normalization, 9-factor scoring formulas, MMR diversity, and explanations.
- [`tests/e2e_recommendation.test.ts`](../tests/e2e_recommendation.test.ts): End-to-end 4-stage pipeline integration and circuit-breaker behavior.
- [`tests/ml-health.test.ts`](../tests/ml-health.test.ts): FastAPI URL resolution, secret header validation, and degraded ML probe handling.

### Python ML Service Test Suites (`cd backend && pytest`)
- [`backend/tests/test_embedding_unit.py`](../backend/tests/test_embedding_unit.py): Text normalization and `BAAI/bge-small-en-v1.5` embedding shape verification.
- [`backend/tests/test_recommendation_unit.py`](../backend/tests/test_recommendation_unit.py): SQLite vector storage, fingerprint dedupe, and cosine ranking.
- [`backend/tests/test_integration_bge.py`](../backend/tests/test_integration_bge.py): FastAPI `/api/health`, `/api/mentors/sync`, and `/api/mentors/search` endpoint integration.
