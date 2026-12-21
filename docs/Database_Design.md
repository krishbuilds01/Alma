# Database Design & Entity–Relationship Model

## Project 11 — Alumni Mentorship and Career Network

**Product:** Verified Alumni Mentorship Matching and Engagement Platform  
**Project ID:** P11  
**Document:** Database Design & Entity–Relationship Model  
**Version:** 1.1  
**Status:** Implemented Production Schema (`ayush` branch, `0ce264f`)  
**Database:** MongoDB 7+ (+ SQLite `alma_profiles.db` in FastAPI BGE ML service)  
**ODM:** Mongoose (`^9.11.4`) — 18 schema files, 45 model registrations / 44 collections/models  
**Architecture:** Track J — Path J1 (Next.js 16.3.4 Full-Stack + FastAPI BGE ML Service)  
**Baselines:** P11 PRD, SRS, HLD (`docs/System_Architecture.md`)
**Project Source:** `docs/P11_Project_Source.md` — P11 source extract
**Engineering Standard:** Common Engineering Standard (CES)

---

## Table of Contents

| No. | Section | Purpose |
| ---: | --- | --- |
| 1 | Database Design Purpose | Defines the role of this document. |
| 2 | Database Design Principles | Defines modelling rules. |
| 3 | Database Architecture | Defines MongoDB storage and ownership. |
| 4 | Entity Inventory | Lists P11 entities. |
| 5 | Core Identity and Institution | Defines identity and tenant data. |
| 6 | M1 — Alumni Verification and Profile | Alumni, verification and expertise data. |
| 7 | M2 — Capacity and Availability | Capacity and availability data. |
| 8 | M3 — Student Career Profile | Student profile and career goals. |
| 9 | M4 — Matching | Matching result data. |
| 10 | M5 — Requests and Mentorship | Requests and relationships. |
| 11 | M6 — Scheduling and Sessions | Session and calendar references. |
| 12 | M7 — Goals, Actions and Feedback | Goals, actions and feedback. |
| 13 | M8 — Engagement | Engagement snapshots. |
| 14 | M9 — Messaging | Relationship-scoped messages. |
| 15 | M10 — Analytics and Audit | Analytics, outbox, and audit data. |
| 16 | Entity Relationships and ERD | Logical relationship model. |
| 17 | Indexes and Query Strategy | Required indexes and query patterns. |
| 18 | Integrity and Concurrency Rules | Database correctness constraints. |
| 19 | Privacy and Sensitive Data | Restricted-data storage rules. |
| 20 | Data Lifecycle and Retention | Lifecycle and retention. |
| 21 | Transactions and Atomic Operations | Atomicity and transaction boundaries. |
| 22 | Seed Data and Demo Readiness | Seed requirements. |
| 23 | Database Traceability | Source traceability. |
| 24 | Open Database Decisions | Unresolved database decisions. |

---

# 1. Database Design Purpose

This document defines the **logical database design** for P11.

It translates the P11 SRS requirements and HLD architecture into:

- collections and entities;
- relationships;
- ownership;
- core fields;
- validation constraints;
- references and embedding decisions;
- indexes;
- integrity rules;
- institution/tenant context;
- privacy boundaries;
- lifecycle considerations;
- concurrency-related persistence requirements.

This document does not define API routes, UI behaviour, application folder structure, or deployment topology.

---

# 2. Database Design Principles

## 2.1 Authoritative Store

MongoDB is the authoritative durable store for core P11 business data.

Redis is not authoritative for core business records such as alumni, profiles, requests, mentorships, sessions, goals, feedback, engagement, messages, or audit records.

## 2.2 Module Ownership

Each P11 module owns its persistence models.

```text
M1 → Alumni / Verification / Expertise
M2 → Capacity / Availability
M3 → Student Profile / Career Goals
M4 → Match Scores
M5 → Mentorship Requests / Mentorships
M6 → Sessions
M7 → Goals / Action Items / Feedback
M8 → Engagement Snapshots
M9 → Messages
M10 → Analytics support / Audit
Cross-cutting → Outbox events
```

A module shall not directly access another module's persistence model. Cross-module interaction uses the internal service interfaces defined by the HLD.

## 2.3 Institution Context

Every domain record shall carry institution context.

Minimum common field:

```text
institutionId
```

This preserves the CES requirement that the system be multi-tenant-ready from day one.

## 2.4 Identifier Convention

MongoDB documents use:

```text
_id : ObjectId
```

References point to the owning document's `_id`.

## 2.5 Common Timestamps

Business collections should include `createdAt` and `updatedAt` where applicable.

Append-only/event-oriented records such as engagement snapshots, audit entries, messages, and feedback preserve their event/submission time.

## 2.6 Reference vs Embedding

Use references for entities with independent lifecycles, independent queries, or unbounded growth.

Embedding is reserved for small bounded value structures or tightly coupled snapshots.

Messages are therefore separate documents rather than an array embedded in a mentorship document.

---

# 3. Database Architecture

## 3.1 Logical Collection Structure

```text
MongoDB (`src/lib/models/`, 18 schema files)
├── Core Identity, Auth & Tenancy
│   ├── institutions               (Institution)
│   ├── users                      (User)
│   ├── studentprofiles            (StudentProfile)
│   ├── alumniprofiles             (MentorProfile & AlumniProfile / alias Alumnus)
│   ├── authrefreshtokens          (AuthRefreshToken — TTL 30d)
│   ├── authratelimits             (AuthRateLimit — TTL)
│   └── authemailotps              (AuthEmailOtp — TTL)
├── M1–M6 Core Mentorship & Scheduling
│   ├── expertise_tags             (ExpertiseTag)
│   ├── verification_documents     (VerificationDocument)
│   ├── verification_requests      (VerificationRequest)
│   ├── mentorcapacities           (MentorCapacity)
│   ├── availability_windows       (AvailabilityWindow)
│   ├── mentorship_goal_requests   (MentorshipGoalRequest)
│   ├── recommendation_snapshots   (RecommendationSnapshot — 9 dimensions)
│   ├── mentorshiprequests         (MentorshipRequest)
│   ├── mentorships                (Mentorship)
│   ├── sessions                   (Session)
│   ├── mentorsessions             (MentorSession)
│   └── mentorsessionslots         (MentorSessionSlot — 5-min unique guard)
├── M3, M7, M9 Goals, Feedback & Realtime Messaging
│   ├── goals                      (Goal)
│   ├── career_goals               (CareerGoal)
│   ├── actions                    (Action / aliases ActionItem, Task, MentorTask)
│   ├── feedback                   (Feedback)
│   ├── messages                   (Message)
│   ├── sharednotes                (SharedNote)
│   └── broadcasts                 (Broadcast w/ embedded poll.votes[])
├── M4, M8, M10 Governance, Outcomes & Job Board
│   ├── match_scores               (MatchScore)
│   ├── engagement_snapshots       (EngagementSnapshot)
│   ├── placement_outcomes         (PlacementOutcome)
│   ├── programme_configurations   (ProgrammeConfiguration)
│   ├── audit_entries              (AuditEntry / alias AuditLog)
│   ├── outbox_events              (OutboxEvent — schema reserved)
│   ├── grievances                 (Grievance)
│   ├── officer_broadcasts         (OfficerBroadcast)
│   ├── jobposts                   (JobPost — TTL expiresAt)
│   └── jobreferralrequests        (JobReferralRequest)
└── System Administration, Support & Telemetry
    ├── support_tickets            (SupportTicket)
    ├── support_messages           (SupportMessage)
    ├── system_alerts              (SystemAlert)
    ├── platform_settings          (PlatformSetting)
    ├── email_dispatch_logs        (EmailDispatchLog — TTL 90d)
    ├── api_latency_metrics        (ApiLatencyMetric — TTL 7d)
    ├── load_test_runs             (LoadTestRun)
    └── system_logs                (SystemLog — TTL 30d)

SQLite (`backend/data/alma_profiles.db`)
└── profiles (synced mentor capability text + 384-d BGE embeddings)
```

