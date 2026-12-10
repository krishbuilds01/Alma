# Alma Semantic Recommendation System (`backend/`)

The `backend/` directory houses Alma's Python **FastAPI** semantic embedding and two-stage hybrid mentor recommendation microservice. It powers mentor discovery and goal-centric matching using **BAAI/bge-small-en-v1.5** (`384`-dimensional `float32` ONNX embeddings on CPU via FastEmbed), vectorized **NumPy** cosine similarity, and persistent **SQLite3** vector storage.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Modules & Dependencies Used](#modules--dependencies-used)
- [Directory Structure](#directory-structure)
- [Two-Stage Recommendation Pipeline](#two-stage-recommendation-pipeline)
  - [Stage A — Hard Eligibility & SQLite Filtering](#stage-a--hard-eligibility--sqlite-filtering)
  - [Stage B — Vectorized Semantic Search & Hybrid Ranking](#stage-b--vectorized-semantic-search--hybrid-ranking)
- [Embedding & Persistence Design](#embedding--persistence-design)
- [API Endpoints](#api-endpoints)
- [Configuration & Environment Variables](#configuration--environment-variables)
- [Setup & Running Locally](#setup--running-locally)
- [CLI Scripts & Evaluation](#cli-scripts--evaluation)
- [Testing](#testing)
- [Integration with Next.js (`src/lib/recommendation`)](#integration-with-nextjs-srclibrecommendation)

---

## Architecture Overview

```mermaid
flowchart TD
    NextJS["Next.js App Router\n(src/lib/recommendation/embedding.ts & retrieval.ts)"]
    API["FastAPI Router (/api/*)\nbackend/app/routes/mentor_routes.py"]
    Parser["Query Parser & Taxonomy\nquery_parser.py + taxonomy.py"]
    DB["SQLite3 Repository (WAL)\nbackend/data/alma_profiles.db"]
    Emb["EmbeddingService (BGE-small-en-v1.5 ONNX)\nLRU Cache + CPUExecutionProvider"]
    Rank["RecommendationService\nVectorized NumPy Cosine + Hybrid Scoring"]

    NextJS -- "POST /api/mentors/sync" --> API
    NextJS -- "POST /api/mentors/search" --> API
    API --> Parser
    API --> DB
    API --> Emb
    Parser --> Rank
    DB -- "Stage A: Eligible mentors + float32 BLOBs" --> Rank
    Emb -- "Query vector (384-d unit float32)" --> Rank
    Rank -- "Top-K ranked mentors + truthful reasons" --> NextJS
```

### Core Design Guarantees
1. **Zero Per-Search Mentor Re-Embedding:** Mentor profile embeddings are precomputed on sync (`POST /api/mentors/sync`) or startup audit (`reembed_outdated_profiles`) and stored as `1536`-byte `float32` BLOBs (`384 * 4` bytes) alongside a SHA-256 `profile_text_hash`. Search requests only embed the student query.
2. **Offline-First Model Loading:** By default (`ALMA_ALLOW_MODEL_DOWNLOAD=false`), FastEmbed loads `BAAI/bge-small-en-v1.5` strictly from `backend/models_cache/` with `local_files_only=True`.
3. **System Invariant 1 (Capacity Protection):** SQLite eligibility queries require `is_active = 1`, `is_verified = 1`, `accepting_requests = 1`, `availability = 'open'`, and `mentee_slots > 0` before any similarity computation.
4. **System Invariant 2 (Privacy Shielding):** `MentorProfileInput` and `format_mentor_profile()` intentionally exclude `email`, `phone`, physical address, and mentor `name` from semantic embeddings so personal contact data never enters vector space and names cannot bias rankings.

---

## Modules & Dependencies Used

Declared in [`backend/requirements.txt`](requirements.txt):

| Package | Version Constraint | Role in Backend |
|---|---|---|
| `fastapi` | `>=0.115.0,<1.0.0` | HTTP API framework, lifespan lifecycle, dependency-free `app.state` wiring, CORS middleware |
| `uvicorn` | `>=0.30.0,<1.0.0` | ASGI server invoked by `scripts/dev.mjs` (`pnpm dev` / `pnpm dev:ml`) |
| `fastembed` | `==0.9.1` | `TextEmbedding` ONNX wrapper loading `BAAI/bge-small-en-v1.5` |
| `onnxruntime` | `>=1.17.0,<1.24.0` | CPU ONNX inference engine (`CPUExecutionProvider`) |
| `numpy` | `>=1.21.0,<2.3.0` | `float32` L2 normalization, vectorized matrix-vector cosine similarity (`matrix @ query_vec`), and `np.argpartition` top-K selection |
| `pydantic` | `>=2.9.0,<3.0.0` | Strict `extra="forbid"` / `extra="ignore"` request and response schema validation |

Standard library modules used include `sqlite3` (WAL-mode persistence), `hashlib` (SHA-256 profile text change detection), `collections.OrderedDict` + `threading.RLock` (thread-safe LRU embedding cache), `re` (NL query extraction & regex boundaries), `dataclasses`, `pathlib`, and `time`.

---

## Directory Structure

```text
backend/
├── requirements.txt                 # Python dependencies (FastAPI, FastEmbed, ONNX Runtime, NumPy, Pydantic)
├── app/
│   ├── __init__.py
│   ├── main.py                      # FastAPI create_app(), lifespan model initialization, startup embedding audit, CORS
│   ├── config.py                    # Settings & RankingWeights dataclasses backed by env vars
│   ├── database/
│   │   ├── __init__.py
│   │   └── db.py                    # MentorDatabase (SQLite WAL, schema migration, float32 BLOB serialization)
│   ├── models/
│   │   ├── __init__.py
│   │   └── profile.py               # Strict Pydantic v2 request/response models
│   ├── routes/
│   │   ├── __init__.py
│   │   └── mentor_routes.py         # /api/health, /api/model-info, /api/mentors/*, /api/embeddings/*
│   ├── services/
│   │   ├── __init__.py
│   │   ├── embedding_service.py     # BGE-small-en-v1.5 wrapper, query instruction prefixing, L2 norm, LRU cache
│   │   └── recommendation_service.py# Two-stage hybrid search, alignment scoring, truthful reason builder
│   └── utils/
│       ├── __init__.py
│       ├── profile_formatter.py     # Structured mentor profile serialization & SHA-256 text hashing
│       ├── query_parser.py          # Deterministic NL + structured student query parser
│       └── taxonomy.py              # Canonical skill synonyms, related skill groups, industry aliases
├── data/
│   └── alma_profiles.db             # Local SQLite3 database storing profiles + 384-d float32 embeddings
├── models_cache/                    # Cached HuggingFace/Qdrant ONNX weights for BAAI/bge-small-en-v1.5
├── scripts/
│   ├── download_model.py            # Pre-downloads BGE ONNX weights and verifies offline loading
│   ├── migrate_sqlite.py            # Applies SQLite column migrations & batch re-embedding
│   └── evaluate_recommendations.py  # Computes Precision@5, Recall@5, NDCG@5, MRR benchmark metrics
└── tests/
    ├── test_embedding_unit.py       # Unit tests for L2 norm, cosine math, BGE prefixing, LRU cache, formatter, parser
    ├── test_recommendation_unit.py  # Unit tests for SQLite migration, hash-skipping, Stage A/B search & filters
    └── test_integration_bge.py      # End-to-end FastAPI TestClient tests with real cached BGE ONNX weights
```

---

## Two-Stage Recommendation Pipeline

Implemented in [`recommendation_service.py`](app/services/recommendation_service.py):

### Stage A — Hard Eligibility & SQLite Filtering
Before computing vector dot products, `MentorDatabase.query_eligible_mentors()` queries SQLite (`idx_profiles_eligibility`) with mandatory constraints:
- `role IN ('mentor', 'alumni', 'alumni_mentor')`
- `is_active = 1` and `is_verified = 1`
- `accepting_requests = 1` and `availability = 'open'`
- `mentee_slots > 0`
- Optional request scoping: `institution_id`, `department` (applied only when explicitly provided in `filters.department`), `min_graduation_year`, `max_graduation_year`, `min_years_of_experience`, `exclude_mentor_ids` (plus `student_id`), and `candidate_external_ids`.
- Optional Python-side hard filters when specified in `filters`: alias-aware `industry` (`matches_industry_filter`), normalized `skills`, and normalized `interests`.

### Stage B — Vectorized Semantic Search & Hybrid Ranking
1. **Student Query Parsing (`query_parser.py`):** Extracts `known_skills` (e.g., *"I know Python and C++"*), `desired_skills` (e.g., *"want to learn system design, FastAPI"*), `career_goals`, `interests`, and `topics`, and composes a clean `embedding_text`.
2. **Dense Vector Similarity (`embedding_service.py`):** Embeds `embedding_text` with the BGE retrieval prompt (`"Represent this sentence for searching relevant passages: "`), stacks candidate `384`-d unit `float32` vectors into an `(N, 384)` matrix, and computes raw cosine similarity via `np.clip(matrix @ query_vec, -1.0, 1.0)` (preserving negative similarities without zero-clamping).
3. **Hybrid Weighted Score:**
   $$\text{final\_score} = w_{\text{sem}} \cdot \text{sim} + w_{\text{skill}} \cdot \text{skill\_score} + w_{\text{career}} \cdot \text{career\_score} + w_{\text{int}} \cdot \text{interest\_score}$$
   Default normalized weights (`RankingWeights` in `app/config.py`):
   - `semantic_relevance`: `0.65`
   - `desired_skill_coverage`: `0.20` (`1.0` for exact canonical match via `SYNONYM_MAP`, `0.6` for `RELATED_SKILL_GROUPS` match)
   - `career_goal_alignment`: `0.10`
   - `interest_alignment`: `0.05`
4. **Top-K Selection & Grounded Explanations:** Uses `np.argpartition` for `O(N)` top-K selection when the pool exceeds `top_k`, breaks ties by `mentee_slots`, and builds `recommendation_reasons` strictly from matched skills, observed job title/company/industry, shared interests, similarity threshold (`>= 0.65`), and open `mentee_slots`.

---

## Embedding & Persistence Design

- **Model:** `BAAI/bge-small-en-v1.5` (`bge-small-en-v1.5-onnx-q`), `384` dimensions, `float32` dtype, L2-normalized (`||v||_2 ≈ 1.0`).
- **Asymmetric Prompting:** `EmbeddingService.embed_query()` prepends `BGE_QUERY_INSTRUCTION` exactly once; `embed_document()` and `embed_documents()` do **not** apply the query prefix.
- **LRU Cache (`_LRUEmbeddingCache`):** Thread-safe cache (default `2048` entries) keyed by `(kind, model_name, model_version, normalized_text)`, storing read-only NumPy arrays and returning `.copy()` buffers.
- **Formatted Profile Document (`profile_formatter.py`):** Renders structured sections (`Mentor skills`, `Interests`, `Career experience and goals`, `Department`, `Graduation year`, `Years of experience`), stripping placeholder values (`"Independent"`, `"N/A"`, `"unknown"`, etc.) and hashing `"<model_name>::<formatted_text>"` with SHA-256 to skip unchanged rows during sync or startup.

---

## API Endpoints

All routes are registered under `/api` in [`mentor_routes.py`](app/routes/mentor_routes.py):

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Returns service health (`ok` / `degraded`), `model_loaded`, `model_info`, and SQLite mentor/embedding counts |
| `GET` | `/api/model-info` | Returns active model name, version, `384` dimension, `CPUExecutionProvider`, and LRU cache hit/miss stats |
| `POST` | `/api/mentors/search` | Executes Stage A filtering + Stage B hybrid semantic ranking (`MentorSearchRequest` → `MentorSearchResponse`) |
| `POST` | `/api/mentors/sync` | Upserts `1..500` sanitized mentor profiles into SQLite and re-embeds only rows with changed hash/model/dimension |
| `POST` | `/api/mentors/reembed` | Batch re-embeds missing/outdated profiles (accepts `?force=true`) |
| `POST` | `/api/embeddings/query` | Generates a `384`-d `float32` query vector (with `BGE_QUERY_INSTRUCTION` applied) |
| `POST` | `/api/embeddings/document` | Generates a `384`-d `float32` document vector (without query instruction) |

---

## Configuration & Environment Variables

Configured in [`app/config.py`](app/config.py):

| Variable | Default | Description |
|---|---|---|
| `ALMA_EMBEDDING_MODEL` | `BAAI/bge-small-en-v1.5` | FastEmbed model identifier |
| `ALMA_EMBEDDING_MODEL_VERSION` | `bge-small-en-v1.5-onnx-q` | Model version label used in cache keys |
| `ALMA_MODEL_CACHE_DIR` | `backend/models_cache` | Local ONNX model cache directory |
| `ALMA_SQLITE_DB_PATH` | `backend/data/alma_profiles.db` | SQLite database file path |
| `ALMA_ALLOW_MODEL_DOWNLOAD` | `false` | Allow downloading model weights at FastAPI startup if not cached |
| `ALMA_EMBEDDING_CACHE_MAX_SIZE` | `2048` | Max entries in the in-memory LRU embedding cache |
| `ALMA_ONNX_THREADS` | `None` (FastEmbed default) | Optional ONNX Runtime CPU thread count |
| `ALMA_CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed CORS origins |

---

## Setup & Running Locally

### 1. Create a Python Virtual Environment & Install Dependencies
From the repository root (note `scripts/dev.mjs` looks for `backend/.venv`):

```powershell
# Windows PowerShell
python -m venv backend\.venv
.\backend\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
```

```bash
# macOS / Linux
python3 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt
```

### 2. Download the BGE Model Weights (One-Time Setup)
```bash
python backend/scripts/download_model.py
```

### 3. Run the FastAPI Server
Either run the backend alongside Next.js from the repo root:
```bash
pnpm dev        # Starts both FastAPI (port 8000) and Next.js (port 3000)
pnpm dev:ml     # Starts only the FastAPI ML service
```

Or launch Uvicorn directly from `backend/`:
```bash
cd backend
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Verify readiness at `GET http://127.0.0.1:8000/api/health`.

---

## CLI Scripts & Evaluation

- **Verify / Migrate SQLite Schema & Re-embed:**
  ```bash
  python backend/scripts/migrate_sqlite.py --reembed
  # Force re-embedding all profiles:
  python backend/scripts/migrate_sqlite.py --force
  ```
- **Run Retrieval Benchmark (`Precision@5`, `Recall@5`, `NDCG@5`, `MRR`):**
  ```bash
  python backend/scripts/evaluate_recommendations.py
  ```

---

## Testing

From `backend/` (with the virtual environment activated and `pytest` available):

```bash
# Fast unit tests (mocked embedding backend, SQLite migration & ranking logic)
pytest tests/test_embedding_unit.py tests/test_recommendation_unit.py

# Real BGE ONNX integration & FastAPI TestClient suite (requires downloaded models_cache)
pytest tests/test_integration_bge.py
```

---

## Integration with Next.js (`src/lib/recommendation`)

- **Startup Orchestration:** [`scripts/dev.mjs`](../scripts/dev.mjs) automatically detects `backend/.venv`, spawns `uvicorn app.main:app --app-dir backend`, polls `/api/health`, and passes `ALMA_ML_SERVICE_URL` (default `http://127.0.0.1:8000`) to Next.js.
- **Real-Time Profile Sync:** [`src/lib/recommendation/sync.ts`](../src/lib/recommendation/sync.ts) triggers best-effort mentor profile sync on registration, mentor profile edits, officer verification decisions, and capacity changes.
- **Stage 2 Retrieval & Circuit Breaker:** [`src/lib/recommendation/embedding.ts`](../src/lib/recommendation/embedding.ts) and [`retrieval.ts`](../src/lib/recommendation/retrieval.ts) sync eligible mentors (skipping unchanged fingerprints), query `/api/mentors/search` with a `2500ms` timeout, self-heal on empty SQLite restarts, and trip a `20s` circuit breaker to fall back gracefully to structured skill/profile signals if the Python service is offline.
- **Next.js TypeScript Engine Reference:** See [`src/lib/recommendation/README.md`](../src/lib/recommendation/README.md) and [`docs/RECOMMENDATION_ENGINE.md`](../docs/RECOMMENDATION_ENGINE.md).
