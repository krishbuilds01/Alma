# Alma Documentation & Data Models Reference

Welcome to the **`docs/`** directory for **Alma** (*Verified Alumni Mentorship & Career Network* — EduRev P11). This README indexes all project documentation and provides a complete reference for every MongoDB/Mongoose data model in [`src/lib/models/`](../src/lib/models/index.ts).

---

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [`PRD.md`](./PRD.md) | Product Requirements Document, goals, stakeholders, and user journeys |
| [`SRS.md`](./SRS.md) | Software Requirements Specification, functional rules (M1–M10 + platform governance/jobs/admin specs), and state machines |
| [`System_Architecture.md`](./System_Architecture.md) | High-level system architecture, security boundaries, and invariants |
| [`SECURITY_RBAC.md`](./SECURITY_RBAC.md) | Role-based access control, strict 4-portal isolation (`src/proxy.ts`), CSRF, rate limiting, and Admin 2FA architecture |
| [`Database_Design.md`](./Database_Design.md) | Canonical MongoDB collections, schema specifications, and index design |
| [`API_Specification.yaml`](./API_Specification.yaml) | OpenAPI 3.1 REST endpoint and payload specification |
| [`Messaging_and_Pusher_Guide.md`](./Messaging_and_Pusher_Guide.md) | End-to-end guide for Pusher WebSockets, 1-on-1 chat, Cloudinary attachments, support threads, and cohort broadcasts/polls |
| [`RECOMMENDATION_ENGINE.md`](./RECOMMENDATION_ENGINE.md) | 9-factor hybrid + BGE semantic mentor matching and scoring documentation |
| [`performance.md`](./performance.md) | Caching, indexing, latency telemetry (`api_latency_metrics`), and optimization notes |
| [`Observability.md`](./Observability.md) | Structured logging (`system_logs`), Grafana Cloud Loki forwarding, health checks (`/api/admin/health`), and error capture |
| [`Caching_Redis_LocalStorage_and_Cookies_Guide.md`](./Caching_Redis_LocalStorage_and_Cookies_Guide.md) | Detailed code-level guide for Upstash Redis, Next.js/in-memory caches, HTTP cookies, and `localStorage` |
| [`Student_Directory_Guide.md`](./Student_Directory_Guide.md) | Complete breakdown of all 23 files inside `src/app/(app)/student/` |
| [`alumni_relation_officer_plan.md`](./alumni_relation_officer_plan.md) | Alumni Relations Officer & Placement Officer governance, verification, and monitoring workflows |
| [`PROJECT_SUMMARY_FOR_PPT.md`](./PROJECT_SUMMARY_FOR_PPT.md) | Presentation-ready architecture, security, and feature summary |
| [`P11_Project_Source.md`](./P11_Project_Source.md) | Original EduRev Project 11 baseline context (with implementation alignment note) |
| [`../README.md`](../README.md) & [`../AGENTS.md`](../AGENTS.md) | Root project setup, environment variables, and engineering invariants |

---

## Data Models Overview

All Mongoose models live in [`src/lib/models/`](../src/lib/models/) (exported via [`src/lib/models/index.ts`](../src/lib/models/index.ts) and re-exported from [`src/lib/models.ts`](../src/lib/models.ts)). Across the **18 schema files** (`+ index.ts`), there are **45 `mongoose.model` registrations** mapping to **44 collections/models** (with `MentorProfile` and `AlumniProfile` sharing the `"alumniprofiles"` collection, plus convenience code aliases `AuditLog`, `Alumnus`, `ActionItem`, `Task`, and `MentorTask`) organized by module (`M1`–`M10`, Core Auth & Tenancy, Governance, Job Board, and Admin Ops/Observability).