The P11 source identifies the core data model as Alumnus,
VerificationRequest, ExpertiseTag, MentorCapacity, AvailabilityWindow,
StudentProfile, CareerGoal, MatchScore, MentorshipRequest, Mentorship,
Session, Goal, ActionItem, Feedback, Message, and EngagementSnapshot
(P11 §8). User, Institution, AuditEntry, and OutboxEvent are supporting
persistence entities required by the selected architecture and security
requirements.

---

# 4. Entity Inventory

| Entity / Collection | Module | Lifecycle | Purpose |
|---|---|---|---|
| Institution (`institutions`) | Core | Long-lived | Institution/tenant scope (`INST-001`) |
| User (`users`) | Core | Long-lived | Authenticated identity, 6 roles, 2FA, suspension, & 7-day termination state |
| MentorProfile / AlumniProfile (`alumniprofiles`) | M1 | Long-lived | Verified alumni mentor profile + BGE capability embedding |
| VerificationRequest (`verification_requests`) | M1 | Workflow | Credential review queue |
| VerificationDocument (`verification_documents`) | M1 | Proof evidence | ID proof, extra documents, & `live_face_capture` selfies |
| ExpertiseTag (`expertise_tags`) | M1 | Reference | Institution-controlled expertise taxonomy |
| MentorCapacity (`mentorcapacities`) | M2 | Current state | Mentor `maxMentees`, `activeMentees`, & officer/mentor `pauseSource` |
| AvailabilityWindow (`availability_windows`) | M2 | Availability | Defined recurring/calendar availability window schema |
| StudentProfile (`studentprofiles`) | M3 | Long-lived | Student career, portfolio & skills profile |
| CareerGoal (`career_goals`) | M3 | Long-lived | Student career milestone |
| MentorshipGoalRequest (`mentorship_goal_requests`) | M4 | Workflow | Student mentorship goal intent + optional embedding |
| RecommendationSnapshot (`recommendation_snapshots`) | M4 | Derived/Audit | Ranked 9-dimension match snapshot & outcomes |
| MatchScore (`match_scores`) | M4 | Schema | Canonical M4 pair match snapshot schema |
| MentorshipRequest (`mentorshiprequests`) | M5 | Workflow | Student-to-mentor request (`pending`/`accepted`/`declined`) |
| Mentorship (`mentorships`) | M5 | Relationship | Active mentoring pairing (`active`/`completed`/`terminated`) |
| Session (`sessions`) / MentorSession (`mentorsessions`) / MentorSessionSlot (`mentorsessionslots`) | M6 | Scheduling | Dual-layer sessions & 5-min unique overlap slots |
| Goal (`goals`) / Action (`actions`) | M7 | Relationship | Goals, 3-ledger tasks (`linkedMenteeId`), & +20 pt gamification |
| Feedback (`feedback`) | M7 | Historical | Post-session ratings (1–5) & 24h window feedback |
| EngagementSnapshot (`engagement_snapshots`) | M8 | Time-series | Health snapshots (`thriving`/`healthy`/`at_risk`/`stalled`) |
| Message (`messages`) & SharedNote (`sharednotes`) | M9 | Communication | Bilateral chat w/ edit/delete tombstones & shared notes |
| Broadcast (`broadcasts`) | M9 | Broadcast | Mentor cohort announcements & embedded `poll.votes[]` |
| Grievance (`grievances`) & OfficerBroadcast (`officer_broadcasts`) | M10 / Gov | Governance | Appeals/grievance threads & officer pop-up notices |
| JobPost (`jobposts`) & JobReferralRequest (`jobreferralrequests`) | Jobs | Opportunity | Verified alumni job board (TTL) & referral requests |
| SupportTicket, SupportMessage, SystemAlert, PlatformSetting, EmailDispatchLog, ApiLatencyMetric, LoadTestRun, SystemLog | Admin / Ops | Operational | Admin-officer support, alerts, budgets, telemetry, & 30d logs |
| PlacementOutcome, ProgrammeConfiguration, AuditEntry/AuditLog, OutboxEvent | M10 / Cross | Governance | Outcomes, versioned policy, immutable audit trail, & outbox schema |

---

# 5. Core Identity and Institution

## 5.1 Institution

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `name` | String | Yes | Institution name |
| `code` | String | Yes | Stable institution code |
| `status` | String | Yes | `active` / `inactive` |
| `createdAt` | Date | Yes | Creation |
| `updatedAt` | Date | Yes | Update |

**Constraint:** `code` shall be unique.

The uniqueness requirement is enforced by a unique index on
`institutions.code`.

## 5.2 User (`users`)

Implemented in [`src/lib/models/User.ts`](../src/lib/models/User.ts) with an automatic `pre("find" | "findOne" | "countDocuments")` hook (`excludeDeletedUsers`) that excludes `isDeleted: true` documents by default.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `email` | String | Yes | Unique, lowercase, trimmed |
| `password` | String | Yes | `bcryptjs` hash (`select: false`) |
| `name`, `designation`, `avatarUrl`, `bannerUrl` | String | No | Identity & Cloudinary/avatar URLs |
| `role` | String | Yes | Default: `"student"` (see role enum below) |
| `institutionId` | String | No | Tenant scope string (e.g. `"INST-001"`) |
| `twoFactorEnabled` / `twoFactorSecret` | Boolean / String | No | Admin TOTP enrollment (`twoFactorSecret` has `select: false`) |
| `verificationStatus` / `isVerified` | String / Boolean | No | `pending`, `verified`, `rejected` |
| `mustChangePassword` | Boolean | No | Forces first-login password rotation for Admin-provisioned officers |
| `isSuspended`, `suspendedAt`, `suspendedReason` | Boolean / Date / String | No | Immediate account suspension by System Admin |
| `lastLoginAt`, `createdByAdminId` | Date / ObjectId | No | Admin audit attribution & activity |
| `terminationStatus` | String | No | `"none"` (default) \| `"pending_termination"` (7-day grace window) |
| `terminationReason`, `terminationRequestedAt`, `terminationScheduledFor`, `terminationRequestedBy` | String / Date / ObjectId | No | 7-day officer termination tracking |
| `terminationAppealSubmitted`, `terminationAppealText`, `terminationAppealAt` | Boolean / String / Date | No | Formal `/account-notice` appeal metadata |
| `studentProfile` / `mentorProfile` | Object | No | Embedded profile caches synchronized with standalone collections |
| `isDeleted` | Boolean | No | Soft-delete flag (default `false`) |
| `createdAt`, `updatedAt` | Date | Yes | Timestamps |

Role values (`UserRole`):

```text
student
alumni
alumni_mentor
alumni_relations_officer
placement_officer
administrator
```

---

# 6. M1 — Alumni Verification and Profile

## 6.1 Alumnus

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | ObjectId | Yes | Tenant scope |
| `userId` | ObjectId | Yes | Owning user |
| `verificationStatus` | String | Yes | `pending`, `verified`, `rejected` |
| `expertiseTagIds` | Array[ObjectId] | No | References institution-scoped ExpertiseTag documents |
| `mentoringInterests` | Array[String] | No | Mentoring areas used for discovery and matching |
| `displayName` | String | Yes | Student-visible |
| `professionalHeadline` | String | No | Profile |
| `currentRole` | String | No | Professional role |
| `industry` | String | No | Industry |
| `email` | String | No | Restricted/private |
| `phone` | String | No | Restricted/private |
| `graduationYear` | Number | No | Alumni information |
| `createdAt` | Date | Yes | Creation |
| `updatedAt` | Date | Yes | Update |

`email` and `phone` are restricted fields and must never be included in student-facing projections.

