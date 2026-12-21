# System Architecture / High-Level Design (HLD)

## Project 11 --- Alumni Mentorship and Career Network

| Field | Value |
| --- | --- |
| Product | Verified Alumni Mentorship Matching and Engagement Platform |
| Project ID | P11 |
| Document | System Architecture / High-Level Design (HLD) |
| Version | 1.1 |
| Status | Implemented Production Architecture (`ayush` branch, `0ce264f`) |
| Architecture Track | Track J — Path J1 (Next.js 16.3.4 Full-Stack + FastAPI BGE ML Service) |
| Primary Product Baseline | P11 PRD (`docs/PRD.md`) |
| Primary System Baseline | P11 SRS (`docs/SRS.md`) |
| P11 Source Baseline | `docs/P11_Project_Source.md` |
| Engineering Standard | EduRev Common Engineering Standard (CES) |

------------------------------------------------------------------------

## Table of Contents

| No. | Section | Purpose |
| ---: | --- | --- |
| 1 | [Architecture Purpose](#1-architecture-purpose) | Defines the role and goals of the architecture. |
| 2 | [Architecture Drivers](#2-architecture-drivers) | Identifies the requirements that most strongly influence architecture. |
| 3 | [Architecture Decisions](#3-architecture-decisions) | Records the major architectural choices for P11. |
| 4 | [System Context](#4-system-context) | Shows the system boundary and its external actors and systems. |
| 5 | [Container-Level Architecture](#5-container-level-architecture) | Defines the major runtime components. |
| 6 | [Application Architecture](#6-application-architecture) | Defines the internal modular-monolith structure and responsibilities. |
| 7 | [Module Architecture](#7-module-architecture) | Defines module ownership, dependencies, and internal service boundaries. |
| 8 | [Request and Data Flow](#8-request-and-data-flow) | Shows how major operations move through the system. |
| 9 | [Background Processing Architecture](#9-background-processing-architecture) | Defines queues and scheduled processing. |
| 10 | [Matching and Recommendation Architecture](#10-matching-and-recommendation-architecture) | Defines the architectural placement of mentor matching. |
| 11 | [Capacity and Concurrency Architecture](#11-capacity-and-concurrency-architecture) | Defines how the mentor-capacity invariant is protected. |
| 12 | [Authentication and Authorization Architecture](#12-authentication-and-authorization-architecture) | Defines identity and access-control architecture. |
| 13 | [Privacy and Data-Protection Architecture](#13-privacy-and-data-protection-architecture) | Defines the architecture for protecting restricted data. |
| 14 | [Integration Architecture](#14-integration-architecture) | Defines how external services are isolated and consumed. |
| 15 | [Notification and Messaging Architecture](#15-notification-and-messaging-architecture) | Defines communication and realtime architecture. |
| 16 | [Caching, Rate Limiting, and State](#16-caching-rate-limiting-and-state) | Defines Redis responsibilities. |
| 17 | [Observability and Operational Architecture](#17-observability-and-operational-architecture) | Defines logs, monitoring, health checks, and operational visibility. |
| 18 | [Security Architecture](#18-security-architecture) | Defines architectural security controls. |
| 19 | [Reliability and Failure Handling](#19-reliability-and-failure-handling) | Defines resilience and recovery behaviour. |
| 20 | [Scalability and Performance Architecture](#20-scalability-and-performance-architecture) | Shows how the architecture supports CES performance targets. |
| 21 | [Deployment Architecture](#21-deployment-architecture) | Defines environments and production deployment topology. |
| 22 | [Configuration and Secrets](#22-configuration-and-secrets) | Defines configuration management. |
| 23 | [Architecture Decision Records](#23-architecture-decision-records) | Summarizes the decisions that guide implementation. |
| 24 | [Architecture Traceability](#24-architecture-traceability) | Maps architecture decisions to SRS requirements. |

------------------------------------------------------------------------

# 1. Architecture Purpose

This HLD defines **how the P11 software system is structured** to
satisfy the P11 PRD and SRS baselines.

It defines:

-   architectural style;
-   runtime components;
-   module boundaries;
-   responsibility ownership;
-   communication patterns;
-   data-access boundaries;
-   background processing;
-   concurrency protection;
-   authentication and authorization architecture;
-   privacy architecture;
-   external integrations;
-   deployment topology;
-   observability;
-   resilience;
-   scalability.

This document does not define the detailed API contract or the detailed
database schema.

------------------------------------------------------------------------

# 2. Architecture Drivers

The following SRS requirements have the strongest influence on the
architecture.

## 2.1 Mentor Capacity Must Never Be Exceeded

The system must protect the mentor-capacity invariant even when multiple
acceptance operations occur concurrently.

This makes **atomic capacity enforcement** a critical architectural
concern.

## 2.2 Alumni Contact Details Must Never Leak

The architecture must ensure that student-facing responses cannot
accidentally expose alumni email addresses or phone numbers.

Privacy therefore must be enforced at the server-side data-output
boundary and not only in the UI.

## 2.3 Business Logic Must Be Centralized

Business rules such as:

-   request eligibility;
-   throttling;
-   request expiry;
-   capacity;
-   matching;
-   relationship state transitions;
-   engagement assessment

must have a clear server-side owner.

## 2.4 Background Work Must Not Block Interactive Requests

P11 contains recurring or potentially slow work such as:

-   request expiry;
-   engagement assessment;
-   reminders;
-   notification delivery;
-   analytics/report generation.

These activities must be separated from interactive request handling.

## 2.5 Modular Growth

The CES requires a **modular monolith**, with modules separated so they
can later be extracted if necessary.

P11 therefore uses module boundaries rather than a microservice
architecture.

## 2.6 Scale

The shared CES baseline requires support for:

-   2,000 sustained concurrent users;
-   5,000 peak concurrent users;
-   API p95 under 400 ms for reads;
-   API p95 under 800 ms for writes;
-   interactive reporting under 3 seconds.

The architecture must allow the request-serving layer and background
work to scale independently.

------------------------------------------------------------------------

# 3. Architecture Decisions

## 3.1 Selected Delivery Track

**Decision:** Track J — Path J1 (Next.js Full-Stack).

The P11 implementation follows the Track J technology family with Path
J1 as the selected delivery path. Path J1 uses Next.js as the full-stack
application framework, with the App Router, Route Handlers, and Server
Actions owning the web and server-side application boundary. P11
specifies Next.js + Node.js + MongoDB for Track J.

------------------------------------------------------------------------

## 3.2 Architecture Style

**Decision:** Modular monolith.

The P11 system will initially run as a modular application rather than a
collection of independent microservices.

The CES requires modules to be separately structured, with documented
internal service interfaces and no cross-module direct database access.
Business logic must be unit-testable without HTTP.

------------------------------------------------------------------------

## 3.3 Primary Data Store

**Decision:** MongoDB 7+ with Mongoose.

MongoDB is the required Track J database family. Production shall use a
replica set.

Mongoose is selected as the persistence layer so each module can own its
data-access models without allowing other modules to directly access
those models.

------------------------------------------------------------------------

## 3.4 Distributed Cache, Rate Limiting & Mutex Locking

**Decision:** Upstash Serverless Redis (`@upstash/redis`) via HTTP/REST.

Upstash provides:
-   **Distributed Mutex Locks:** `acquireMentorLock(mentorId)` guarantees that concurrent mentorship acceptance requests cannot push an alumni mentor past their declared `maxMentees` limit (Invariant 1).
-   **Ephemeral Credentials:** Secure 10-minute storage for email OTP login codes (`REDIS_OTP_TTL_SECONDS`).
-   **In-Memory Rate Limiting:** Centralized observation buckets (`AUTH_RATE_LIMIT_WINDOW_SECONDS` / `AUTH_RATE_LIMIT_MAX_ATTEMPTS`) safeguarding public auth routes.
-   **High-Throughput Caching:** Sub-5ms caching for mentor discovery directories (`REDIS_MENTORS_CACHE_TTL_SECONDS`), student analytics, and officer dashboards.

By using HTTP-based REST communication, Upstash avoids persistent socket exhaustion during serverless cold starts.

------------------------------------------------------------------------

## 3.5 Realtime Messaging, Support & Attachments

**Decision:** Pusher Channels (`pusher-js` client + `pusher` server SDK) with HTTP fallback and Cloudinary CDN storage for rich attachments.

In-platform bilateral messaging is scoped strictly to authenticated users with active `Mentorship` relationships via Server Actions (`sendMessageAction`, `uploadChatAttachmentAction` in `src/actions/chat.ts`). Real-time delivery uses Pusher private channels (`private-chat-${mentorshipId}`) ensuring instant message arrival without maintaining dedicated persistent Node.js socket server state. Admin-Officer operational support threads use `private-support-${ticketId}` and admin ops telemetry uses `private-admin-ops` (all authorized via `POST /api/pusher/auth`). Binary file attachments (resumes, architecture diagrams, code files) are signed server-side and uploaded to Cloudinary (10MB limit) with authenticated proxy downloads via `GET /api/v1/chat/download`.

------------------------------------------------------------------------

## 3.6 UI Framework & 4-Portal Isolation

**Decision:** Next.js 16.3.4 App Router with `src/proxy.ts` edge isolation and consolidated role-specific workspaces.

The application uses the Next.js App Router with Server Components by default (consolidated loaders such as `student-workspace-data.ts`, `mentor-workspace-data.ts`) and Client Components using the Alma × LPU theme (`Plus Jakarta Sans`, `Newsreader`, `JetBrains Mono`). `src/proxy.ts` enforces strict **4-portal isolation**: `/student/*` (student), `/mentor/*` (alumni/mentor), `/officer/*` (alumni relations / placement officer), and `/admin/*` (system administrator), with zero cross-portal redirects (mismatches clear all auth cookies and redirect to `/login`) and `/account-notice` for 7-day termination appeals.

------------------------------------------------------------------------

## 3.7 Authentication & Mandatory Admin 2FA

**Decision:** Email/password (`bcryptjs`) and Resend email OTP authentication issuing 7-day JWT `access_token` cookies (`jose`) and 30-day rotating, revocable `refresh_token` families (`AuthRefreshToken`), alongside Better Auth (`twoFactor` & `emailOTP` plugins). University OIDC SSO is deferred.

- **System Administrators (`administrator`):** Mandatory 2FA challenge via `issueAdmin2faChallengeResponse()` (`admin_2fa_challenge` cookie, 5-minute TTL) verified at `POST /api/v1/auth/admin-verify-2fa` using `otplib` TOTP (`verifySync`) or a 6-digit Resend Email OTP fallback.
- **Institutional Officers (`alumni_relations_officer` / `placement_officer`):** Provisioned by Administrators with `mustChangePassword: true` and gated by `OfficerForcePasswordGate` until first-login password rotation.

------------------------------------------------------------------------

## 3.8 Daily Planner & Sub-Task Architecture (M7)

**Decision:** Dynamic 3-Ledger Task Management with Idempotent Gamification.

Tasks (`Action` model, including `linkedMenteeId` for mentor-owned tracking) are partitioned dynamically into three distinct ledgers:
-   **Ongoing:** Active items where `dueDate` is on or after the current local date (until `23:59:59.999`).
-   **Completed:** Fully finished items displaying completion dates.
-   **Missed:** Incomplete items whose deadline elapsed prior to the current local date.

Historical task records are never auto-purged from MongoDB. Missed tasks can be completed late, and completing mentor-assigned tasks idempotently awards `+20` reputation points to the student's career profile.

------------------------------------------------------------------------

## 3.9 Officer Governance, 7-Day Termination & Admin Portal (M10 / Platform Ops)

**Decision:** Dedicated Institutional Officer Portal (`/officer`) with Governance Hub (`/officer/governance`), plus isolated Platform System Administration Portal (`/admin/*`).

- Officers approve/reject alumni verification (`institutional_id_proof`, `additional_document`, `live_face_capture`), pause mentors (`MentorCapacity.pauseSource: "officer"`), resolve formal `Grievance` tickets, publish `OfficerBroadcast` pop-ups, and schedule **7-day account terminations** (`terminationStatus: "pending_termination"`, `/account-notice` appeal page) with mandatory justification reasons written to `AuditLog` (`audit_entries`).
- System Administrators manage Officer provisioning/suspension (`/admin/officers`), live service health (`/admin/health`), 30-day structured logs + Grafana Cloud Loki (`/admin/logs`), API latency & `loadtest.mjs` benchmarks (`/admin/security`), and Officer-Admin support & budgets (`/admin/support`).

------------------------------------------------------------------------

## 3.10 Mentor Broadcast & Community Polling (M9.2)

**Decision:** Multi-Mentee Announcements and Embedded Real-Time Single/Multi-Choice Polls.

Mentors can broadcast updates (`Broadcast` collection in `src/lib/models/Broadcast.ts`) to all active mentees simultaneously (`mentor-broadcast-${mentorId}`) and initiate interactive polls (manual close via `poll.isClosed`, optional `showVotersToMentees`). Poll votes are stored inside `Broadcast.poll.votes[]` and updated atomically per `studentId` via MongoDB `$pull`/`$push` operations rather than a separate vote collection.

------------------------------------------------------------------------

## 3.11 WhatsApp-Style Chat Governance (M9.1)

**Decision:** Configurable Time-Window Message Editing and Soft Deletions.

Sent text messages can be modified within an institution-configured time window (`NEXT_PUBLIC_CHAT_MESSAGE_EDIT_WINDOW_MINUTES`, default 15 minutes). Message deletions are soft (`isDeleted: true`), replacing the text with `"This message was deleted"` and broadcasting real-time Pusher events.

------------------------------------------------------------------------

## 3.12 Alumni Job Board & Referral Pipeline

**Decision:** Verified Mentor Job Postings & Student Referral Triage (`JobPost` & `JobReferralRequest`).

Verified mentors publish opportunities (`/mentor/jobs`, `src/actions/jobs.ts`) with TTL expiration (`JobPost.expiresAt`) and optional referral slots (`offersReferral`, `referralLimit`). Students in the same `institutionId` browse active roles on `/student/jobs` and submit single-per-posting referral requests (enforced by `{ jobPostId: 1, studentId: 1 }` unique index); mentor identity and direct contact email remain shielded until referral approval/triage rules apply.

------------------------------------------------------------------------

# 4. System Context

## 4.1 Context Diagram

``` text
                         ┌───────────────────────────┐
                         │ Email / OTP / 2FA (Resend)│
                         └─────────────┬─────────────┘
                                       │
┌──────────────┐                  ┌────▼─────────────────────┐      ┌──────────────────────────┐
│   Student    ├─────────────────►│                          │◄────►│ FastAPI BGE ML Service   │
└──────────────┘                  │      ALMA PLATFORM       │      │ (Render + SQLite Store)  │
┌──────────────┐                  │   Next.js 16.3.4 Full-   │      └──────────────────────────┘
│ Alumni Mentor├─────────────────►│   Stack Modular Core     │
└──────────────┘                  │                          │◄────► MongoDB Atlas (Primary DB)
┌──────────────┐                  │  4 Isolated Portals:     │◄────► Upstash Redis (Locks/Cache)
│  Officer     ├─────────────────►│  /student, /mentor,      │◄────► Pusher Channels (WS)
│ (Relations/  │                  │  /officer, /admin        │◄────► Cloudinary (Docs & Media)
│  Placement)  │                  └─────────────┬────────────┘◄────► Grafana Cloud Loki (Logs)
└──────────────┘                                ▲
┌──────────────┐                                │
│ System Admin ├────────────────────────────────┘
└──────────────┘
```

Verification documents (including institutional ID proofs, supplementary PDFs/images, and `live_face_capture` selfies) are uploaded to Cloudinary (with small fallback data-URI tolerance if Cloudinary is offline) and reviewed through the M1 officer verification workflow. The application isolates uploaded binaries from domain queries.

*Note on Deferred Baseline Integrations:* Google/Microsoft Calendar OAuth sync, University OIDC SSO, external ERP/placement feeds, SMS gateways, and LinkedIn profile import remain deferred outside the live production runtime.

------------------------------------------------------------------------

# 5. Container-Level Architecture

The system runs across managed Next.js + Python FastAPI containers and external SaaS boundaries:

``` text
                         Internet / Users
                                │
                                ▼
                ┌────────────────────────────────┐
                │ Next.js 16.3.4 Full-Stack      │
                │ Application (Vercel / Node.js) │
                │                                │
                │ src/proxy.ts (4-Portal Guard)  │
                │ App Router & Server Components │
                │ Route Handlers (/api/v1/*)     │
                │ Server Actions (src/actions/*) │
                │ instrumentation.ts + after()   │
                └──────┬────────┬────────┬───────┘
                       │        │        │
         ┌─────────────┘        │        └──────────────┐
         ▼                      ▼                       ▼
  ┌──────────────┐       ┌──────────────┐       ┌─────────────────────┐
  │ MongoDB Atlas│       │ Upstash Redis│       │ FastAPI ML Backend  │
  │ Primary Store│       │ Cache, OTPs, │       │ (backend/ on Render)│
  │ & TTL Indexes│       │ Rate Limits, │       │ BAAI/bge-small-en-  │
  └──────────────┘       │ Mutex Locks  │       │ v1.5 + SQLite Store │
                         └──────────────┘       └─────────────────────┘

         Side-Channel / Realtime & Observability Integrations:
         • Pusher Channels (private-chat-*, private-support-*, private-admin-ops)
         • Cloudinary (verification docs & chat attachments)
         • Resend (OTPs, Admin 2FA codes, notifications, alert emails)
         • Grafana Cloud Loki (non-blocking log forwarding)
```

Under Track J — Path J1, the Next.js full-stack application owns web UI rendering, `src/proxy.ts` routing isolation, Route Handlers, and Server Actions. MongoDB Atlas (via Mongoose) is the authoritative persistence boundary, while `backend/` runs a separately deployable FastAPI service on Render (`render.yaml`) serving BGE semantic embeddings. Pusher replaces an app-hosted Socket.IO server, and scheduled jobs/BullMQ workers from the initial draft are not deployed.

------------------------------------------------------------------------

# 6. Application Architecture

## 6.1 Layered Structure

Each module follows the same internal conceptual layering:

``` text
Presentation / Interface
        ↓
Application Services
        ↓
Domain Logic
        ↓
Module Data Access
        ↓
MongoDB
```

Cross-cutting infrastructure is accessed through controlled
infrastructure interfaces.

### Presentation

Responsible for:

-   HTTP/request handling;
-   authentication context extraction;
-   input parsing;
-   calling application services;
-   rendering responses.

Presentation code shall not own business rules.

### Application Services

Responsible for:

-   use-case orchestration;
-   authorization checks that depend on application context;
-   transaction/atomic-operation coordination;
-   calling domain logic;
-   invoking integration adapters.

### Domain Logic

Responsible for:

-   business rules;
-   state transitions;
-   matching logic;
-   capacity rules;
-   request rules;
-   engagement rules.

Domain logic shall not depend on Next.js request/response objects.

### Data Access

Each module owns its persistence models and data-access logic.

A module shall not directly query another module's persistence model.

------------------------------------------------------------------------

# 7. Module Architecture

## 7.1 Modules

| Module | Primary Responsibility | Major Dependencies |
| --- | --- | --- |
| M1 Alumni Verification & Profile | Verification and mentor profile | Institutional verification source |
| M2 Capacity & Availability | Mentor capacity and availability | M1 |
| M3 Student Career Profile | Student career information | None |
| M4 Matching | Discovery, ranking, and explanation | M1, M2, M3 |
| M5 Requests & Acceptance | Request lifecycle | M4, M2 |
| M6 Scheduling & Sessions | Sessions and scheduling | M5, calendar adapters |
| M7 Goals & Feedback | Goals, actions, and feedback | M6 |
| M8 Engagement | Engagement assessment and nudges | M6, M7 |
| M9 Messaging | Relationship communication when enabled | M5 |
| M10 Analytics | Programme reporting | M7, M8 |

These dependencies preserve the P11 module relationships specified in
the source brief.

------------------------------------------------------------------------

## 7.2 Module Ownership Rule

Each module owns:

-   its business logic;
-   its domain service interfaces;
-   its persistence models;
-   its validation rules;
-   its module-specific tests.

Other modules interact through the exposed internal service interface.

------------------------------------------------------------------------

## 7.3 No Cross-Module Database Access

For example:

``` text
M5 Requests
     │
     ├── calls M2 capacity service
     │
     └── does NOT directly query M2 models
```

This follows the CES requirement that modules communicate through
documented internal service interfaces and not through cross-module
direct database access.

------------------------------------------------------------------------

## 7.4 Institution / Tenant Context

The system shall be multi-tenant-ready from the architectural
foundation. Every domain record shall belong to an institution context,
and application services shall preserve that context across
authentication, authorization, module calls, and data-access operations.

The HLD does not define the field type, index structure, or schema shape
for institution context; those decisions belong in the ERD and database
design.

------------------------------------------------------------------------

# 8. Request and Data Flow

## 8.1 Synchronous Request Flow

Typical interactive operation:

``` text
Client
  ↓
Next.js interface
  ↓
Authentication context
  ↓
Authorization
  ↓
Module application service
  ↓
Domain validation/rules
  ↓
Module data access
  ↓
MongoDB
  ↓
Domain result
  ↓
Privacy-aware output
  ↓
Client
```

The client never becomes the owner of a business rule.

------------------------------------------------------------------------

## 8.2 Asynchronous Flow

For background work:

``` text
User/System Event
       ↓
Application Service
       ↓
Create Job
       ↓
Redis / BullMQ
       ↓
Worker
       ↓
Module Service
       ↓
MongoDB / External Service
       ↓
Result / Notification
```

------------------------------------------------------------------------

# 9. Asynchronous & Lifecycle Processing Pattern

The live Next.js + FastAPI deployment does **not** run BullMQ queues or standalone worker processes (`section 23` ADR-04 / ADR-08 note the baseline queue model vs current lightweight runtime):

- **MongoDB TTL Auto-Expiry Indexes:** Automatic background cleanup is delegated to MongoDB TTL indexes for `AuthRefreshToken.expiresAt`, `AuthRateLimit.resetAt`, `AuthEmailOtp.expiresAt`, `JobPost.expiresAt` (`expires: 0`), `ApiLatencyMetric.createdAt` (`7d`), `SystemLog.createdAt` (`30d`), and `EmailDispatchLog.createdAt` (`90d`).
- **Non-Blocking Log Forwarding:** [`writeSystemLog()`](../src/lib/models/SystemLog.ts) forwards logs to Grafana Cloud Loki using Next.js `after()` on serverless deployments or a bounded 2-second memory batch timer on long-lived Node hosts.
- **Lazy Termination Purge:** [`evaluateUserTerminationOnLogin()`](../src/lib/utils/account-termination.ts), `verifySessionUser()`, and [`getGovernanceDirectoryData()`](../src/actions/governance.ts) lazily purge users whose 7-day `terminationScheduledFor` deadline has elapsed on access or login.
- **Reserved / Unimplemented Baseline Work:** `OutboxEvent` (`outbox_events`) is defined in `src/lib/models/Analytics.ts`, and automated 14-day `MentorshipRequest` expiry sweeps + unattended cron nudges are deferred without an active worker/cron runner (officers trigger inactivity nudges on demand from `/officer`).

------------------------------------------------------------------------

# 10. Matching and Recommendation Architecture

## 10.1 Hybrid Semantic + Rule-Based Responsibility

Mentor matching operates through a 4-stage TypeScript orchestrator (`src/lib/recommendation/`) backed by an external Python FastAPI BGE embedding service (`backend/`):

``` text
Student Career Profile + Goal Request
        +
Verified Mentor Profiles (Privacy-Masked) + Capacity/Availability Filters
        ↓
  Python FastAPI ML Backend (POST /api/mentors/search, BAAI/bge-small-en-v1.5)
        ↓  (Fallback to local keyword/TF scoring on circuit-open / 2500ms timeout)
  TypeScript 9-Factor Hybrid Scorer (src/lib/recommendation/scorer.ts)
        ↓
  Ranked Candidate Set + Rationale Explanations + RecommendationSnapshot
```

------------------------------------------------------------------------

## 10.2 Matching Flow & 9-Factor Weights

1. **Candidate Filtering:** Filter to same-institution, `isVerified` alumni with active capacity (`activeMentees + pendingReservations < maxMentees`) and `acceptingRequests: true`.
2. **Stage 1 Retrieval (Top Candidate Pool):** Query FastAPI `/api/mentors/search` (`retrievalCandidatePoolSize: 75`, `2500ms` timeout, `X-Alma-Internal-Secret`) or fall back cleanly on degraded ML state.
3. **Stage 2 Hybrid Scoring (`DEFAULT_ENGINE_CONFIG`):** Evaluates 9 weighted dimensions — `semantic` (`0.45`), `skillCoverage` (`0.20`), `careerRelevance` (`0.10`), `interestAlignment` (`0.05`), `mentoringCapability` (`0.05`), `seniority` (`0.05`), `availability` (`0.05`), `reliability` (`0.025`), `rating` (`0.025`).
4. **Persistence & Explainability:** Generates human-readable `reasons[]` from the scored dimensions and saves a `RecommendationSnapshot` (`recommendation_snapshots`) for auditability. See [`RECOMMENDATION_ENGINE.md`](./RECOMMENDATION_ENGINE.md).

------------------------------------------------------------------------

# 11. Capacity and Concurrency Architecture

This is one of the most critical architecture sections in P11.

## 11.1 Invariant

``` text
Active mentees ≤ Mentor capacity
```

This condition must hold even during concurrent acceptance.

------------------------------------------------------------------------

## 11.2 Acceptance Flow

``` text
Mentor Request
      ↓
Check request state
      ↓
Check mentor eligibility
      ↓
Check current capacity
      ↓
ATOMIC CAPACITY-SAFE UPDATE
      ↓
If successful
      → create/activate mentorship
      ↓
If failed
      → reject acceptance
```

------------------------------------------------------------------------

## 11.3 Track J Strategy

The P11 specification requires Track J capacity enforcement under
concurrent acceptance through a **conditional update that fails when the
capacity has already been reached**.

Therefore the acceptance operation shall use an atomic database
operation whose condition includes the mentor's current capacity.

The architecture must not use:

``` text
read count
   ↓
check count
   ↓
write relationship
```

as two independent operations without an atomic condition.

That pattern is vulnerable to a race condition.

------------------------------------------------------------------------

## 11.4 Failure Semantics

If the atomic capacity operation fails:

``` text
No new active mentorship
Request remains non-accepted
User receives a capacity-related outcome
```

No later operation may assume acceptance succeeded.

## 11.5 Transaction and Idempotency Boundary

The atomic capacity-safe operation is the correctness boundary for
concurrent acceptance. Where multiple durable state changes must remain
consistent, a MongoDB transaction shall be used in the production
replica-set deployment.

Capacity is also released when an active mentorship ends. The capacity
decrement and the corresponding relationship transition to ended shall
share the same consistency boundary as the acceptance increment and
relationship creation. No independent code path may change the capacity
counter without the corresponding mentorship transition.

The acceptance design shall remain idempotent: repeating the same
acceptance operation shall return the existing outcome or fail safely; it
shall not create a second mentorship or consume capacity twice.

------------------------------------------------------------------------

## 11.6 Session Overlap Guard & Privacy Link Gating Architecture

### 1. Discrete 5-Minute Slot Slicing (Race-Condition-Free)
Scheduling collisions can occur when two requests attempt to book overlapping intervals simultaneously. Rather than relying on distributed transactions or heavy range-lock patterns, Alma breaks down scheduled sessions into discrete 5-minute bucket intervals stored in `MentorSessionSlot`:
- **Interval:** Every 5-minute timestamp between `startTime` (inclusive) and `endTime` (exclusive).
- **Unique Compound Constraint:** `{ mentorId: 1, slot: 1 }` with `unique: true`.
- **Concurrency Protection:** An atomic `insertMany` of all required 5-minute slot buckets is executed before the session is confirmed. If a concurrent request attempts to reserve any overlapping slot, MongoDB throws an `E11000 duplicate key error`. The session creation operation fails immediately with zero race window.
- **Lifecycle Clean-Up:** When a session is cancelled, all associated slots are atomically purged to release the mentor's calendar.

### 2. 15-Minute Privacy Meeting Link Gating
To prevent early unsolicited contact or out-of-band communication:
- Validated session scheduling (`POST /api/sessions`, `src/lib/session-service.ts`) strictly enforces `ALLOWED_MEETING_HOSTS` (`meet.google.com`, `zoom.us`, `meet.jit.si`, `8x8.vc`) via `validateMeetingLink()`. *(Note: Legacy mentor modal `ScheduleSessionModal` and `src/actions/mentorship.ts` still auto-generate a `https://meet.alma.edu/session/...` placeholder when booking via the `Session` action path.)*
- Mentors can view and edit the meeting link at all times.
- For students, `serializeSession()` redacts `meetingLink: null` and injects a notice (`linkNotice`) until 15 minutes before `startTime`.
- Direct personal phone numbers and emails are never returned in session payloads.

------------------------------------------------------------------------

# 12. Authentication and Authorization Architecture

## 12.1 Authentication Flow

``` text
Email/password (+ Email OTP via Resend)
 ↓
Account status checks (not deleted, not suspended, 7-day termination check)
 ↓
Role resolved (student | mentor | officer | administrator)
 ↓
[If administrator] → Mandatory Admin 2FA (otplib TOTP or Resend Email OTP, 5-min challenge cookie)
[If officer w/ mustChangePassword] → Forced password rotation gate
 ↓
7-day JWT access_token + 30-day rotating refresh_token cookie
```

All four portals enforce strict isolation in [`src/proxy.ts`](../src/proxy.ts) (`redirectToLoginWithCleanCookies` on invalid tokens or cross-role navigation) plus live MongoDB verification in App Router layouts (`verifySessionUser()`).

------------------------------------------------------------------------

## 12.2 Authorization Model

Authorization uses:

``` text
Role
  +
Resource relationship
  +
Applicable attributes
  ↓
Allow / Deny
```

Examples:

``` text
Student
  → own career profile ✓
  → another student's career profile ✗

Mentor
  → own requests ✓
  → another mentor's requests ✗

Placement Officer
  → permitted placement/mentoring analytics ✓
  → mentor private management data ✗
```

------------------------------------------------------------------------

## 12.3 Server-Side Enforcement

Authorization decisions are made in the server/application layer.

UI visibility is only a presentation concern and never constitutes
authorization.

This follows the CES requirement for server-side RBAC with attribute
checks.

------------------------------------------------------------------------

# 13. Privacy and Data-Protection Architecture

## 13.1 Privacy Boundary

Private mentor contact information is treated as restricted data.

``` text
                     Mentor Data
                         │
            ┌────────────┴────────────┐
            │                         │
            ▼                         ▼
     Student-visible             Restricted
       profile data            contact information
            │                         │
            ▼                         ▼
      Student output            Never included
                                  in student
                                    output
```

------------------------------------------------------------------------

## 13.2 Output Protection

All student-facing mentor data shall pass through a centralized
privacy-aware output boundary.

The design goal is:

``` text
Domain data
     ↓
Authorization
     ↓
Privacy filtering
     ↓
Student-visible representation
```

The architecture shall not rely on individual UI components remembering
which fields are private.

The P11 brief specifically identifies contact-detail masking as a Track
J serialization-layer concern.

------------------------------------------------------------------------

## 13.3 Privacy Testing Boundary

The student-facing system boundary shall be testable as a single privacy
surface so exhaustive endpoint testing can prove that prohibited fields
are absent.

------------------------------------------------------------------------

# 14. Integration Architecture

## 14.1 Adapter Pattern

External services are isolated behind TypeScript library adapters in `src/lib/`:

``` text
                         Application Core (src/lib/ & src/actions/)
                                       │
       ┌───────────────┬───────────────┼───────────────┬───────────────┐
       ▼               ▼               ▼               ▼               ▼
   Cloudinary        Resend         Pusher         FastAPI ML    Grafana Loki
 (cloudinary.ts)   (email.ts)  (pusher-server.ts) (embedding.ts) (loki-logger.ts)
```

- **Document & Attachment Storage (`src/lib/cloudinary.ts`):** Handles alumni verification proofs (`institutional_id_proof`, `additional_document`, `live_face_capture`) and 1-on-1 chat attachments (`10MB` limit), with `purgeCloudinaryAsset()` and bounded data-URI fallback when Cloudinary is offline.
- **Email & 2FA Delivery (`src/lib/email.ts`):** Sends Resend HTML emails for registration OTPs, Admin 2FA codes (`admin-2fa`), officer invitations, 7-day termination notices, referral notifications, and `SystemAlert` warnings, logging delivery status to `EmailDispatchLog` (`90d` TTL).
- **ML Embedding Adapter (`src/lib/recommendation/embedding.ts`, `sync.ts`):** Communicates with the Render-hosted Python FastAPI BGE service (`X-Alma-Internal-Secret`, `2500ms` search / `5000ms` sync timeout, `20s` circuit breaker).
- **Deferred Baseline Integrations:** Google/Microsoft Calendar OAuth sync, University OIDC SSO, external ERP/placement feeds, SMS notifications, and LinkedIn profile prefill remain deferred outside the active runtime.

------------------------------------------------------------------------

# 15. Notification and Messaging Architecture

## 15.1 Notification Pattern

Transactional emails and real-time notifications are triggered directly inside Server Actions and Route Handlers (`src/actions/`, `src/lib/email.ts`, `src/lib/admin-alerts.ts`, `src/lib/pusher-server.ts`). `OutboxEvent` (`outbox_events`) is preserved in MongoDB as a schema contract, while the active deployment does not run an outbox relay worker or BullMQ notification queue.

------------------------------------------------------------------------

## 15.2 Messaging, Broadcasts & Support Architecture

For M9 in-platform messaging and Admin-Officer support:

``` text
Student / Mentor / Officer / Admin (Browser)
       │
       ├── Server Actions (src/actions/chat.ts | src/actions/admin-support.ts)
       │         │
       │         ├── Authorize: Active bilateral Mentorship OR SupportTicket participant
       │         ├── Upload: Chat attachment to Cloudinary (server-signed, max 10MB)
       │         ├── Persist: Write Message / SupportMessage to MongoDB
       │         │
       │         ▼
       │   Pusher Server SDK (new-message / support events)
       │         │
       │         ▼
       └── Pusher Channels Gateway (authenticated via POST /api/pusher/auth)
                 │
                 ▼
       Subscribed Peers:
         • private-chat-{mentorshipId}
         • private-support-{ticketId}
         • private-admin-ops
         • mentor-broadcast-{mentorId} (cohort broadcasts & polls)
```

Binary file downloads proxy through `GET /api/v1/chat/download` with authenticated access checks. Direct personal emails and phone numbers are never exposed inside student-facing chat payloads.

------------------------------------------------------------------------

## 15.3 Cloudinary Rich Attachment Pipeline

When file attachments (PDFs, resumes, images, spreadsheets, text, archives) are shared in mentorship chat:
1. Client invokes `uploadChatAttachmentAction(mentorshipId, formData)` (`src/actions/chat.ts`).
2. Server verifies active `Mentorship` participation, validates extension/MIME and the 10MB limit, and streams the buffer to Cloudinary (`cloudinary.ts`).
3. Metadata (`fileUrl`, `fileName`, `fileType`, `fileSize`) is saved on `Message` and broadcast via Pusher event `new-message`. Downloads use authenticated `/api/v1/chat/download`.

------------------------------------------------------------------------

# 16. Caching, Rate Limiting, and State

## 16.1 Upstash Redis Responsibilities

Upstash Redis (`src/lib/redis.ts`, `1200ms` default `REDIS_NETWORK_TIMEOUT_MS`, `2`-failure / `300s` circuit breaker) manages:

-   ephemeral OTP storage (`otp:{purpose}:{email}`, default `600s` TTL);
-   request rate limiting (`ratelimit:{key}`) backed by `AuthRateLimit` & in-memory fallback;
-   read-through directory/analytics/dashboard caching (`mentors:base_directory:v2:${scope}`, `student:analytics:...`, `officer:dashboard:...`);
-   per-mentor distributed mutex locks (`acquireMentorLock` / `releaseMentorLock`).

------------------------------------------------------------------------

## 16.2 What Redis Does Not Own

Redis is never the authoritative store for core mentoring records; MongoDB remains durable source of truth. If Upstash Redis is unavailable or trips its circuit breaker, `src/lib/redis.ts` falls back gracefully to in-memory maps (`memoryStore`, `memoryRateLimits`, `memoryLocks`) and MongoDB `AuthRateLimit`/`AuthEmailOtp` rather than hanging serverless requests.

------------------------------------------------------------------------

# 17. Observability and Operational Architecture

## 17.1 Structured Logging & Grafana Cloud Loki

-   **Primary Durable Store:** [`writeSystemLog()`](../src/lib/models/SystemLog.ts) writes structured events to MongoDB `system_logs` (`30d` TTL), visible in `/admin/logs` with JSON/CSV export.
-   **Stdout & Loki Forwarding:** [`src/lib/loki-logger.ts`](../src/lib/loki-logger.ts) redacts credentials (`sanitizeStructuredLogPayload`), emits synchronous JSON to stdout/stderr, and forwards batches asynchronously to Grafana Cloud Loki (via Next.js `after()` on Vercel or a 2-second memory batch timer on Node).

## 17.2 Exception Capture & Auth Event Auditing

-   **Route Exceptions:** [`src/instrumentation.ts`](../src/instrumentation.ts) (`onRequestError`) and [`src/lib/api-error-logging.ts`](../src/lib/api-error-logging.ts) record unhandled Route Handler `500` errors (`API_UNEXPECTED_EXCEPTION`) to `system_logs`.
-   **Auth Telemetry:** [`src/lib/auth-event-logger.ts`](../src/lib/auth-event-logger.ts) logs login, logout, OTP, 2FA, and token-rejection events (`category: "auth"`).

## 17.3 Health Probes & Latency Benchmarks

-   **Admin Health API (`GET /api/admin/health` & `/admin/health`):** Restricted to `isAdminRole`; runs parallel probes for MongoDB Atlas, Upstash Redis, FastAPI BGE ML service, Resend, Cloudinary, Pusher, and Grafana Loki (`/ready`).
-   **ML Health API (`GET /api/health` on `backend/`):** Reports FastAPI process and `BAAI/bge-small-en-v1.5` model readiness (`render.yaml`).
-   **Latency & Load Tests:** [`src/lib/latency.ts`](../src/lib/latency.ts) (`withRouteLatency`) records passive route timings to `api_latency_metrics` (`7d` TTL), paired with `scripts/loadtest.mjs` (`load_test_runs`) surfaced in `/admin/security`.

------------------------------------------------------------------------

# 18. Security Architecture

## 18.1 Security Layers

``` text
Internet
   ↓
TLS
   ↓
Authentication
   ↓
Authorization
   ↓
Input Validation
   ↓
Business Rules
   ↓
Privacy Filtering
   ↓
Persistence
```

No single layer is relied upon to provide all security.

------------------------------------------------------------------------

## 18.2 Input Validation

All externally supplied inputs shall be validated server-side before
entering domain operations.

Track J uses Zod for endpoint validation under the CES.

------------------------------------------------------------------------

## 18.3 Rate Limiting

Rate limiting applies:

-   per IP;
-   per authenticated user where applicable.

This covers both security-sensitive activity and programme controls such
as mentorship-request throttling.

These are conceptually separate limits and shall not be treated as the
same rule.

------------------------------------------------------------------------

## 18.4 Sensitive Information

The architecture shall prevent personal data from appearing in:

-   logs;
-   errors;
-   analytics events;

unless explicitly required and approved.

------------------------------------------------------------------------

## 18.5 Secrets

Secrets shall come from environment/runtime configuration.

Secrets shall not be stored in source control.

The CES also requires secret scanning in CI.

------------------------------------------------------------------------

# 19. Reliability and Failure Handling

## 19.1 External Dependency Failure

External integrations may fail independently.

The architecture therefore follows:

``` text
External Service Failure
        ↓
Integration Adapter reports failure
        ↓
Application decides business outcome
        ↓
No false success
```

------------------------------------------------------------------------

## 19.2 Job Failure

Background jobs shall support safe retry.

Retryable work shall be designed to be idempotent so repeating the job
does not create duplicate business outcomes.

------------------------------------------------------------------------

## 19.3 Worker Restart

Scheduled and queued work shall survive application/worker restarts
because job state is managed through Redis/BullMQ rather than process
memory.

------------------------------------------------------------------------

## 19.4 Calendar Failure

If calendar synchronization fails:

``` text
No false "synchronized" state
        ↓
Failure recorded
        ↓
User receives clear outcome
        ↓
Safe retry remains possible where supported
```

------------------------------------------------------------------------

## 19.5 Database Failure

If the database is unavailable:

-   requests requiring persistence shall fail safely;
-   no successful business state shall be returned without durable
    persistence;
-   readiness should prevent traffic from being routed to an instance
    that cannot operate correctly.

------------------------------------------------------------------------

# 20. Scalability and Performance Architecture

## 20.1 Scale Target

The architecture must support the CES baseline of:

``` text
2,000 sustained concurrent users
5,000 peak concurrent users
```

------------------------------------------------------------------------

## 20.2 Horizontal Scaling

The interactive application layer shall be designed to support multiple
instances.

Shared state that must survive between instances belongs in:

-   MongoDB;
-   Redis;
-   supported external services.

In-process memory shall not be treated as authoritative shared state.

------------------------------------------------------------------------

## 20.3 Worker Scaling

Background workers shall scale independently from request-serving
instances.

This prevents:

``` text
large report
      ↓
worker busy
      ↓
student requests blocked
```

Instead:

``` text
Student request → Web instance
Large report    → Worker
```

------------------------------------------------------------------------

## 20.4 Latency Strategy

The architecture targets:

-   read API p95 \< 400 ms;
-   write API p95 \< 800 ms.

Long-running operations such as heavy reports shall move to background
processing.

------------------------------------------------------------------------

## 20.5 Search Strategy

Mentor discovery shall begin with the capabilities provided by MongoDB.

If the project's actual search requirements exceed the database's
practical capability, the architecture permits a dedicated search
capability such as MongoDB Atlas Search, consistent with CES guidance.

A second search system is not required unless justified by the actual
discovery workload.

------------------------------------------------------------------------

# 21. Deployment Architecture

## 21.1 Production Logical Topology

``` text
                  Users (Student / Mentor / Officer / Admin)
                                    │
                                    ▼
                     Vercel Edge + Next.js 16.3.4 App
                   (src/proxy.ts + App Router + API Routes)
                                    │
          ┌─────────────────────────┼─────────────────────────┐
          ▼                         ▼                         ▼
    MongoDB Atlas             Upstash Redis         Render Python ML Service
  (Authoritative DB)       (REST Cache/Locks)        (backend/ FastAPI + BGE +
                                                     SQLite alma_profiles.db)
          │
          └── Side-Channel SaaS: Pusher Channels · Cloudinary · Resend · Grafana Cloud Loki
```

------------------------------------------------------------------------

## 21.2 Hosting & Local Runtime

-   **Frontend & Primary Backend:** Next.js 16.3.4 Full-Stack deployed on **Vercel** (`vercel.json` with `scripts/vercel-ignore-build.sh` skipping Next builds on `backend/`-only commits).
-   **ML Recommendation Service:** Separately deployed Python FastAPI service (`backend/`) on **Render** (`render.yaml`, Python `3.11.11`, pre-downloading `BAAI/bge-small-en-v1.5` at build time, health probe `GET /api/health`).
-   **Local Development:** `pnpm dev` launches Next.js (`dev:next`) and FastAPI Uvicorn (`dev:ml`) concurrently without requiring Docker Compose. Managed **MongoDB Atlas** / local MongoDB, **Upstash Redis**, **Pusher**, **Cloudinary**, **Resend**, and **Grafana Loki** provide SaaS dependencies.
-   **CI Note:** Standalone GitHub Actions CI (`ci.yml`) is not currently active in this repository; verification runs locally via `pnpm test` (`tsx --test tests/*.test.ts`), `backend` `pytest`, and `pnpm lint` / `pnpm build`.

## 21.3 Availability, Backup, and Recovery

MongoDB Atlas backups protect authoritative business state; Upstash Redis caches and SQLite BGE embeddings in `backend/data/alma_profiles.db` are disposable/re-syncable via `/api/mentors/reembed`. Wait-bounded external timeouts (`1200ms` Redis, `2500ms` ML search, `1200ms` logout revocation) and circuit breakers prevent external slowdowns from cascading into portal outages.

------------------------------------------------------------------------

# 22. Configuration and Secrets

## 22.1 Environment Configuration

Deployment configuration and secrets shall be externalized through
environment variables or a managed secret store. Administrator-managed
programme policies are not environment variables: matching weights,
request policy, and engagement settings are persisted as versioned,
institution-scoped `ProgrammeConfiguration` records in MongoDB.

The configuration service loads the effective institution policy and may
cache it in Redis with explicit invalidation. Environment values provide
deployment defaults only when no institution-specific policy exists.

Examples of configuration categories include:

-   database connection;
-   Redis connection;
-   authentication configuration;
-   SSO settings;
-   calendar integration settings;
-   notification provider settings;
-   deployment defaults for matching, request, and engagement policy;
-   provider credentials and other secrets.

Exact variable names belong in the environment-variable reference
documentation.

------------------------------------------------------------------------

## 22.2 Secret Handling

Secrets shall:

-   never be committed to source control;
-   never be embedded in client bundles;
-   be supplied through the deployment environment or secret manager;
-   be scanned for accidental repository exposure.

------------------------------------------------------------------------

## ADR-04 --- Upstash Redis Over REST + Circuit-Breaker Fallback

**Decision:** Upstash Serverless Redis (`@upstash/redis`) over HTTP/REST for ephemeral OTPs, rate limiting, read caches, and per-mentor mutex locks, with bounded `1200ms` timeouts and in-memory/Mongo fallbacks (`src/lib/redis.ts`). *(BullMQ job queues from the initial baseline are not deployed.)*

------------------------------------------------------------------------

## ADR-05 --- Pusher Channels for Realtime Messaging & Support

**Decision:** Managed Pusher Channels (`pusher` / `pusher-js`) authenticated via `POST /api/pusher/auth`, replacing an app-hosted Socket.IO server (`private-chat-{mentorshipId}`, `private-support-{ticketId}`, `private-admin-ops`, `mentor-broadcast-{mentorId}`).

**Consequence:** Serverless Next.js routes on Vercel remain stateless while supporting real-time 1-on-1 chat, polls, and admin-officer support threads.

------------------------------------------------------------------------

## ADR-06 --- Centralized Privacy Filtering

**Decision:** Mentor contact privacy is enforced through centralized server-side projection/serialization boundaries (`src/lib/dal.ts`, `/api/v1/mentors/discovery`, `/profile/[id]`, `serializeSession()`, and ML profile sync formatters).

**Reason:** P11 requires alumni email/phone to never leak to students.

------------------------------------------------------------------------

## ADR-07 --- Atomic Capacity Enforcement

**Decision:** Mentor acceptance acquires an Upstash Redis distributed lock (`acquireMentorLock`) paired with MongoDB transactional/conditional `activeMentees < maxMentees` guards before creating an active `Mentorship`.

**Consequence:** Concurrent acceptance requests cannot push a mentor above `maxMentees` (Invariant 1).

------------------------------------------------------------------------

## ADR-08 --- Reserved Outbox Schema & Lightweight Lifecycle Cleanup

**Decision:** Retain `OutboxEvent` in MongoDB while relying on MongoDB TTL indexes, Next.js `after()` Loki log forwarding, and lazy login/directory 7-day termination purges instead of running a BullMQ worker process.

------------------------------------------------------------------------

## ADR-09 --- Split Serverless Next.js + Render Python FastAPI ML Service

**Decision:** Deploy the Next.js 16.3.4 full-stack app to Vercel (`vercel.json`) and the BGE semantic recommendation engine (`backend/`) to Render (`render.yaml`) behind `X-Alma-Internal-Secret` with a local fallback scorer.

------------------------------------------------------------------------

## ADR-10 --- Strict 4-Portal Edge & Layout Isolation + Mandatory Admin 2FA

**Decision:** Enforce four mutually isolated portals (`/student/*`, `/mentor/*`, `/officer/*`, `/admin/*`) via `src/proxy.ts` (`redirectToLoginWithCleanCookies` on mismatch) + live MongoDB layout checks (`verifySessionUser()`, `getOfficerContext()`, `getAdminContext()`), with mandatory `otplib` TOTP / Resend OTP 2FA for Administrators.

------------------------------------------------------------------------

# 24. Architecture Traceability

| Architecture Concern | SRS Requirement Area | Architectural Response |
| --- | --- | --- |
| Verified mentor | FR-M1 / INV-01 | `VerificationRequest` / `VerificationDocument` (`live_face_capture`), Officer review + audit log |
| Mentor capacity | FR-M2 / INV-02 | `MentorCapacity`, Upstash Redis mutex + conditional MongoDB update |
| Request throttling | FR-M5 / INV-03 | `MAX_PENDING_REQUESTS_PER_STUDENT` + rate limiting (`AuthRateLimit` / Redis) |
| Request expiry | FR-M5 / INV-04 | Schema field/policy defined (`requestExpiryDays`); unattended cron sweep deferred |
| Relationship validity | FR-M5 / INV-05 | `Mentorship` status & `requireAuthenticatedDbUser` checks |
| Privacy | PRV-01--PRV-05 / INV-06 | Server-side projection stripping (`dal.ts`, `serializeSession` 15-min link gate) |
| Authorization & Isolation | SEC-01--SEC-05 / INV-07 | 4-portal `src/proxy.ts` isolation + layout/action RBAC + Admin 2FA |
| Matching | FR-M4 | 4-stage hybrid scorer (`src/lib/recommendation/`) + FastAPI `BAAI/bge-small-en-v1.5` |
| Scheduling | FR-M6 | Dual `Session` + `MentorSession`/`MentorSessionSlot` 5-min unique guard; OAuth calendar deferred |
| Goals & feedback | FR-M7 | `Goal` / `CareerGoal`, 3-ledger `Action`, `+20` pts, 24h post-session `Feedback` |
| Engagement | FR-M8 | Officer inactivity detection (`14+` days) + `EngagementSnapshot` nudge cooldowns |
| Messaging & broadcasts | FR-M9 | Server Actions + Cloudinary + Pusher `private-chat-*` & `Broadcast` embedded polls |
| Governance & Appeals | FR-M11 | 7-day `pending_termination`, `/account-notice`, `Grievance`, `OfficerBroadcast` |
| Job & Referral Board | FR-M12 | Verified mentor `JobPost` (TTL) & `JobReferralRequest` unique index pipeline |
| Admin Ops & Telemetry | FR-M13 / NFR-OBS | `/admin/*`, `SystemLog` (30d), Grafana Loki, `/api/admin/health`, `api_latency_metrics` |
| Scale | NFR-PERF | Vercel Next.js App Router + Upstash Redis caching + `scripts/loadtest.mjs` |

------------------------------------------------------------------------

# Architecture Summary

The resulting production architecture pairs **Next.js 16.3.4 (App Router, `src/proxy.ts`, Route Handlers, Server Actions)** on Vercel with a **FastAPI BGE Semantic ML Service (`backend/`)** on Render:

``` text
          Students · Alumni Mentors · Officers · System Administrators
                                       │
                                       ▼
                     Next.js 16.3.4 Full-Stack App (Vercel)
            src/proxy.ts (4-Portal Isolation + Clean Cookie Redirects)
        App Router Pages · Server Actions (src/actions/*) · /api/v1/* Routes
                                       │
          ┌────────────────────────────┼────────────────────────────┐
          ▼                            ▼                            ▼
    MongoDB Atlas                Upstash Redis           FastAPI ML Service (Render)
 (18 Schema Files / 45       (Cache, Rate Limits,        (BAAI/bge-small-en-v1.5 +
  Model Registrations)       OTPs & Mentor Mutex)         SQLite alma_profiles.db)

          Side-Channel Services: Pusher · Cloudinary · Resend · Grafana Cloud Loki
```

The system preserves its two non-negotiable invariants—**atomic mentor capacity protection under concurrency** and **strict server-boundary masking of alumni personal contact info**—while adding 4-portal isolation, mandatory Admin 2FA, institutional governance/grievances, an alumni job/referral board, and passive latency & Loki observability.