```mermaid
erDiagram
    Institution ||--o{ User : "scopes (institutionId)"
    User ||--o| StudentProfile : "1:1 student profile"
    User ||--o| MentorProfile : "1:1 alumni mentor profile"
    User ||--o| MentorCapacity : "1:1 capacity limit"
    User ||--o{ AuthRefreshToken : "token families"
    User ||--o{ VerificationRequest : "submits credentials"
    VerificationRequest ||--o{ VerificationDocument : "attaches proof files"

    User ||--o{ MentorshipGoalRequest : "defines search intent"
    MentorshipGoalRequest ||--o{ RecommendationSnapshot : "ranks mentors"

    User ||--o{ MentorshipRequest : "requests intro"
    User ||--o{ Mentorship : "active pairing"
    Mentorship ||--o{ Message : "1-on-1 chat"
    Mentorship ||--o{ Feedback : "session and mentorship ratings"
    Mentorship ||--o{ EngagementSnapshot : "health checks"

    User ||--o{ Broadcast : "cohort announcements and polls"
    User ||--o{ Session : "general / legacy sessions"
    User ||--o{ MentorSession : "validated bookings"
    MentorSession ||--o{ MentorSessionSlot : "5-min overlap guard"
    Session ||--o| SharedNote : "attached guidance note"

    User ||--o{ Goal : "student goals"
    Goal ||--o{ Action : "milestones / tasks"

    User ||--o{ Grievance : "submits / appeals governance ticket"
    User ||--o{ OfficerBroadcast : "institutional announcement"
    User ||--o{ JobPost : "posts referral / opportunity"
    JobPost ||--o{ JobReferralRequest : "receives student applications"
    User ||--o{ SupportTicket : "officer -> admin support"
    SupportTicket ||--o{ SupportMessage : "thread replies"
```

---

## 1. Core Identity, Profiles & Multi-Tenancy