`verificationStatus` is the current mentor-eligibility projection. The
verification-request collection preserves workflow history; a change to
the current status and its corresponding verification outcome must be
persisted consistently. Mentor eligibility is determined from the current
Alumnus status, not from an arbitrary historical request.

`expertiseTagIds` stores the bounded many-to-many relationship between an
Alumnus and the institution-scoped expertise taxonomy. Referenced tags
must belong to the same institution as the Alumnus.

## 6.2 VerificationRequest

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | ObjectId | Yes | Tenant scope |
| `alumnusId` | ObjectId | Yes | Applicant |
| `institutionalIdentifier` | String | Yes | Protected institutional verification identifier; never student-visible |
| `graduationYear` | Number | No | Protected alumni record attribute |
| `status` | String | Yes | `pending`, `verified`, `rejected` |
| `submittedAt` | Date | Yes | Submission |
| `decidedAt` | Date | No | Decision |
| `decidedBy` | ObjectId | No | Reviewing officer |
| `rejectionReason` | String | No | Rejection reason |
| `documents` | Array[ObjectId] | No | References to VerificationDocument records |
| `createdAt` | Date | Yes | Creation |
| `updatedAt` | Date | Yes | Update |

Verification document binaries are not stored in MongoDB; only required metadata/reference information is stored.

The institutional identifier is protected at rest and is available only
to the verification workflow. VerificationRequest history is retained;
new decisions create an auditable state change rather than overwriting
the original submission evidence.

## 6.3 VerificationDocument (`verification_documents`)

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | String | No | Tenant scope (default `"INST-001"`) |
| `verificationRequestId` | ObjectId | No | Parent `VerificationRequest._id` |
| `userId` | ObjectId | Yes | Applicant `User._id` |
| `documentType` | String | No | `"institutional_id_proof"`, `"additional_document"`, or `"live_face_capture"` (live webcam frame) |
| `objectKey` | String | Yes | Cloudinary `public_id` or fallback key |
| `fileName`, `fileUrl` | String | Yes | Uploaded filename and Cloudinary HTTPS URL (or bounded data-URI fallback) |
| `declaredContentType`, `detectedContentType` | String | No | MIME metadata |
| `sizeBytes` | Number | No | Validated byte size |
| `status` | String | Yes | `pending_upload`, `validating`, `approved`, `rejected` |
| `validationMessage` | String | No | Validation detail |
| `uploadedAt`, `validatedAt`, `scannedAt` | Date | No | Lifecycle timestamps |
| `createdAt`, `updatedAt` | Date | Yes | Timestamps |

Verification proofs are uploaded via Cloudinary (`src/lib/cloudinary.ts`) and kept separate from student-facing projections.

## 6.4 ExpertiseTag

| Field | Type | Required |
|---|---|---:|
| `_id` | ObjectId | Yes |
| `institutionId` | ObjectId | Yes |
| `name` | String | Yes |
| `status` | String | Yes |
| `createdAt` | Date | Yes |
| `updatedAt` | Date | Yes |

Controlled taxonomy is preferred over duplicated free-form values.

---

# 7. M2 — Capacity and Availability

## 7.1 MentorCapacity (`mentorcapacities`)

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `mentorId` | ObjectId | Yes | Unique ref `User._id` |
| `maxMentees` | Number | Yes | Maximum concurrent mentees (`min: 0`) |
| `activeMentees` | Number | No | Current active count (`default: 0`) |
| `pendingReservations` | Number | No | Optional reservation count (`default: 0`) |
| `acceptingRequests` | Boolean | No | Request acceptance toggle (`default: true`) |
| `status` | String | No | `available`, `near_capacity`, `at_capacity`, `paused` |
| `pauseSource` | String | No | `"officer"` \| `"mentor"` |
| `pauseReason`, `pausedAt`, `pausedBy`, `pausedByName` | String / Date / ObjectId | No | Officer/mentor pause attribution |
| `createdAt`, `updatedAt` | Date | Yes | Timestamps |

Invariant:

```text
0 ≤ activeMentees ≤ maxConcurrentMentees
```

The acceptance path must preserve this invariant under concurrency.

`activeMentees` is a concurrency guard and current-state counter. It
shall be incremented exactly once when an active Mentorship is created and
decremented exactly once when that relationship ends. The counter update
and corresponding Mentorship state change must be committed together
where the MongoDB deployment supports the required transaction boundary.
Reconciliation may detect discrepancies, but it must not replace the
atomic conditional update used by acceptance.

## 7.2 AvailabilityWindow

| Field | Type | Required |
|---|---|---:|
| `_id` | ObjectId | Yes |
| `institutionId` | ObjectId | Yes |
| `alumnusId` | ObjectId | Yes |
| `startAt` | Date | Yes |
| `endAt` | Date | Yes |
| `timezone` | String | Yes |
| `createdAt` | Date | Yes |
| `updatedAt` | Date | Yes |

Validation:

```text
startAt < endAt
```

---

# 8. M3 — Student Career Profile

## 8.1 StudentProfile

The `StudentProfile` collection stores comprehensive academic, professional, and portfolio details for students (mentees). It is available both as embedded data on `User.studentProfile` and authoritative document in `studentProfiles`.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | ObjectId | No | Tenant isolation identifier |
| `userId` | ObjectId | Yes | References `User._id` (indexed) |
| `major` | String | No | Degree / major (e.g. Computer Science) |
| `graduationYear` | Number | No | Expected graduation year |
| `cgpa` | Number | No | Academic CGPA (0.0 to 10.0 scale) |
| `bio` | String | No | Personal statement & mentoring focus areas |
| `avatarUrl` | String | No | Verified profile image (Cloudinary CDN URL) |
| `bannerUrl` | String | No | Profile banner background (Cloudinary CDN URL) |
| `totalPoints` | Number | Yes | Reputation points earned from completed milestones (default: 0) |
| `interests` | Array[String] | No | Topic & career interest tags |
| `targetRoles` | Array[String] | No | Target job roles (e.g. Frontend Engineer, ML Specialist) |
| `targetIndustries` | Array[String] | No | Focus sectors (e.g. Technology, Finance, Healthcare) |
| `skills` | Array[String] | No | Validated student technical skills |
| `projects` | Array[Object] | No | Student project portfolio items (see 8.2) |
| `experience` | Array[Object] | No | Student work & internship history (see 8.3) |
| `createdAt` | Date | Yes | Creation timestamp |
| `updatedAt` | Date | Yes | Last update timestamp |

## 8.2 Embedded Project Schema

Embedded sub-documents inside `StudentProfile.projects`:

| Field | Type | Required | Notes |
|---|---|---:|---|
| `title` | String | Yes | Name of the project / repository |
| `description` | String | No | Summary of problem solved, architecture & outcome |
| `liveLink` | String | No | Deployed demo or documentation URL (`https:`) |
| `githubLink` | String | No | Public source code repository URL |
| `techStack` | Array[String] | No | Core technologies used (e.g. Next.js, Go, MongoDB) |

## 8.3 Embedded Experience Schema

Embedded sub-documents inside `StudentProfile.experience`:

| Field | Type | Required | Notes |
|---|---|---:|---|
| `role` | String | Yes | Position title (e.g. Software Engineering Intern) |
| `company` | String | Yes | Organization name |
| `startDate` | String | No | Month/Year started |
| `endDate` | String | No | Month/Year finished (omitted if `current` is true) |
| `current` | Boolean | No | Whether the role is ongoing (default: false) |
| `description` | String | No | Impact metrics, key responsibilities, and achievements |

## 8.4 CareerGoal

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | ObjectId | No | Tenant scope |
| `studentId` | ObjectId | Yes | References `User._id` |
| `studentProfileId` | ObjectId | No | References `StudentProfile._id` |
| `title` | String | Yes | Goal milestone objective |
| `description` | String | No | Context & desired guidance |
| `status` | String | Yes | `not_started`, `in_progress`, or `completed` |
| `deadline` | Date | No | Target completion date |
| `createdAt` | Date | Yes | Creation timestamp |
| `updatedAt` | Date | Yes | Update timestamp |

