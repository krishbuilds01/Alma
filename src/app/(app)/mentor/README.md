# Alma Mentor Portal (`src/app/(app)/mentor/`)

The `src/app/(app)/mentor/` route group implements the authenticated **Alumni Mentor Portal** in Next.js App Router. It enables verified alumni mentors to manage mentee capacity, review incoming introductions, schedule 1-on-1 and cohort sessions, assign tasks and view mentee progress reports, communicate in real time, and publish broadcasts/polls.

---

## Table of Contents

- [Access Control & Verification Gate](#access-control--verification-gate)
- [Directory Structure](#directory-structure)
- [Routes & Responsibilities](#routes--responsibilities)
  - [`/mentor` & `/mentor/dashboard`](#mentor--mentordashboard)
  - [`/mentor/mentees`](#mentormentees)
  - [`/mentor/requests`](#mentorrequests)
  - [`/mentor/sessions`](#mentorsessions)
  - [`/mentor/chat`](#mentorchat)
  - [`/mentor/profile`](#mentorprofile)
- [Shared Mentor Components (`_components/`)](#shared-mentor-components-_components)
- [Server Actions & API Endpoints Used](#server-actions--api-endpoints-used)
- [System Invariants & Governance Rules](#system-invariants--governance-rules)

---

## Access Control & Verification Gate

Implemented in [`layout.tsx`](layout.tsx) (`force-dynamic` Server Component) alongside [`src/middleware.ts`](../../../middleware.ts):

1. **JWT Session Validation:** Reads the `access_token` `HttpOnly` cookie and verifies it via `verifyAccess()` (`src/lib/app-tokens.ts`). Missing or invalid tokens clear auth cookies and redirect to `/login`.
2. **Role Boundary:** Permits only `alumni`, `mentor`, `alumni_mentor`, and `administrator` roles. Officer roles (`alumni_relations_officer`, `placement_officer`) redirect to `/officer`; students redirect to `/student/dashboard`.
3. **Request-Scoped Caching:** Loads the user, standalone `MentorProfile`, and pending request count via React `cache()` helpers (`getCachedUser`, `getCachedMentorProfile`, `getCachedPendingRequestsCount` in `src/lib/dal.ts`).
4. **Degree Verification Gate (Module M1):** Checks `user.isVerified`, `user.verificationStatus === "verified"`, latest `VerificationRequest.status === "verified"`, or `profile.isVerified`. Until approved by an Alumni Relations Officer, the mentor workspace remains locked and renders [`MentorVerificationPending`](_components/mentor-verification-pending.tsx) displaying submitted credentials, uploaded documents, rejection reason (if rejected), and a verification progress tracker.

---

## Directory Structure

```text
src/app/(app)/mentor/
├── layout.tsx                                      # Role check, verification gate & MentorHeader shell
├── page.tsx                                        # Redirects /mentor -> /mentor/dashboard
├── _components/
│   ├── mentor-header.tsx                           # Sticky navigation header with pending request badge & logout
│   ├── mentor-verification-pending.tsx             # Locked onboarding/rejected verification status screen
│   ├── schedule-session-modal.tsx                  # Server Action session scheduler with optional shared notes
│   └── create-session-modal.tsx                    # REST API session modal (/api/mentor/mentees + /api/sessions)
├── dashboard/
│   ├── page.tsx                                    # Loads capacity, next session, personal tasks & active mentees
│   └── _components/
│       └── mentor-dashboard-view.tsx               # Overview metrics, Daily Planner (3 ledgers), SVG ProgressRing
├── mentees/
│   ├── page.tsx                                    # Batched fetch of active mentorships, StudentProfiles, Actions, Sessions & Notes
│   └── _components/
│       ├── mentor-mentees-view.tsx                 # Active mentee cards + modals (dossier, task, report, terminate)
│       ├── add-mentee-task-modal.tsx               # Assign mentor sub-tasks to a specific mentee
│       └── mentee-report-modal.tsx                 # Mentee completion rate, sessions & career snapshot modal
├── requests/
│   ├── page.tsx                                    # Queries pending MentorshipRequest docs & student dossiers
│   └── _components/
│       ├── mentor-requests-list.tsx                # Capacity banner + single-click accept/decline actions
│       └── student-career-profile-modal.tsx        # Verified academic/project/coding profile inspection modal
├── sessions/
│   ├── page.tsx                                    # Merges Session & MentorSession docs + 1-hr material edit cutoff
│   └── _components/
│       └── mentor-sessions-view.tsx                # Upcoming/Past/All tabs, scheduling, status updates & material editor
├── chat/
│   ├── page.tsx                                    # Active mentee conversation roster & last message preview
│   └── _components/
│       ├── mentor-chat-workspace.tsx               # Real-time Pusher chat, attachments, cropper, WhatsApp edit/delete
│       └── mentor-broadcast-feed.tsx               # Cohort announcements & live polls on mentor-broadcast-{mentorId}
└── profile/
    ├── page.tsx                                    # Loads User, MentorProfile & MentorCapacity state
    └── _components/
        └── mentor-profile-editor.tsx               # Availability toggle, maxMentees config, Cloudinary uploads & career editor
```

---

## Routes & Responsibilities

### `/mentor` & `/mentor/dashboard`
- **Entry:** `page.tsx` immediately redirects `/mentor` to `/mentor/dashboard`.
- **Dashboard (`dashboard/page.tsx` + `mentor-dashboard-view.tsx`):**
  - Fetches `MentorCapacity`, active `Mentorship` count, `getCachedPendingRequestsCount`, next upcoming `Session` / `MentorSession`, personal administrative `MentorTask` records (`studentId` absent/null), and active mentee roster in parallel.
  - Renders active capacity stats, quick links, next upcoming session card, `ScheduleSessionModal`, and a 3-tab Daily Planner (**Ongoing**, **Completed**, **Missed** via `categorizeTasks()` in `src/lib/utils/tasks.ts`) with an SVG `ProgressRing` and CRUD mutations (`createTaskAction`, `updateTaskAction`, `deleteTaskAction`, `toggleActionCompletion` in `src/actions/tasks.ts`).

### `/mentor/mentees`
- **Batch Data Loading (`mentees/page.tsx`):** Avoids N+1 queries by loading all active `Mentorship` rows and then batching `StudentProfile`, mentor-assigned `Action` tasks, `Session` records (1-on-1 and cohort `isAllMentees`), and `SharedNote` records.
- **Mentee Workspace (`mentor-mentees-view.tsx`):**
  - Inspect full student academic/project/coding profiles via `StudentCareerProfileModal`.
  - Assign mentor sub-tasks via `AddMenteeTaskModal` (`createTaskAction` with `addedBy: "mentor"`).
  - View task completion percentages, completed mentoring minutes, and session notes in `MenteeReportModal`.
  - Open direct conversation at `/mentor/chat?mentorshipId=...&menteeId=...`.
  - Conclude a mentorship cleanly via `TerminateMentorshipModal` (`src/components/shared/terminate-mentorship-modal.tsx`), restoring a capacity slot.

### `/mentor/requests`
- **Inbox (`requests/page.tsx` + `mentor-requests-list.tsx`):**
  - Lists incoming `pending` `MentorshipRequest` entries sorted newest first, showing current capacity (`activeMenteesCount / maxMenteesLimit`, capped by `MAX_MENTEES_PER_MENTOR`).
  - Clicking a card opens `StudentCareerProfileModal` to review the student's major, CGPA, skills, projects, experience, and links.
  - Accepts or declines requests via `acceptMentorshipRequest()` and `declineMentorshipRequest()` (`src/actions/mentorship.ts`), disabling acceptance once at capacity.

### `/mentor/sessions`
- **Coordination (`sessions/page.tsx` + `mentor-sessions-view.tsx`):**
  - Unifies legacy `Session` and slot-guarded `MentorSession` records into a single chronological schedule with **Upcoming**, **Past**, and **All** tabs.
  - Supports scheduling 1-on-1 or cohort sessions (`scheduleMentorshipSession`), attaching preparation notes/files (`uploadSessionAttachmentAction`), marking sessions `completed` or `cancelled` (`updateSessionStatusAction`), and editing session materials up to **1 hour after session end** (`editCutoffTime` / `canEditMaterials` via `updateSessionMaterialsAction`).
  - Attachment views/downloads use `src/lib/chat-attachments.ts` (`getAttachmentViewUrl`, `getAttachmentDownloadUrl` backed by `/api/v1/chat/download`).

### `/mentor/chat`
- **Bilateral Chat (`chat/page.tsx` + `mentor-chat-workspace.tsx`):**
  - Scoped strictly to active `Mentorship` records for the mentor, supporting URL pre-selection (`?mentorshipId=...&menteeId=...`).
  - Subscribes to Pusher private channels via `getPusherClient()` (`src/lib/pusher-client.ts`) authenticated by `POST /api/pusher/auth`.
  - Supports text messaging, `localStorage` per-mentorship draft persistence, client-side image compression (`src/lib/client-image-compression.ts`), image cropping (`ChatImageCropModal`), file uploads up to 10 MB (`uploadChatAttachmentAction` -> Cloudinary), and message edits/soft-deletes within `CHAT_MESSAGE_EDIT_WINDOW_MINUTES` (default `15` min via `src/lib/chat-governance.ts`).
- **Broadcast & Live Polls (`mentor-broadcast-feed.tsx`):**
  - Toggles from 1-on-1 chat to cohort broadcast mode subscribed to `mentor-broadcast-${mentorId}`, listening for `new-broadcast`, `poll-updated`, `poll-closed`, and `broadcast-deleted` events via `src/actions/broadcast.ts`, `CreatePollModal`, and `BroadcastPollCard`.

### `/mentor/profile`
- **Profile Manager (`profile/page.tsx` + `mentor-profile-editor.tsx`):**
  - Toggles availability between `"open"` (Accepting Mentees) and `"stopped"`, and updates `maxMentees` capacity.
  - Manages avatar & banner uploads (`ImageUpload` + `updateAvatarUrl` / `updateBannerUrl` with old Cloudinary asset purging), headline, bio, skills, mentorship areas, work experience timeline, and featured work via `src/actions/profile.ts`.
  - Profile and capacity updates invalidate the Redis mentor directory cache (`invalidateMentorDirectoryCache`) and trigger `syncMentorProfileToMlService()` so recommendation embeddings stay up to date.

---

## Shared Mentor Components (`_components/`)

| Component | Responsibility |
|---|---|
| [`MentorHeader`](_components/mentor-header.tsx) | Sticky portal header with active-route pills, pending request count badge, profile shortcut, and `POST /api/v1/auth/logout` |
| [`MentorVerificationPending`](_components/mentor-verification-pending.tsx) | Displays verification queue status (`pending` or `rejected`), submitted ID/year, attached verification docs, and refresh trigger |
| [`ScheduleSessionModal`](_components/schedule-session-modal.tsx) | Schedules 1-on-1 or cohort (`"all"`) sessions via `scheduleMentorshipSession` with optional Cloudinary preparation notes |
| [`CreateSessionModal`](_components/create-session-modal.tsx) | Multi-mentee selector (max 20) querying `GET /api/mentor/mentees`, validating host URLs via `validateMeetingLink()`, and submitting to `POST /api/sessions` |

---

## Server Actions & API Endpoints Used

- **Server Actions:**
  - `src/actions/mentorship.ts` — `acceptMentorshipRequest`, `declineMentorshipRequest`, `scheduleMentorshipSession`, `updateSessionStatusAction`, `updateSessionMaterialsAction`, `terminateMentorshipAction`
  - `src/actions/tasks.ts` — `createTaskAction`, `updateTaskAction`, `deleteTaskAction`, `toggleActionCompletion`
  - `src/actions/chat.ts` — `sendMessageAction`, `fetchMessagesAction`, `uploadChatAttachmentAction`, `uploadSessionAttachmentAction`, `editMessageAction`, `deleteMessageAction`
  - `src/actions/broadcast.ts` — `fetchBroadcastsAction`, `createBroadcastAction`, `deleteBroadcastAction`
  - `src/actions/profile.ts` — `updateAvatarUrl`, `updateBannerUrl`, `updateMentorProfile`, `addMentorSkill`, `removeMentorSkill`, `addMentorshipArea`, `deleteMentorshipArea`, `addMentorExperience`, `deleteMentorExperience`, `addMentorFeaturedWork`, `deleteMentorFeaturedWork`
- **API Route Handlers:**
  - `GET /api/mentor/mentees` (`src/app/api/mentor/mentees/route.ts`) — Active mentee roster lookup with search query `q`
  - `POST /api/v1/mentorships/accept` (`src/app/api/v1/mentorships/accept/route.ts`) — Atomic request acceptance under Redis lock & capacity guard
  - `GET` / `POST /api/sessions` (`src/app/api/sessions/route.ts`) & `PATCH /api/sessions/[id]/cancel` (`src/app/api/sessions/[id]/cancel/route.ts`) — 5-minute atomic slot reservation and cancellation
  - `POST /api/pusher/auth` (`src/app/api/pusher/auth/route.ts`) — Private chat channel authorization
  - `GET /api/v1/chat/download` (`src/app/api/v1/chat/download/route.ts`) — Signed Cloudinary attachment proxy
  - `POST /api/v1/auth/logout` (`src/app/api/v1/auth/logout/route.ts`) — Token revocation and cookie cleanup

---

## System Invariants & Governance Rules

1. **Mentor Capacity Invariant:** Accepting requests (via `acceptMentorshipRequest` or `POST /api/v1/mentorships/accept`) acquires a distributed Upstash Redis lock (`acquireMentorLock` in `src/lib/redis.ts`) and enforces `activeMentees < maxMentees` atomically so concurrent acceptances never exceed the mentor's limit.
2. **Overlap Prevention & Allowed Meeting Hosts:** Session scheduling (`src/lib/session-service.ts` + `src/lib/utils/scheduling.ts`) partitions intervals into 5-minute discrete slots (`MentorSessionSlot`) to prevent double-booking and restricts links to `https://` URLs on `meet.google.com`, `zoom.us` (and subdomains), `meet.jit.si`, or `8x8.vc`.
3. **Scoped Communication:** Chat and Pusher private channels strictly validate active `Mentorship` participation (`status === "active"` and `isDeleted !== true`).
4. **Post-Session Material Window:** Mentors can edit or replace attached session preparation materials up to 1 hour past the session end time.