| Model | Source | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- | :--- |
| **`Institution`** | [`Institution.ts`](../src/lib/models/Institution.ts#L7-L75) | `institutions` | **Tenant scope & institutional configuration.** Stores `name`, unique uppercase `code`, `domain`, `status` (`active` / `inactive`), `officeLocation`, `officeHours`, and `settings` (`allowStudentScheduling`, `requireAdminVerification`, `maxPendingRequestsPerStudent`, `defaultMaxMentees`). Used by officer governance actions. |
| **`User`** | [`User.ts`](../src/lib/models/User.ts#L591-L809) | `users` *(see note on Better Auth `"user"`)* | **Core account & RBAC identity.** Stores `email` (unique), `password`, `name`, `designation`, `avatarUrl`, `bannerUrl`, `role` (`student`, `alumni`, `administrator`, `alumni_relations_officer`, `placement_officer`, `alumni_mentor`), `institutionId`, `twoFactorEnabled`, `twoFactorSecret`, `verificationStatus` (`pending` / `verified` / `rejected`), `isVerified`, `isDeleted`, officer/admin lifecycle controls (`mustChangePassword`, `isSuspended`, `suspendedAt`, `suspendedReason`, `lastLoginAt`, `createdByAdminId`), 7-day governance termination fields (`terminationStatus`, `terminationReason`, `terminationRequestedAt`, `terminationScheduledFor`, `terminationRequestedBy`, `terminationAppealSubmitted`, `terminationAppealText`, `terminationAppealAt`), plus optional embedded `studentProfile` and `mentorProfile` subdocuments. |
| **`StudentProfile`** | [`User.ts`](../src/lib/models/User.ts#L173-L260) | `studentprofiles` | **Standalone student career & portfolio profile.** Linked 1:1 via unique `userId`. Stores `avatarUrl`/`avatarPublicId`, `bannerUrl`/`bannerPublicId`, `bio`, `cgpa` (`0–10`), `skills[]`, `achievements[]`, `extracurriculars[]`, `totalPoints` (gamification total), `projects[]`, `experience[]`, `major`, `department`, `graduationYear`, `targetIndustries[]`, `skillsToDevelop[]`, `targetJobRole`, `careerGoals`, `knowledgeGaps[]`, `problemDescription`, `preferredLanguage`, `meetingPreference` (`remote` / `in_person` / `hybrid`), `availabilitySchedule[]`, `codingProfiles[]`, `socialLinks[]`, `otherLinks[]`. |
| **`MentorProfile`** *(aliases: `AlumniProfile`, `Alumnus`)* | [`User.ts`](../src/lib/models/User.ts#L496-L826) | `alumniprofiles` | **Standalone verified alumni mentor profile.** Linked 1:1 via unique `userId` (`MentorProfile` and `AlumniProfile` both explicitly bind `"alumniprofiles"`). Stores `avatarUrl`/`avatarPublicId`, `bannerUrl`/`bannerPublicId`, `bio`, `headline`, `availability` (`open` / `waitlist` / `stopped`), `skills[]` (`{ name, endorsements }`), `mentorshipAreas[]`, `experience[]`, `currentCompany`, `featuredWork[]`, `reviews[]` (`menteeId`, `rating`, `quote`, `date`, `outcome`), `totalMentees`, `sessionsCompleted`, `company`, `jobTitle`, `industry`, `expertiseTags[]`, `department`, `graduationYear`, `yearsOfExperience`, `skillsCanTeach[]`, `topicsCanMentor[]`, `mentoringExperience`, `preferredMentoringStyle`, `languages[]`, `meetingPreference`, `timezone`, `availabilitySchedule[]`, `reliabilityStats`, `capabilityEmbedding[]` (BGE semantic matching vector), `embeddingModel`, `embeddingDimension`, `embeddingUpdatedAt`, `profileTextHash`, `averageRating` (`1–5`), `reviewCount`, `isVerified`, `verifiedAt`. |

> **Profile & Auth Storage Notes:**
> - `StudentProfile` and `MentorProfile` exist both as embedded subdocuments on `User` and as standalone collections (`studentprofiles`, `alumniprofiles`). Profile and feedback actions synchronize both when updating fields or ratings.
> - Better Auth ([`src/lib/auth.ts`](../src/lib/auth.ts)) is configured against the MongoDB driver, and [`src/lib/app-tokens.ts`](../src/lib/app-tokens.ts#L158) includes a fallback lookup on the `"user"` collection alongside Mongoose's `User` (`users`).

---

## 2. Authentication & Security ([`Auth.ts`](../src/lib/models/Auth.ts))

| Model | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- |
| **`AuthRefreshToken`** | `authrefreshtokens` | **30-day rotating refresh token family store.** Stores `tokenHash` (SHA-256 digest), `family` (rotation family identifier), `userId` (ref `User`), `expiresAt` (Mongo TTL `expires: 0`), `revokedAt`, `createdAt`. Used in [`src/lib/app-tokens.ts`](../src/lib/app-tokens.ts) to rotate tokens and revoke the entire `family` if a revoked token is replayed. |
| **`AuthRateLimit`** | `authratelimits` | **Endpoint rate-limiting buckets.** Stores unique `key` (IP + path bucket), `attempts`, and `resetAt` (Mongo TTL `expires: 0`). Used in [`src/lib/auth-security.ts`](../src/lib/auth-security.ts). |
| **`AuthEmailOtp`** | `authemailotps` | **One-time email verification, admin 2FA & recovery codes.** Stores `email`, `otp`, `purpose` (`register`, `admin-2fa`, etc.), `attempts`, `expiresAt` (Mongo TTL `expires: 0`), `createdAt`. Used for signup verification, OTP sign-in, Admin Email-OTP fallback, and password reset endpoints. |

---

## 3. Alumni Verification & Taxonomy — M1 ([`Verification.ts`](../src/lib/models/Verification.ts))

| Model | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- |
| **`ExpertiseTag`** | `expertise_tags` | **Institution-controlled skill/topic taxonomy.** Stores `institutionId`, `name` (unique per `institutionId`), `category`, `status` (`active` / `archived`). |
| **`VerificationDocument`** | `verification_documents` | **Quarantined verification proof files.** Linked to `userId` and `verificationRequestId`. Stores `institutionId`, `documentType` (`institutional_id_proof`, `additional_document`, or `live_face_capture` during signup), `objectKey`, `fileName`, `fileUrl`, `declaredContentType`, `detectedContentType`, `sizeBytes`, `status` (`pending_upload` / `validating` / `approved` / `rejected`), `validationMessage`, `uploadedAt`, `validatedAt`, `scannedAt`. |
| **`VerificationRequest`** | `verification_requests` | **Alumni credential review queue.** Stores `institutionId`, `alumnusId`, `userId`, `institutionalIdentifier`, `graduationYear`, `degree`, `status` (`pending` / `verified` / `rejected`), `submittedAt`, `decidedAt`, `decidedBy`, `rejectionReason`, and `documents[]` (refs to `VerificationDocument`). |

---

## 4. Capacity, Matching & Mentorship Lifecycle — M2, M4, M5

| Model | Source | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- | :--- |
| **`MentorCapacity`** | [`Mentorship.ts`](../src/lib/models/Mentorship.ts#L235-L340) | `mentorcapacities` | **Enforces Invariant 1 (Mentor Capacity Never Exceeded).** Linked 1:1 via unique `mentorId`. Stores `maxMentees`, `activeMentees`, `pendingReservations`, `acceptingRequests`, `status` (`available` / `near_capacity` / `at_capacity` / `paused`), and officer/mentor pause attribution (`pauseSource`: `officer` \| `mentor`, `pauseReason`, `pausedAt`, `pausedBy`, `pausedByName`). Updated atomically when accepting requests or terminating mentorships. |
| **`MentorshipRequest`** | [`Mentorship.ts`](../src/lib/models/Mentorship.ts#L7-L49) | `mentorshiprequests` | **Student intro requests to mentors.** Stores `studentId`, `mentorId`, `status` (`pending` / `accepted` / `declined`), and `message`. Indexed on `{ studentId, mentorId, status }` to prevent duplicate pending requests and throttle student request counts. |
| **`Mentorship`** | [`Mentorship.ts`](../src/lib/models/Mentorship.ts#L55-L113) | `mentorships` | **Core mentor–student pairing record.** Stores `studentId`, `mentorId`, `startDate`, `status` (`active` / `completed` / `terminated`), and `isDeleted`. Gates 1-on-1 chat, Pusher `private-chat-*` auth, shared notes, session booking, and feedback. |
| **`AvailabilityWindow`** | [`Mentorship.ts`](../src/lib/models/Mentorship.ts#L307-L382) | `availability_windows` | **Recurring or calendar availability windows (M2).** Stores `institutionId`, `alumnusId`, `mentorId`, `dayOfWeek` (`0–6`), `startTime`/`endTime`, `startAt`/`endAt`, `timezone`, `recurring`, `isDeleted`. *(Schema defined in `Mentorship.ts`; active matching currently reads `MentorProfile.availabilitySchedule`.)* |
| **`MentorshipGoalRequest`** | [`MentorshipGoalRequest.ts`](../src/lib/models/MentorshipGoalRequest.ts#L18-L122) | `mentorship_goal_requests` | **Structured student mentorship intent for recommendations.** Stores `studentId`, `institutionId`, `title`, `goal`, `needs[]`, `targetRole`, `targetIndustry`, `problemDescription`, `preferredMentoringStyle`, `preferredLanguage`, `meetingPreference`, `availabilitySchedule[]`, `status` (`active` / `draft` / `fulfilled` / `archived`), and `embedding[]`. Used in `/api/v1/mentorships/recommendations`. |
| **`RecommendationSnapshot`** | [`RecommendationSnapshot.ts`](../src/lib/models/RecommendationSnapshot.ts#L55-L141) | `recommendation_snapshots` | **Explainable recommendation audit & outcome log.** Linked to `requestId` (`MentorshipGoalRequest`) and `studentId`. Stores `recommendedMentors[]` (`mentorId`, `rank`, `finalScore`, **9-dimension** `scoreBreakdown`: `semantic`, `skillCoverage`, `careerRelevance`, `interestAlignment`, `mentoringCapability`, `seniority`, `availability`, `reliability`, `rating`, plus `reasons[]`), `selectedMentorId`, `requestOutcome` (`none` / `requested` / `accepted` / `rejected` / `session_completed` / `goal_achieved`), `weightsUsed` (Map), and `generatedAt`. |

---

## 5. Dual-Layer Session Scheduling — M6

Alma uses two session collections to support both general mentorship/cohort scheduling and race-safe slot booking:

| Model | Source | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- | :--- |
| **`Session`** | [`Mentorship.ts`](../src/lib/models/Mentorship.ts#L119-L297) | `sessions` | **General & cohort mentorship session record.** Stores `mentorId`, `menteeId` (nullable for group sessions), `isAllMentees`, `title`, `date`, `time`, `durationMinutes` (`15–240`), `location`, `status` (`scheduled` / `completed` / `cancelled`), `noteId` (ref `SharedNote`), `isDeleted`, and `prerequisites[]`. Used by shared notes, officer activity/inactivity checks, and mentorship timelines. |
| **`MentorSession`** | [`MentorSession.ts`](../src/lib/models/MentorSession.ts#L7-L134) | `mentorsessions` | **High-concurrency validated session booking.** Stores `mentorId`, `menteeIds[]` (1:1 or group), `topic` (max 120 chars), `startTime`, `endTime`, `durationMinutes` (`15–240`), allow-listed `meetingLink` (`meet.google.com`, `zoom.us`, `meet.jit.si`, `8x8.vc`), `status` (`scheduled` / `cancelled` / `completed`), and partial-unique `requestId` (idempotency key per mentor). Used by `/api/sessions`. |
| **`MentorSessionSlot`** | [`MentorSession.ts`](../src/lib/models/MentorSession.ts#L96-L138) | `mentorsessionslots` | **Atomic 5-minute overlap guard.** Stores `mentorId`, `slot` (5-minute rounded `Date` bucket), and `sessionId`. A **unique index `{ mentorId: 1, slot: 1 }`** prevents concurrent booking requests from double-booking a mentor; cancelling a session removes its slot records. |

---

## 6. Goals, Action Items & Feedback — M3, M7

| Model | Source | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- | :--- |
| **`Goal`** | [`Tasks.ts`](../src/lib/models/Tasks.ts#L7-L36) | `goals` | **Student high-level goals.** Stores `studentId`, `title`, and `deadline`. Displayed on student dashboards and profiles. |
| **`CareerGoal`** | [`Tasks.ts`](../src/lib/models/Tasks.ts#L162-L230) | `career_goals` | **Canonical M3 career milestone schema.** Stores `institutionId`, `studentId`, `studentProfileId`, `title`, `description`, `status` (`not_started` / `in_progress` / `completed`), `deadline`, `skills[]`. *(Defined in `Tasks.ts` alongside `Goal`.)* |
| **`Action`** *(aliases: `ActionItem`, `Task`, `MentorTask`)* | [`Tasks.ts`](../src/lib/models/Tasks.ts#L42-L256) | `actions` | **Universal task & mentorship action item.** Stores `title`, `description`, `dueDate`, `completed`, `completedAt`, `studentId`, `mentorId`, `goalId`, `mentorshipId`, `linkedMenteeId` (nullable ref `User`), `addedBy` (`student` / `mentor`), `status` (`active` / `archived`), `pointsAwarded`, and `isDeleted`. Powers daily planner tasks, shared mentorship action items, and student gamification points. |
| **`Feedback`** | [`Feedback.ts`](../src/lib/models/Feedback.ts#L7-L100) | `feedback` | **Bidirectional & post-session ratings.** Stores `institutionId`, `mentorId`, `mentorshipId`, `sessionId` (ref `Session`), `submittedBy`, `submittedByRole` (`student` / `mentor`), `rating` (`1–5`), `comments`, optional `aspects` (`preparation`, `punctuality`, `guidanceQuality`, `actionability`), and `submittedAt`. A partial unique index `{ sessionId: 1, submittedBy: 1 }` prevents duplicate ratings per session (enforced with the 24-hour post-session rating window to compute mentor `averageRating`). |

---

## 7. Messaging, Shared Notes & Cohort Broadcasts — M9

| Model | Source | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- | :--- |
| **`Message`** | [`Communication.ts`](../src/lib/models/Communication.ts#L7-L95) | `messages` | **1-on-1 mentorship chat messages.** Stores `mentorshipId`, `senderId`, `senderRole` (`student` / `mentor`), `content` (max 4000 chars), Cloudinary attachment metadata (`fileUrl`, `fileName`, `fileType`, `fileSize`), and WhatsApp-style edit/delete tombstones (`isEdited`, `editedAt`, `isDeleted`, `deletedAt`). Indexed on `{ mentorshipId: 1, createdAt: -1 }`. |
| **`SharedNote`** | [`Communication.ts`](../src/lib/models/Communication.ts#L101-L188) | `sharednotes` | **Mentor guidance notes & study resources.** Stores `mentorId`, `menteeId` (nullable), `isAllMentees`, `sessionId`, `title` (max 200), `content` (max 10000), and optional attachment (`fileUrl`, `fileName`, `fileType`, `fileSize`). |
| **`Broadcast`** | [`Broadcast.ts`](../src/lib/models/Broadcast.ts#L27-L101) | `broadcasts` | **Cohort-wide announcements & interactive polls.** Stores `mentorId`, `institutionId`, `content` (max 5000 chars), `pinned`, and embedded `poll` (`question`, `options[]` `{ id, text }`, `allowMultipleAnswers`, `showVotersToMentees`, `isClosed`, `votes[]` `{ studentId, optionIds, votedAt }`). Used by [`src/actions/broadcast.ts`](../src/actions/broadcast.ts). |

---

## 8. Analytics, Health Monitoring, Governance & Outbox — M4, M8, M10 ([`Analytics.ts`](../src/lib/models/Analytics.ts))

| Model | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- |
| **`MatchScore`** | `match_scores` | **Canonical M4 pair match snapshot schema.** Stores `institutionId`, `studentProfileId`, `studentId`, `alumnusId`, `mentorId`, `score` (`0–100`), `rank`, `reasons[]`, `matchingVersion`, `generatedAt`. *(The active v2 recommender persists `RecommendationSnapshot`.)* |
| **`EngagementSnapshot`** | `engagement_snapshots` | **Mentorship health & nudge cooldown tracking (M8).** Stores `institutionId`, `mentorshipId`, `status` (`thriving` / `healthy` / `at_risk` / `stalled`), `score`, `lastMeaningfulActivityAt`, `daysSinceLastActivity`, `criteriaVersion`, `nudgeIssuedAt`, `assessedAt`. Used in [`src/actions/officer.ts`](../src/actions/officer.ts). |
| **`PlacementOutcome`** | `placement_outcomes` | **Placement outcome correlation schema (M10).** Stores `institutionId`, `studentId`, `studentProfileId`, `company`, `role`, `industry`, `offerDate`, `verifiedByInstitution`, `mentorshipAssisted`. |
| **`ProgrammeConfiguration`** | `programme_configurations` | **Institution-level programme policy schema.** Unique `institutionId`. Stores `maxPendingRequestsPerStudent`, `requestExpiryDays`, `defaultMaxMentees`, `inactivityNudgeDays`, `nudgeCooldownDays`, `allowStudentScheduling`, `requireAdminVerification`, `updatedBy`. |
| **`AuditEntry`** *(alias: `AuditLog`)* | `audit_entries` | **Immutable compliance & governance audit log.** Stores `institutionId`, `actorId`, `actorRole`, `action`, `resource`, `resourceId`, `details` (`Mixed`), `ipAddress`, `userAgent`, `timestamp`. Actively written across officer actions, broadcasts, and mentorship lifecycle events. |
| **`OutboxEvent`** | `outbox_events` | **Transactional outbox schema for reliable async events.** Stores `institutionId`, `eventType`, `payload` (`Mixed`), `status` (`pending` / `dispatched` / `failed`), `attempts`, `error`, `dispatchedAt`. |

---

## 9. Institutional Governance, Appeals & Officer Broadcasts

| Model | Source | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- | :--- |
| **`Grievance`** | [`Grievance.ts`](../src/lib/models/Grievance.ts#L11-L133) | `grievances` | **Formal grievance & termination-appeal tickets.** Stores `institutionId`, `reporterId`, `reporterRole` (`student` \| `mentor`), `reporterName`, `reporterEmail`, `againstUserId`, `againstUserName`, `category` (`mentor_misconduct`, `student_misconduct`, `pause_dispute`, `termination_appeal`, `platform_issue`, `other`), `subject`, `description`, `status` (`open` \| `under_review` \| `resolved` \| `dismissed`), `priority` (`normal` \| `high` \| `urgent`), `officerNotes`, `resolutionSummary`, `resolvedBy`, `resolvedByName`, `resolvedAt`, and `messages[]` (`senderId`, `senderName`, `senderRole`, `body`, `createdAt`). |
| **`OfficerBroadcast`** | [`OfficerBroadcast.ts`](../src/lib/models/OfficerBroadcast.ts#L6-L101) | `officer_broadcasts` | **Institution-wide officer pop-up announcements.** Stores `institutionId`, `officerId`, `officerName`, `title`, `message`, `targetAudience` (`alumni` \| `mentees` \| `both`), `priority` (`normal` \| `important`), `isActive`, `acknowledgedBy[]`, and `expiresAt`. |

---

## 10. Alumni Job & Referral Board ([`JobPost.ts`](../src/lib/models/JobPost.ts))

| Model | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- |
| **`JobPost`** | `jobposts` | **Verified alumni job & internship postings.** Stores `institutionId`, `postedById`, `title`, `company`, `domain` (`Software & Engineering`, `Product & Design`, `Data & AI`, `Finance & Consulting`, `Marketing & Growth`, `Operations & Core`, `Other`), `jobType`, `workMode`, `location`, `experienceLevel`, `techStack[]`, `salaryRange`, `description`, `requirements`, `applyUrl`, `offersReferral`, `referralNote`, `referralLimit`, `status` (`active` \| `closed`), `applicantsCount`, and TTL-indexed `expiresAt` (`expireAfterSeconds: 0`). |
| **`JobReferralRequest`** | `jobreferralrequests` | **Student referral applications per job post.** Unique `{ jobPostId, studentId }` compound index. Stores `jobPostId`, `mentorId`, `studentId`, `institutionId`, `note`, `resumeUrl`, `portfolioUrl`, `status` (`pending` \| `referred` \| `declined`), `mentorFeedback`, `reviewedAt`. |

---

## 11. System Administration, Support & Telemetry

| Model | Source | Collection | Purpose & Stored Fields |
| :--- | :--- | :--- | :--- |
| **`SupportTicket`** | [`AdminOps.ts`](../src/lib/models/AdminOps.ts#L14-L378) | `support_tickets` | **Officer-to-Admin operational support tickets.** Stores `institutionId`, `officerId`, `officerName`, `officerEmail`, `subject`, `category`, `priority` (`normal` \| `high` \| `critical`), `status` (`open` \| `in_progress` \| `resolved`), `assignedAdminEmail`, `lastMessagePreview`, `lastMessageAt`, `lastMessageSenderRole`, `unreadByAdmin`, `unreadByOfficer`, `resolvedAt`. |
| **`SupportMessage`** | [`AdminOps.ts`](../src/lib/models/AdminOps.ts#L78-L382) | `support_messages` | **Real-time Pusher-enabled ticket replies (`private-support-{ticketId}`).** Stores `ticketId`, `senderId`, `senderName`, `senderRole` (`officer` \| `admin`), `body`. |
| **`SystemAlert`** | [`AdminOps.ts`](../src/lib/models/AdminOps.ts#L119-L386) | `system_alerts` | **Deduplicated infrastructure & quota alerts.** Unique `fingerprint`, `severity` (`info` \| `warning` \| `critical`), `category` (`database` \| `ml_service` \| `quota` \| `support` \| `security`), `title`, `message`, `status` (`open` \| `acknowledged` \| `resolved`), `lastEmailSentAt` (60-minute email throttle), `acknowledgedBy`, `acknowledgedAt`, `resolvedAt`. |
| **`PlatformSetting`** | [`AdminOps.ts`](../src/lib/models/AdminOps.ts#L170-L390) | `platform_settings` | **Global maintenance notice & budget/quota thresholds (`key: "global_ops"`).** Stores `maintenanceNotice` (`enabled`, `message`, `severity`, `updatedByEmail`, `updatedAt`), `alertEmailEnabled`, and `quotaConfig`. |
| **`EmailDispatchLog`** | [`AdminOps.ts`](../src/lib/models/AdminOps.ts#L231-L394) | `email_dispatch_logs` | **90-day Resend delivery telemetry (`expires: 90d`).** Stores `status` (`sent` \| `skipped` \| `failed`), `recipientDomain`, `errorMessage`, `createdAt`. |
| **`ApiLatencyMetric`** | [`AdminOps.ts`](../src/lib/models/AdminOps.ts#L256-L398) | `api_latency_metrics` | **7-day passive & synthetic route latency samples (`expires: 7d`).** Stores `route`, `method`, `statusCode`, `durationMs`, `source` (`passive` \| `ui_probe` \| `cli_loadtest`), `createdAt`. Recorded by `withRouteLatency()`. |
| **`LoadTestRun`** | [`AdminOps.ts`](../src/lib/models/AdminOps.ts#L304-L402) | `load_test_runs` | **Persisted `/admin/security` & CLI load-test benchmark summaries.** Stores `label`, `source` (`ui_sanity` \| `cli_benchmark`), `targetBaseUrl`, `routesTested[]`, `totalRequests`, `concurrency`, `successCount`, `errorCount`, `errorRatePct`, `rps`, percentile timings (`minMs`, `avgMs`, `p50Ms`, `p95Ms`, `p99Ms`, `maxMs`), `perRouteBreakdown[]`, `triggeredByEmail`. |
| **`SystemLog`** | [`SystemLog.ts`](../src/lib/models/SystemLog.ts#L35-L117) | `system_logs` | **30-day structured platform & auth event log (`expires: 30d`).** Stores `level` (`info` \| `warn` \| `error` \| `critical`), `category` (`auth` \| `admin` \| `officer` \| `ml` \| `integration` \| `system` \| `security`), `action`, `message`, `actorId`, `actorEmail`, `actorRole`, `institutionId`, `requestId`, `metadata`. Written via `writeSystemLog()` with automatic Grafana Cloud Loki forwarding and credential redaction. |

---

## Key Schema Hooks, TTLs & Concurrency Guards

1. **Automatic Soft-Delete Filtering (`pre` hooks):** `User`, `Mentorship`, `Session`, and `Action` automatically inject `isDeleted: { $ne: true }` on `find`, `findOne`, and `countDocuments` queries unless `isDeleted` is explicitly queried. *(Note: `Message` uses `isDeleted` as a WhatsApp-style tombstone flag without a query hook so deleted placeholders remain visible in chat history.)*
2. **Automatic `completedAt` Sync:** `ActionSchema.pre("save")` sets `completedAt` when `completed` becomes `true` and clears it when unchecked.
3. **MongoDB TTL Auto-Cleanup:**
   - `expires: 0`: `AuthRefreshToken.expiresAt`, `AuthRateLimit.resetAt`, `AuthEmailOtp.expiresAt`, and `JobPost.expiresAt`.
   - Fixed retention windows: `ApiLatencyMetric.createdAt` (`7d`), `SystemLog.createdAt` (`30d`), and `EmailDispatchLog.createdAt` (`90d`).
4. **Unique Race-Condition Guards:**
   - `MentorSessionSlot`: `{ mentorId: 1, slot: 1 }` unique index blocks concurrent overlapping bookings.
   - `MentorSession`: `{ mentorId: 1, requestId: 1 }` partial unique index provides booking idempotency.
   - `JobReferralRequest`: `{ jobPostId: 1, studentId: 1 }` unique index prevents duplicate student referral applications per job posting.
   - `Feedback`: `{ sessionId: 1, submittedBy: 1 }` partial unique index prevents duplicate ratings per session.
   - `ExpertiseTag`: `{ institutionId: 1, name: 1 }` unique index prevents duplicate tags per institution.