---

# 9. M4 — Matching (`match_scores` & `recommendation_snapshots`)

## 9.1 RecommendationSnapshot (`recommendation_snapshots`) — Active M4 Output

Persisted by `recommendMentors()` ([`src/lib/recommendation/engine.ts`](../src/lib/recommendation/index.ts)) and queried for auditability and outcome tracking:

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `requestId` | ObjectId | No | References `MentorshipGoalRequest._id` |
| `studentId` | ObjectId | Yes | References student `User._id` |
| `institutionId` | String | Yes | Tenant scope (default `"INST-001"`) |
| `recommendedMentors` | Array[Object] | Yes | `{ mentorId, rank, finalScore, scoreBreakdown, reasons[] }` where `scoreBreakdown` records 9 dimensions: `semantic`, `skillCoverage`, `careerRelevance`, `interestAlignment`, `mentoringCapability`, `seniority`, `availability`, `reliability`, `rating` |
| `selectedMentorId` | ObjectId | No | Chosen mentor if requested |
| `requestOutcome` | String | Yes | `none`, `requested`, `accepted`, `rejected`, `session_completed`, `goal_achieved` |
| `weightsUsed` | Map[Number] | Yes | Snapshot of factor weights used |
| `generatedAt`, `createdAt`, `updatedAt` | Date | Yes | Timestamps |

## 9.2 MatchScore (`match_scores`) & MentorshipGoalRequest (`mentorship_goal_requests`)

- `MatchScore` preserves the canonical pair match snapshot schema (`studentProfileId`, `studentId`, `alumnusId`, `mentorId`, `score` `0–100`, `rank`, `reasons[]`, `matchingVersion`, `generatedAt`).
- `MentorshipGoalRequest` stores structured student goal requests (`title`, `goal`, `needs[]`, `targetRole`, `targetIndustry`, `problemDescription`, `preferredMentoringStyle`, `preferredLanguage`, `meetingPreference`, `availabilitySchedule[]`, `status`: `active` \| `draft` \| `fulfilled` \| `archived`, `embedding[]`).

---

# 10. M5 — Requests and Mentorship

## 10.1 MentorshipRequest (`mentorshiprequests`)

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `studentId` | ObjectId | Yes | References student `User._id` |
| `mentorId` | ObjectId | Yes | References mentor `User._id` |
| `status` | String | Yes | `pending`, `accepted`, `declined` |
| `message` | String | No | Student intro note |
| `createdAt`, `updatedAt` | Date | Yes | Timestamps |

A partial unique index on `{ studentId: 1, mentorId: 1 }` (`status: "pending"`) prevents duplicate pending requests between the same pair. *(Note: automated 14-day background request expiry sweep is deferred without an active BullMQ/cron worker.)*

## 10.2 Mentorship (`mentorships`)

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `studentId` | ObjectId | Yes | References student `User._id` |
| `mentorId` | ObjectId | Yes | References mentor `User._id` |
| `startDate` | Date | Yes | Relationship activation timestamp |
| `status` | String | Yes | `active`, `completed`, `terminated` |
| `isDeleted` | Boolean | No | Soft-delete flag filtered via Mongoose `pre` hooks |
| `createdAt`, `updatedAt` | Date | Yes | Timestamps |

Partial unique index `{ studentId: 1, mentorId: 1 }` (`status: "active"`) prevents duplicate active pairings.

---

# 11. M6 — Scheduling and Sessions

Alma implements a dual-layer scheduling architecture:
1. **`Session` Collection:** Primary operational collection supporting both individual 1-on-1 consultations and group/cohort mentoring sessions.
2. **`MentorSession` & `MentorSessionSlot` Collections:** High-concurrency enterprise scheduling with slot-based overlap prevention and privacy link gating.

## 11.1 Session Model (`sessions`)

The `Session` model records scheduled meetings between alumni mentors and student mentees.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `mentorId` | ObjectId | Yes | References `User._id` of the alumni mentor (indexed) |
| `menteeId` | ObjectId | No | References `User._id` of individual mentee; `null` for cohort sessions |
| `isAllMentees` | Boolean | Yes | `true` indicates a group/cohort session open to all active mentees (default: false) |
| `title` | String | Yes | Session topic / agenda description |
| `date` | Date | Yes | Scheduled date of session (UTC normalized, indexed) |
| `time` | String | Yes | Session start time representation (e.g. `15:00` or `03:00 PM`) |
| `durationMinutes` | Number | Yes | Session length in minutes (15 to 240 mins, default: 45) |
| `location` | String | Yes | Meeting URL (Server Actions/modal may generate `https://meet.alma.edu/session/...` or external link) |
| `status` | String | Yes | `scheduled`, `completed`, or `cancelled` (default: `scheduled`) |
| `noteId` | ObjectId | No | Optional linked `SharedNote._id` |
| `prerequisites` | Array[String] | No | Recommended student preparation items / agenda points |
| `isDeleted` | Boolean | No | Soft-delete flag (default: false) |
| `createdAt` | Date | Yes | Creation timestamp |
| `updatedAt` | Date | Yes | Update timestamp |

## 11.2 MentorSession Model (`mentorsessions`)

The `MentorSession` model provides rigorous temporal bounding (`startTime` to `endTime`) and multi-mentee Multikey referencing.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `mentorId` | ObjectId | Yes | References `User._id` of the mentor (indexed) |
| `menteeIds` | Array[ObjectId] | Yes | References `User._id` array of participating mentees (Multikey indexed) |
| `topic` | String | No | Session agenda (max 120 characters, plain text sanitized) |
| `startTime` | Date | Yes | Exact meeting start time (UTC) |
| `endTime` | Date | Yes | Computed server-side: `startTime + (durationMinutes * 60000)` |
| `durationMinutes` | Number | Yes | Session length in minutes (15 to 240 mins) |
| `meetingLink` | String | Yes | Allow-listed HTTPS video URL enforced by `POST /api/sessions`: `meet.google.com`, `zoom.us`, `meet.jit.si`, or `8x8.vc` |
| `status` | String | Yes | `scheduled`, `cancelled`, or `completed` (default: `scheduled`) |
| `requestId` | String | No | Client-provided idempotency key for safe duplicate submission protection |
| `createdAt` | Date | Yes | Creation timestamp |
| `updatedAt` | Date | Yes | Update timestamp |

## 11.3 MentorSessionSlot Model (`mentorSessionSlots`) — Overlap Guard

To prevent race conditions and double-booking on standalone MongoDB instances (without requiring multi-document distributed transactions), Alma slices every scheduled meeting into discrete 5-minute bucket intervals:

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `mentorId` | ObjectId | Yes | References `User._id` of the mentor |
| `slot` | Date | Yes | 5-minute bucket boundary (e.g. `2026-11-02T15:00:00.000Z`) |
| `sessionId` | ObjectId | Yes | References the parent `MentorSession._id` |
| `createdAt` | Date | Yes | Creation timestamp |

**Unique Overlap Constraint:**
```javascript
MentorSessionSlotSchema.index({ mentorId: 1, slot: 1 }, { unique: true });
```
When booking from `15:00` to `15:30`, the engine atomically attempts to insert slots for `15:00`, `15:05`, `15:10`, `15:15`, `15:20`, and `15:25`. If another concurrent request claims any overlapping 5-minute bucket, MongoDB returns an `E11000 duplicate key error`, instantly rejecting the overlap with zero race window.

## 11.4 15-Minute Privacy Link Gating Rule

To enforce the invariant that alumni communication channels are shielded:
- For mentors: `meetingLink` / `location` is visible immediately.
- For students: `meetingLink` is redacted in API responses (`serialized.meetingLink = null`) with `linkNotice: "Link available 15 minutes before the session."` until `currentTime >= startTime - 15 minutes`.
- Personal alumni email addresses and phone numbers are never returned in session payloads.

## 11.5 Session Lifecycle State Machine

```text
       ┌───────────┐
       │ scheduled │
       └─────┬─────┘
             │
       ┌─────┴───────────────┐
       ▼                     ▼
┌───────────┐         ┌───────────┐
│ completed │         │ cancelled │
└───────────┘         └───────────┘
```
- Transition to `completed` or `cancelled` is terminal.
- Re-opening a closed session is strictly disallowed.
- Cancellation cleans up booked `MentorSessionSlot` documents to free the mentor's calendar.

---

# 12. M7 — Goals, Actions and Feedback

## 12.1 Goal Model (`goals`)

Goals represent high-level milestones agreed upon between student and mentor.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | ObjectId | No | Tenant isolation identifier |
| `studentId` | ObjectId | Yes | References `User._id` of student (indexed) |
| `mentorshipId` | ObjectId | No | References parent `Mentorship._id` |
| `title` | String | Yes | Goal milestone objective |
| `description` | String | No | Detailed milestones & success criteria |
| `status` | String | No | `not_started`, `in_progress`, `completed` |
| `deadline` | Date | No | Milestone target date |
| `createdAt` | Date | Yes | Creation timestamp |
| `updatedAt` | Date | Yes | Update timestamp |

## 12.2 Action Model (`actions`) — Sub-Task System

The `Action` model represents concrete actionable items created either by students (personal checklist) or assigned directly by alumni mentors.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `title` | String | Yes | Action item title / assignment instruction |
| `dueDate` | Date | Yes | Mandatory target completion date |
| `completed` | Boolean | Yes | Completion flag (default: false) |
| `completedAt` | Date | No | Exact UTC timestamp of completion |
| `studentId` | ObjectId | No | References `User._id` of student (indexed) |
| `mentorId` | ObjectId | No | References assigning mentor `User._id` (indexed for mentor-scoped isolation) |
| `mentorshipId` | ObjectId | No | References specific `Mentorship._id` |
| `linkedMenteeId` | ObjectId | No | Nullable `User._id` linking mentor-created tasks to a specific mentee |
| `goalId` | ObjectId | No | Optional reference to overarching `Goal._id` |
| `addedBy` | String | Yes | Author role: `"student"` or `"mentor"` (default: `"student"`) |
| `status` | String | Yes | Lifecycle status: `"active"` or `"archived"` (default: `"active"`) |
| `pointsAwarded` | Boolean | No | Idempotency guard for reputation point allocation |
| `isDeleted` | Boolean | No | Soft-delete flag (default: false) |
| `createdAt` | Date | Yes | Creation timestamp |
| `updatedAt` | Date | Yes | Update timestamp |

### 12.2.1 Mentor-Scoped Task Isolation Rules
- When an alumnus assigns a task to a mentee from `/mentor/mentees`, `mentorId` and `mentorshipId` are stamped on the document.
- In `/student/mentorship`, tasks are filtered strictly by the currently selected mentor:
  ```javascript
  Action.find({
    studentId: currentStudentId,
    $or: [{ mentorId: selectedMentorId }, { mentorshipId: selectedMentorshipId }],
    isDeleted: { $ne: true }
  });
  ```
- This guarantees that a mentee only sees tasks assigned by a mentor when that mentor is selected, preventing cross-mentor clutter.

### 12.2.2 Reputation Points (+20 Pts) & Idempotency Rules
- Completing a mentor-assigned task (`isComplete === true` and `addedBy === "mentor"`) awards `+20` reputation points:
  ```javascript
  await Promise.all([
    User.findByIdAndUpdate(studentId, { $inc: { "studentProfile.totalPoints": 20 } }),
    StudentProfile.findOneAndUpdate({ userId: studentId }, { $inc: { totalPoints: 20 } })
  ]);
  ```
- The `pointsAwarded: true` boolean prevents duplicate points if toggled repeatedly.
- If an incomplete task is untoggled, points are deducted safely (`-20`), ensuring points total never drops below 0.

### 12.2.3 Analytics Integrity & Deletion Safety
- Deleting an action with `completed === true` is rejected for hard-delete; it is transitioned to `status: "archived"`.
- This ensures historical milestone completion metrics in institutional program analytics (M10) remain durable and immutable.

### 12.2.4 Daily Planner 3-Ledger Architecture (Ongoing, Completed, Missed)
Both student and mentor dashboards categorize task records dynamically into three unambiguous operational ledgers:
1. **Ongoing:** `completed === false` and `dueDate` falls on or after the start of the current local day (active deadline at `23:59:59.999`).
2. **Completed:** `completed === true` (ordered latest completion timestamp first).
3. **Missed:** `completed === false` and `dueDate` falls before the start of the current local day.

**Data Retention & Late Completion:**
- Automated destructive purging of overdue tasks is strictly prohibited. Missed tasks remain visible in the "Missed" ledger to preserve historical accountability.
- Users can toggle missed tasks late; upon completion, `completed: true` is stamped, `completedAt` is recorded, and reputation points (+20 pts) are awarded idempotently.

## 12.3 SharedNote Model (`sharedNotes`)

Shared notes allow mentors to publish guidance notes, code review comments, and resource links directly into the student's mentorship workspace.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `mentorId` | ObjectId | Yes | References author mentor `User._id` (indexed) |
| `mentorshipId` | ObjectId | No | References active `Mentorship._id` |
| `title` | String | Yes | Note title |
| `content` | String | Yes | Note content / resources |
| `createdAt` | Date | Yes | Timestamp (filtered strictly: `createdAt >= Mentorship.startDate`) |
| `updatedAt` | Date | Yes | Update timestamp |

## 12.4 Feedback Model (`feedback`)

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | String | No | Tenant isolation identifier (default `"INST-001"`) |
| `mentorId` | ObjectId | No | References rated mentor `User._id` (indexed) |
| `mentorshipId` | ObjectId | Yes | References `Mentorship._id` |
| `sessionId` | ObjectId | No | References `Session._id` (partial unique `{ sessionId: 1, submittedBy: 1 }`) |
| `submittedBy` | ObjectId | Yes | References `User._id` |
| `submittedByRole` | String | Yes | `"student"` or `"mentor"` |
| `rating` | Number | Yes | Numeric rating (1 to 5 scale) |
| `comments` | String | No | Qualitative written feedback |
| `aspects` | Object | No | `{ preparation, punctuality, guidanceQuality, actionability }` (1–5) |
| `submittedAt` | Date | Yes | Submission timestamp |

---

# 13. M8 — Engagement (`engagement_snapshots`)

## 13.1 EngagementSnapshot

| Field | Type | Required | Notes |
|---|---|---|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | String | No | Tenant scope (default `"INST-001"`) |
| `mentorshipId` | ObjectId | Yes | References `Mentorship._id` |
| `status` | String | Yes | `thriving` \| `healthy` \| `at_risk` \| `stalled` |
| `score` | Number | No | Health score |
| `lastMeaningfulActivityAt` | Date | No | Latest session/activity timestamp |
| `daysSinceLastActivity` | Number | No | Computed inactivity duration |
| `criteriaVersion` | String | No | Default `"v1.0"` |
| `nudgeIssuedAt` | Date | No | Last nudge timestamp (cooldown guard) |
| `assessedAt` | Date | Yes | Assessment timestamp |

---

# 14. M9 — Messaging & Real-Time Communication

## 14.1 Message Model (`messages`)

The `Message` model supports bilateral, real-time communication scoped strictly to an active `Mentorship`. It supports text messages up to 4,000 characters and Cloudinary-hosted rich file attachments (documents, code snippets, resumes, images).

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `mentorshipId` | ObjectId | Yes | References parent `Mentorship._id` (indexed) |
| `senderId` | ObjectId | Yes | References author `User._id` (indexed) |
| `senderRole` | String | Yes | `"student"` or `"mentor"` |
| `content` | String | No | Sanitized message text (trimmed, max 4,000 characters) |
| `fileUrl` | String | No | Cloudinary secure CDN download URL (`https:`) |
| `fileName` | String | No | Original client filename |
| `fileType` | String | No | MIME type (e.g. `image/png`, `application/pdf`, `text/plain`) |
| `fileSize` | Number | No | File size in bytes (max 10MB enforced at API boundary) |
| `isEdited` | Boolean | Yes | Indicates whether message content was edited (default: false) |
| `editedAt` | Date | No | Exact UTC timestamp when the edit occurred |
| `isDeleted` | Boolean | Yes | Soft-delete flag displaying "This message was deleted" (default: false) |
| `deletedAt` | Date | No | Exact UTC timestamp of deletion |
| `createdAt` | Date | Yes | Creation timestamp (used for reverse-chronological indexing) |
| `updatedAt` | Date | Yes | Last update timestamp |

## 14.2 Real-Time WebSocket Infrastructure (Pusher)

Alma delivers bilateral message, support, and ops dispatch via Pusher Channels with HTTP fallback:
- **Private Channels (`POST /api/pusher/auth`):**
  - `private-chat-${mentorshipId}`: `new-message`, `message-edited`, `message-deleted` (authorized strictly for active bilateral `studentId`/`mentorId`).
  - `private-support-${ticketId}`: officer–admin support ticket replies (authorized for `isAdminRole` or owning `isOfficerRole`).
  - `private-admin-ops`: admin operational telemetry (authorized strictly for `isAdminRole`).
- **Cohort Broadcast Channel:** `mentor-broadcast-${mentorId}` (dispatched via `broadcastToMentorChannel()` for announcements and poll updates).

## 14.3 Privacy & Contact Detail Shielding (Invariant 2)

- In adherence to Invariant 2, the `Message` document contains only platform user IDs (`senderId`) and role tags.
- Direct alumni email addresses, phone numbers, and social coordinates are never stored in or returned from message queries.
- Real-time events publish sanitized message payloads stripped of personal identifiers.

## 14.4 WhatsApp-Style Message Governance & Edit Window
Sent messages are editable only within an institution-configured time window:
- Governed by `NEXT_PUBLIC_CHAT_MESSAGE_EDIT_WINDOW_MINUTES` (defaults to 15 minutes if unset).
- After the window elapses, the server rejects edit mutations with an HTTP 400 error.
- Deletions are soft (`isDeleted: true`); UI shows `"This message was deleted"` and attachments are purged.

## 14.5 Mentor Broadcasts & Community Polling (`broadcasts`)

Mentors dispatch announcements and single/multi-choice community polls via `src/actions/broadcast.ts` stored in the **`Broadcast`** collection (`broadcasts`), with ballots stored inside an embedded **`poll.votes[]`** array updated atomically via MongoDB `$pull` / `$push`:

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `mentorId` | ObjectId | Yes | References author mentor `User._id` (indexed `{ mentorId: 1, createdAt: -1 }`) |
| `institutionId` | String | No | Tenant scope (default `"INST-001"`) |
| `content` | String | No | Announcement body (max 5000 chars) |
| `pinned` | Boolean | No | Pin toggle (`default: false`) |
| `poll` | Object | No | Nullable embedded poll: `{ question, options: [{ id, text }], allowMultipleAnswers, showVotersToMentees, isClosed, votes: [{ studentId, optionIds[], votedAt }] }` |
| `createdAt`, `updatedAt` | Date | Yes | Timestamps |

Polls are closed manually via `poll.isClosed` rather than scheduled expiry workers, and `showVotersToMentees` defaults to `false` for mentee ballot privacy.

---

# 15. M10 — Analytics and Audit

## 15.1 Analytics Persistence

P11 programme analytics are initially derived from operational collections.

A separate analytics database is not required at this stage.

Metrics include:

- active mentorships;
- participation rate;
- request acceptance rate;
- session frequency and completion;
- goal completion;
- mentor utilisation;
- engagement decay and recovery;
- student and mentor satisfaction;
- mentoring participation correlated with placement outcomes.

Precomputed aggregates may be introduced only when measured workload requires them.

## 15.2 ProgrammeConfiguration

Administrator-managed matching, request, and engagement policies are
persisted as institution-scoped, versioned configuration rather than
being represented only by environment variables.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | ObjectId | Yes | Tenant scope |
| `version` | Number | Yes | Monotonically increasing policy version |
| `matchingWeights` | Object | Yes | Matching configuration |
| `requestPolicy` | Object | Yes | Throttling and expiry settings |
| `engagementSettings` | Object | Yes | Weekly assessment and thresholds |
| `effectiveFrom` | Date | Yes | Effective time |
| `updatedBy` | ObjectId | Yes | Administrator actor |
| `createdAt` | Date | Yes | Creation |
| `updatedAt` | Date | Yes | Update |

Each update creates a new auditable version or an equivalent history
record. The active version is selected within the authenticated
institution context.

## 15.3 PlacementOutcome

Placement outcomes are imported from or synchronized with an approved
institutional source. They are not inferred from mentoring activity.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | ObjectId | Yes | Tenant scope |
| `studentUserId` | ObjectId | Yes | Student associated with the outcome |
| `outcomeType` | String | Yes | Institution-defined outcome classification |
| `occurredAt` | Date | Yes | Outcome date/time |
| `sourceSystem` | String | Yes | Approved institutional source |
| `externalReference` | String | No | Source-system reference; protected |
| `createdAt` | Date | Yes | Creation |
| `updatedAt` | Date | Yes | Update |

PlacementOutcome data is restricted to authorized institutional analytics
and must not be exposed directly to students or mentors.

## 15.4 OutboxEvent

The durable outbox records asynchronous work created by a committed
business change. It is a cross-cutting persistence entity rather than a
source of truth for the underlying business record.

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | ObjectId | Yes | Tenant scope |
| `eventType` | String | Yes | Domain-event classification |
| `aggregateType` | String | Yes | Affected business entity type |
| `aggregateId` | ObjectId | Yes | Affected business entity |
| `deduplicationKey` | String | Yes | Stable event identity |
| `payload` | Object | Yes | Minimal non-sensitive event data |
| `status` | String | Yes | `pending`, `dispatched`, `failed` |
| `availableAt` | Date | Yes | Earliest dispatch time |
| `attempts` | Number | Yes | Dispatch-attempt count |
| `lastError` | String | No | Sanitized failure information |
| `dispatchedAt` | Date | No | Successful queue submission time |
| `createdAt` | Date | Yes | Creation |
| `updatedAt` | Date | Yes | Update |

The outbox event is written with the related business change. Dispatch is
idempotent, and an event is marked `dispatched` only after successful
submission to the background queue. Event payloads must not contain
unnecessary personal or restricted contact data.

## 15.5 AuditEntry / AuditLog Model (`audit_entries`)

`AuditEntry` (re-exported with alias `AuditLog` in `src/lib/models/Analytics.ts`) records immutable compliance events for officer verification reviews, capacity overrides, mentorship/account terminations, and admin lifecycle actions:

| Field | Type | Required | Notes |
|---|---|---:|---|
| `_id` | ObjectId | Yes | Primary identifier |
| `institutionId` | String | No | Tenant scope (default `"INST-001"`) |
| `actorId` | ObjectId | No | Executing actor `User._id` (indexed) |
| `actorRole` | String | No | Role at time of action |
| `action` | String | Yes | Audited action identifier |
| `resource` | String | Yes | Target resource type (indexed with `institutionId`) |
| `resourceId` | String | No | Target record identifier |
| `details` | Mixed | No | Contextual justification / before-after payload |
| `ipAddress`, `userAgent` | String | No | Request provenance |
| `timestamp`, `createdAt` | Date | Yes | Immutable creation timestamp (`updatedAt: false`) |

---

# 15A. Governance, Job Board & Admin Operations Schemas

| Domain | Collections | Model Source | Key Schemas & Rules |
|---|---|---|---|
| **Governance & Appeals** | `grievances`, `officer_broadcasts` | `Grievance.ts`, `OfficerBroadcast.ts` | `Grievance`: `category` (`mentor_misconduct`, `student_misconduct`, `pause_dispute`, `termination_appeal`, `platform_issue`, `other`), `status` (`open`, `under_review`, `resolved`, `dismissed`), threaded `messages[]`. `OfficerBroadcast`: `targetAudience` (`alumni`, `mentees`, `both`), `priority`, `acknowledgedBy[]`. |
| **Alumni Job & Referral Board** | `jobposts`, `jobreferralrequests` | `JobPost.ts` | `JobPost`: TTL index on `expiresAt` (`expireAfterSeconds: 0`), `offersReferral`, `referralLimit`. `JobReferralRequest`: unique `{ jobPostId: 1, studentId: 1 }`, `status` (`pending`, `referred`, `declined`). |
| **Admin Ops & Observability** | `support_tickets`, `support_messages`, `system_alerts`, `platform_settings`, `email_dispatch_logs`, `api_latency_metrics`, `load_test_runs`, `system_logs` | `AdminOps.ts`, `SystemLog.ts` | 7-day TTL on `api_latency_metrics`; 30-day TTL on `system_logs`; 90-day TTL on `email_dispatch_logs`; deduplicated `SystemAlert.fingerprint`; `LoadTestRun` percentile metrics (`p50Ms`, `p95Ms`, `p99Ms`). |
| **FastAPI ML Vector Store** | SQLite `profiles` (`backend/data/alma_profiles.db`) | `backend/app/db.py` | Stores synced mentor text hashes, `BAAI/bge-small-en-v1.5` 384-d embeddings, and normalized profile metadata for Stage 1 vector search. |

---

# 16. Entity Relationships and ERD

```mermaid
erDiagram
    INSTITUTION ||--o{ USER : contains
    USER ||--o| ALUMNI_PROFILE : has
    USER ||--o| STUDENT_PROFILE : has
    USER ||--o| MENTOR_CAPACITY : owns
    USER ||--o{ VERIFICATION_REQUEST : submits
    VERIFICATION_REQUEST ||--o{ VERIFICATION_DOCUMENT : contains
    USER ||--o{ MENTORSHIP_GOAL_REQUEST : creates
    MENTORSHIP_GOAL_REQUEST ||--o{ RECOMMENDATION_SNAPSHOT : ranks
    USER ||--o{ MENTORSHIP_REQUEST : sends_or_receives
    USER ||--o{ MENTORSHIP : participates
    MENTORSHIP ||--o{ SESSION : schedules
    USER ||--o{ MENTOR_SESSION : books
    MENTOR_SESSION ||--o{ MENTOR_SESSION_SLOT : reserves
    MENTORSHIP ||--o{ GOAL : tracks
    GOAL ||--o{ ACTION : breaks_down
    MENTORSHIP ||--o{ FEEDBACK : rates
    MENTORSHIP ||--o{ ENGAGEMENT_SNAPSHOT : assesses
    MENTORSHIP ||--o{ MESSAGE : messages
    USER ||--o{ BROADCAST : publishes_polls
    USER ||--o{ GRIEVANCE : appeals_or_reports
    USER ||--o{ OFFICER_BROADCAST : announces
    USER ||--o{ JOB_POST : posts
    JOB_POST ||--o{ JOB_REFERRAL_REQUEST : receives
    USER ||--o{ SUPPORT_TICKET : opens
    SUPPORT_TICKET ||--o{ SUPPORT_MESSAGE : threads
    INSTITUTION ||--o{ AUDIT_ENTRY : audits
```

## Relationship Summary

```text
Institution
 ├── Users (6 roles across Student / Mentor / Officer / Admin portals)
 ├── VerificationRequest(s) -> VerificationDocument(s) (id_proof, extra, live_face_capture)
 ├── Mentorship(s) -> Message(s), SharedNote(s), Goal(s)/Action(s), Feedback, EngagementSnapshot
 ├── MentorSession(s) -> MentorSessionSlot(s) (5-min unique overlap lock)
 ├── Broadcast(s) (w/ embedded poll.votes[]) & OfficerBroadcast(s)
 ├── Grievance(s), JobPost(s) -> JobReferralRequest(s)
 └── SupportTicket(s) -> SupportMessage(s), SystemAlert(s), SystemLog(s), ApiLatencyMetric(s)
```

---

# 17. Indexes and Query Strategy

Indexes are defined directly in Mongoose schemas (`src/lib/models/`):

## 17.1 Core Indexes

```text
institutions
  { code: 1 } UNIQUE

users
  { email: 1 } UNIQUE
  { role: 1, isVerified: 1, verificationStatus: 1, institutionId: 1 }

studentprofiles / alumniprofiles (`MentorProfile`, `AlumniProfile`)
  { userId: 1 } UNIQUE

verification_requests
  { institutionId: 1, status: 1, submittedAt: -1 }
  { userId: 1, createdAt: -1 }

expertise_tags
  { institutionId: 1, name: 1 } UNIQUE

mentorcapacities
  { mentorId: 1 } UNIQUE
  { mentorId: 1, acceptingRequests: 1, status: 1 }

mentorshiprequests
  { studentId: 1, mentorId: 1 } UNIQUE PARTIAL (status = "pending")
  { mentorId: 1, status: 1, createdAt: -1 }
  { studentId: 1, status: 1, createdAt: -1 }

mentorships
  { studentId: 1, mentorId: 1 } UNIQUE PARTIAL (status = "active")

mentorsessions & mentorsessionslots
  { mentorId: 1, status: 1, startTime: 1, endTime: 1 }
  { menteeIds: 1, startTime: 1 } (Multikey)
  { mentorId: 1, requestId: 1 } UNIQUE PARTIAL (requestId string)
  { mentorId: 1, slot: 1 } UNIQUE (`MentorSessionSlot`)

feedback
  { sessionId: 1, submittedBy: 1 } UNIQUE PARTIAL (sessionId exists)
  { mentorId: 1, submittedByRole: 1 }

messages & broadcasts
  { mentorshipId: 1, createdAt: -1 } (`Message`)
  { mentorId: 1, createdAt: -1 } (`Broadcast`)

jobposts & jobreferralrequests
  { expiresAt: 1 } TTL (expires: 0) (`JobPost`)
  { jobPostId: 1, studentId: 1 } UNIQUE (`JobReferralRequest`)

authrefreshtokens / authratelimits / authemailotps
  { expiresAt: 1 } / { resetAt: 1 } TTL (expires: 0)
  { key: 1 } UNIQUE (`AuthRateLimit`)

system_logs / api_latency_metrics / email_dispatch_logs / load_test_runs
  { createdAt: 1 } TTL (30d `system_logs`, 7d `api_latency_metrics`, 90d `email_dispatch_logs`)
  { route: 1, createdAt: -1 } (`ApiLatencyMetric`)
  { fingerprint: 1 } UNIQUE (`SystemAlert`)

audit_entries
  { institutionId: 1, timestamp: -1 }
  { actorId: 1, timestamp: -1 }
```

## 17.2 Search

Mentor discovery starts with MongoDB capabilities.

Atlas Search may be introduced if actual discovery/facet workloads require it. The architecture does not require a second search system by default.

---

# 18. Integrity and Concurrency Rules

## 18.1 Capacity

Critical invariant:

```text
activeMentees ≤ maxConcurrentMentees
```

Acceptance must use an atomic conditional update.

P11 explicitly requires Track J concurrent-capacity enforcement through a
conditional update that fails once the limit has been reached (P11 §8).

## 18.2 Request State

```text
pending → accepted
pending → declined
pending → expired
```

Terminal states cannot be reopened through ordinary user action.

## 18.3 Relationship Creation

```text
accepted request
      ↓
mentorship
```

The same accepted request must not create multiple mentorship documents.

## 18.4 Expiry

Expiry candidates must satisfy:

```text
status = pending
AND expiresAt ≤ current time
```

Repeated expiry processing must be idempotent.

## 18.5 Institution Isolation

Every domain query must preserve institution context.

A request scoped to one institution must not return records belonging to another institution.

Every persisted reference between domain records must also be
institution-consistent. Before a relationship is written, the referenced
records must belong to the same institution as the record being created
or updated. A cross-institution reference must be rejected, even when the
referenced document identifier is otherwise valid.

## 18.6 Verification State Consistency

VerificationRequest records preserve verification workflow history.
Alumnus.verificationStatus is the current mentor-eligibility projection.
A verification decision must update the corresponding current Alumnus
status consistently with the request outcome. Terminal verification
history must not be overwritten, and mentor eligibility must not be
derived from an arbitrary historical request.

---

# 19. Privacy and Sensitive Data

## 19.1 Alumni Contact Data

The `Alumnus` collection may contain:

```text
email
phone
```

These are restricted fields.

They must never appear in student-facing projections.

P11 explicitly requires alumni email and phone never to be exposed to
students at any point, including matching results, and requires explicit
testing (P11 §§8, 15, 17, 22).

## 19.2 Student-Safe Projection

```text
Alumnus
   ↓
Authorization
   ↓
Privacy projection
   ↓
Student-safe representation
```

## 19.3 Verification Documents

Verification binaries are kept in object storage.

MongoDB stores required metadata/reference information only.

Access is authorized and uses short-lived signed access.

---

# 20. Data Lifecycle and Retention

## 20.1 General Rule

Retention is entity-specific and follows institutional/legal requirements.

The database design does not impose seven-year retention on every P11 record.

## 20.2 Long-Lived Records

Likely long-lived records include:

- verification history;
- mentorship history;
- sessions;
- goals;
- feedback;
- engagement snapshots;
- audit entries.

## 20.3 Derived/Temporary Data

Potential shorter-lived records include:

- matching snapshots;
- temporary document metadata;
- transient processing state.
- dispatched or retryable outbox events, subject to the event-retention policy.

Exact periods remain open.

## 20.4 Deletion

Deletion/anonymisation must preserve mandatory audit and retention obligations.

Historical mentoring records must not be blindly cascade-deleted until the applicable retention policy is finalized.

---

# 21. Transactions and Atomic Operations

## 21.1 Capacity-Safe Update

Conceptual operation:

```text
MentorCapacity
WHERE
  institutionId = authenticated institution
  AND
  alumnusId = target mentor
  AND activeMentees < maxConcurrentMentees

UPDATE
  activeMentees = activeMentees + 1
```

If the conditional update affects no record:

```text
capacity unavailable
→ acceptance fails
→ no active mentorship is created
```

## 21.2 Multi-Document Consistency

For the production MongoDB replica-set deployment, transactions shall be
used where multiple durable state changes must succeed or fail together.

The mandatory architectural property is correctness of the business invariant, not use of a transaction for every operation.

For mentorship acceptance and ending, the capacity-counter change and the
corresponding Mentorship state change must be committed as one consistency
boundary. No independent code path may increment or decrement
activeMentees without the corresponding relationship transition.

## 21.3 Idempotency

Retryable operations must not create duplicate business outcomes, including:

- request acceptance;
- request expiry;
- notification-event creation;
- engagement assessment.
- outbox dispatch.

---

# 22. Seed Data and Demo Readiness

P11 requires a verified seed set of **at least 50 alumni profiles** (P11
§13).

The seed dataset should exercise:

- verified and unverified alumni;
- different expertise and industries;
- varied mentor capacities;
- available and paused mentors;
- different student career goals;
- pending/accepted/declined/expired requests;
- active mentorships;
- sessions;
- goals/action items;
- feedback;
- multiple engagement states.

Seed scripts shall be idempotent and safe to run against an empty database, consistent with CES.

---

# 23. Database Traceability

| Database Area | SRS / HLD Source | P11 Source |
|---|---|---|
| Institution | HLD institution/tenant context | CES architecture |
| User | SRS actors/authentication | P11 §6 |
| Alumnus | FR-M1 | P11 §§4–5, 8 |
| VerificationRequest | FR-M1 | P11 §8 |
| ExpertiseTag | FR-M1 | P11 §8 |
| MentorCapacity | FR-M2 | P11 §§5, 8 |
| AvailabilityWindow | FR-M2 | P11 §8 |
| StudentProfile | FR-M3 | P11 §§3–5, 8 |
| CareerGoal | FR-M3 | P11 §8 |
| MatchScore | FR-M4 | P11 §8 |
| MentorshipRequest | FR-M5 | P11 §§4–5, 8 |
| Mentorship | FR-M5 | P11 §8 |
| Session | FR-M6 | P11 §8 |
| Goal | FR-M7 | P11 §8 |
| ActionItem | FR-M7 | P11 §8 |
| Feedback | FR-M7 | P11 §8 |
| EngagementSnapshot | FR-M8 | P11 §8 |
| Message | FR-M9 | P11 §8 |
| AuditEntry | Security/Audit requirements | P11 §§5, 15, 22 |
| OutboxEvent | HLD durable outbox architecture | CES background-processing requirements |
| Capacity atomicity | HLD concurrency architecture | P11 §8 |
| Contact privacy | HLD privacy architecture | P11 §§8, 15, 17, 22 |
| Background expiry | HLD background processing | P11 §8 |
| Seed data | HLD/demo readiness | P11 §13 |

---

# 24. Open Database Decisions

The following items remain intentionally open because the upstream PRD/SRS/HLD/P11 source do not fully determine them:

### Identity
- Exact normalization of the university SSO identifier.
- Whether one user may hold multiple roles.

### Alumni
- Final professional-profile field set.
- Final expertise/industry/interest taxonomy.
- Exact protection mechanism for restricted contact fields.

### Verification
- Exact verification-document types.
- Multiple active verification submissions policy.
- Exact document metadata.

### Capacity
- Exact definition of an active mentee.
- Capacity-change rules while active mentees exist.
- Whether historical student/mentor relationships may repeat.

### Requests
- Exact throttling counting semantics.
- Exact duplicate-request policy.
- Exact expiry duration.

### Matching
- Whether `MatchScore` is persisted or treated as a transient/short-lived snapshot.
- Exact matching-version representation.
- Retention period for stored match results.

### Sessions
- Exact calendar-event reference strategy.
- Exact video-provider reference strategy.
- Session-conflict policy.

### Engagement
- Exact threshold values.
- Snapshot retention period.
- Exact recovery semantics.

### Analytics
- Whether precomputed aggregate documents are necessary after performance testing.
- Exact placement-outcome fields allowed for correlation.

### Asynchronous Events
- Exact outbox event-type catalogue.
- Outbox retention and failed-event escalation policy.

---

## Document Control

| Field | Value |
|---|---|
| Document | Database Design & Entity–Relationship Model |
| Project | P11 — Alumni Mentorship and Career Network (Alma) |
| Version | 1.1 |
| Status | Implemented Production Baseline (`ayush` / `0ce264f`) |
| Database | MongoDB 7+ (+ SQLite `alma_profiles.db`) |
| ODM | Mongoose (`^9.11.4` — 18 schema files, 45 model registrations) |
| Architecture | Track J — Path J1 |
| Product / System / Arch Baselines | `docs/PRD.md`, `docs/SRS.md`, `docs/System_Architecture.md` |
| Project Source | `docs/P11_Project_Source.md` — P11 source extract |
| Engineering Standard | CES |
