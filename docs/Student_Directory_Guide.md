# Student Workspace (`src/app/(app)/student/`) Architecture & File Guide

A complete reference explaining the purpose, responsibilities, server/client boundaries, data dependencies, and Server Actions for every file inside [`src/app/(app)/student/`](../src/app/(app)/student/).

> **Total Files:** `23` files across `layout`, `dashboard`, `mentors`, `mentorship`, `jobs`, `analytics`, and `profile`.

---

## Route Tree & Component Architecture

```mermaid
flowchart TB
    Layout["layout.tsx<br/>verifySessionUser + StudentHeader + ChatDrawerProvider"] --> Index["page.tsx<br/>Redirects to /student/dashboard"]
    Layout --> Dashboard["dashboard/page.tsx<br/>StudentDashboardView (Unified Workspace)"]
    Layout --> Mentors["mentors/page.tsx<br/>StudentMentorsDirectory"]
    Layout --> Mentorship["mentorship/page.tsx<br/>StudentMentorshipHubView / Empty State"]
    Layout --> Chat["mentorship/[mentorId]/chat/page.tsx<br/>StudentChatView"]
    Layout --> Jobs["jobs/page.tsx<br/>StudentJobsFeed"]
    Layout --> Analytics["analytics/page.tsx<br/>StudentAnalyticsView"]
    Layout --> Profile["profile/page.tsx<br/>StudentProfileEditor"]

    Mentors --> Directory["StudentMentorsDirectory"]
    Directory --> Card["MentorCard"]
    Directory --> Dropdown["AlmaDropdown"]
    Directory --> ProfileModal["MentorPublicProfileModal"]

    Mentorship --> Hub["StudentMentorshipHubView"]
    Hub --> Broadcast["StudentBroadcastFeed"]

    Profile --> Editor["StudentProfileEditor"]
    Editor --> Links["StudentLinksCard"]
```

---

## 1. Shared Shell, Auth Boundary & Navigation (`3` files)

| File | Kind | Purpose & Responsibilities |
| :--- | :--- | :--- |
| [`layout.tsx`](../src/app/(app)/student/layout.tsx) | Server Component | **Student Portal Auth & Role Guard.** Authenticates via `verifySessionUser()`. Redirects non-student, missing, or deleted users through `GET /api/v1/auth/clear-session` (strict 4-portal isolation) and routes `terminationStatus === "pending_termination"` accounts to `/account-notice`. Wraps all student pages in `<StudentHeader />`. |
| [`page.tsx`](../src/app/(app)/student/page.tsx) | Server Component | **Portal Entry Redirect.** Visiting `/student` immediately calls `redirect("/student/dashboard")`. |
| [`_components/student-header.tsx`](../src/app/(app)/student/_components/student-header.tsx) | Client Component | **Persistent Top Navigation Bar (`f75f250` Alma × LPU Shell).** Renders the Alma emblem, workspace navigation (`Dashboard`, `Mentors`, `Jobs & Referrals`, `My Mentorship`, `Analytics`, `Profile`), `<QuickJumpPalette />` (`Ctrl`/`Cmd+K`), global `<ChatDrawer />` trigger, institutional broadcast/grievance controls, and `<UserAccountMenu />` with clean sign-out (`POST /api/v1/auth/logout`). |

---

## 2. Student Dashboard & Daily Task Planner (`2` files)

| File | Kind | Purpose & Responsibilities |
| :--- | :--- | :--- |
| [`dashboard/page.tsx`](../src/app/(app)/student/dashboard/page.tsx) | Server Component | **Consolidated Workspace Loader (`/student/dashboard`).** Authenticates via `verifySessionUser()` and loads `loadStudentWorkspaceData()` ([`src/lib/student-workspace-data.ts`](../src/lib/student-workspace-data.ts)), aggregating active mentorships, upcoming `Session` + `MentorSession` bookings, goals, 3-ledger tasks, pending requests, shared notes, and 12-month analytics in one parallel pass. |
| [`dashboard/_components/student-dashboard-view.tsx`](../src/app/(app)/student/dashboard/_components/student-dashboard-view.tsx) | Client Component | **Unified Dashboard & Daily Planner UI.** Integrates workspace tabs (`Overview`, `Mentorship`, `Analytics`, `Tasks`), institutional announcement banners (`<OfficerAnnouncementsStrip />`), grievance drawer trigger (`<FormalGrievancePanel />`), reputation points (`+20/task`), **Next on Your Calendar** session carousel (with 15-min `linkNotice`), and categorized tasks (`Ongoing`, `Completed`, `Missed`). |

---

## 3. Mentor Discovery & Matching (`6` files)

| File | Kind | Purpose & Responsibilities |
| :--- | :--- | :--- |
| [`mentors/page.tsx`](../src/app/(app)/student/mentors/page.tsx) | Server Component | **Discovery Loader (`/student/mentors`).** Queries the student's `User`, `StudentProfile`, and pending `MentorshipRequest`s alongside the Redis-cached [`getBaseMentorDirectory()`](../src/lib/dal.ts#L76). Excludes the student themselves, calculates match scores & rationales via `calculateMatchScore()`, attaches `hasPendingRequest` and remaining capacity spots, and falls back to `DEMO_MENTORS` if the database directory is empty. |
| [`mentors/_components/student-mentors-directory.tsx`](../src/app/(app)/student/mentors/_components/student-mentors-directory.tsx) | Client Component | **Primary Mentor Directory Workspace.** Provides live search, `<AlmaDropdown />` filters (industry, skill/topic, sort by `matchScore` / `remainingSpots` / `name`), minimum match score & "Available Only" filters, a hydration-safe `localStorage` **"Recently Viewed Mentors"** carousel (`alma_recently_viewed_mentors`, max 6 FIFO entries), a `<MentorCard />` grid, and `<MentorPublicProfileModal />`. |
| [`mentors/_components/mentor-card.tsx`](../src/app/(app)/student/mentors/_components/mentor-card.tsx) | Client Component | **Mentor Discovery Card.** Displays initials avatar, verified shield icon, role & company, `+XX% Match` pill, match rationale, up to 3 expertise tags (`+N` overflow), remaining mentorship spots, inline expandable intro note composer (`requestMentorship()`), and profile modal trigger. |
| [`mentors/_components/mentor-public-profile-modal.tsx`](../src/app/(app)/student/mentors/_components/mentor-public-profile-modal.tsx) | Client Component | **Detailed Mentor Preview & Request Modal.** Fetches sanitized mentor profile details and real live MongoDB impact stats (`getMentorImpactStats()`: `totalMentees` & `sessionsCompleted`, defaulting to `0`) via `getMentorPublicProfile()` (respecting **Invariant 2** — no personal contact details), renders experience, mentorship areas, skills, and student reviews, and lets the student submit a `requestMentorship()` intro note with automatic `localStorage` draft saving (`alma_draft_intro_${mentorId}`). |
| [`mentors/_components/alma-dropdown.tsx`](../src/app/(app)/student/mentors/_components/alma-dropdown.tsx) | Client Component | **Accessible Custom Dropdown Control.** Implements a styled listbox button & menu with option counts/badges, outside-click dismissal, and keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Space`, `Escape`). |
| [`mentors/_components/mentor-discovery-view.tsx`](../src/app/(app)/student/mentors/_components/mentor-discovery-view.tsx) | Client Component | **Legacy Infinite-Scroll Discovery Component *(Currently Unused)*.** Built around `fetchScoredMentorsAction()` and an `IntersectionObserver` sentinel for paginated loading; currently not imported by `mentors/page.tsx` since discovery was switched to `getBaseMentorDirectory()` + `<StudentMentorsDirectory />`. |

---

## 4. Active Mentorship Hub, Broadcasts & Real-Time Chat (`5` files)

| File | Kind | Purpose & Responsibilities |
| :--- | :--- | :--- |
| [`mentorship/page.tsx`](../src/app/(app)/student/mentorship/page.tsx) | Server Component | **Mentorship Hub Loader (`/student/mentorship`).** Loads all `active` `Mentorship` pairings for the student, merges embedded and standalone `MentorProfile` records, and aggregates per-mentorship `SharedNote`s, `Session` + `MentorSession` histories (revealing meeting links within 15 minutes of start and evaluating 24-hour post-session rating status via `evaluateSessionRatingWindow()` against `Feedback`), and completed/active `Action` tasks. If no active mentorships exist, fetches pending `MentorshipRequest`s and renders a guided empty state. |
| [`mentorship/_components/student-mentorship-hub-view.tsx`](../src/app/(app)/student/mentorship/_components/student-mentorship-hub-view.tsx) | Client Component | **Active Mentorship Workspace.** Features a custom styled mentor switcher dropdown (showing mentor names & avatars), a scrollbar-free tab strip, and 5 tabs: **`overview`**, **`broadcasts`** (`<StudentBroadcastFeed />`), **`sessions`** (**Sessions** tab with completed/scheduled filters, meeting links, attached notes, and the 24-hour post-session star rating modal calling `submitSessionRatingAction()`), **`notes`** (note viewer modal + attachment preview/download links), and **`timeline`** (active/completed mentorship tasks), plus `<TerminateMentorshipModal />`. |
| [`mentorship/_components/student-broadcast-feed.tsx`](../src/app/(app)/student/mentorship/_components/student-broadcast-feed.tsx) | Client Component | **Read-Only Cohort Announcements & Polls Feed.** Loads broadcasts via `fetchBroadcastsAction(mentorId)`, subscribes to Pusher channel `mentor-broadcast-${mentorId}` (`new-broadcast`, `poll-updated`, `poll-closed`, `broadcast-deleted`) with a deduplicated `10s` polling fallback (`areBroadcastListsEqual()`), and renders `<BroadcastPollCard />` for student poll voting. |
| [`mentorship/[mentorId]/chat/page.tsx`](../src/app/(app)/student/mentorship/[mentorId]/chat/page.tsx) | Server Component | **1-on-1 Chat Route (`/student/mentorship/[mentorId]/chat`).** Verifies `access_token` and confirms an `active` `Mentorship` contract exists between the student and `[mentorId]` (redirecting to `/student/mentorship` otherwise). Fetches mentor profile details and the latest 50 `Message` records, then renders `<StudentChatView />`. |
| [`mentorship/[mentorId]/chat/_components/student-chat-view.tsx`](../src/app/(app)/student/mentorship/[mentorId]/chat/_components/student-chat-view.tsx) | Client Component | **Real-Time 1-on-1 Chat Client.** Subscribes to Pusher `private-chat-${mentorshipId}` (`new-message`, `message-edited`, `message-deleted`) with fallback polling (`3.5s` / `12s` reconciled via `mergePolledMessages()`), persists unsent drafts in `localStorage` (`alma_chat_draft_${mentorshipId}`), handles client image compression + `<ChatImageCropModal />`, uploads files via `uploadChatAttachmentAction()`, renders `/api/v1/chat/download` attachment links, and supports time-windowed edit/delete actions (`editMessageAction`, `deleteMessageAction`). |

---

## 5. Alumni Job & Referral Board (`2` files)

| File | Kind | Purpose & Responsibilities |
| :--- | :--- | :--- |
| [`jobs/page.tsx`](../src/app/(app)/student/jobs/page.tsx) | Server Component | **Job Board Loader (`/student/jobs`).** Authenticates via `verifySessionUser()` and loads active `JobPost` opportunities + the student's existing `JobReferralRequest` history via [`src/actions/jobs.ts`](../src/actions/jobs.ts), stripped of private mentor contact emails (Invariant 2). |
| [`jobs/_components/student-jobs-feed.tsx`](../src/app/(app)/student/jobs/_components/student-jobs-feed.tsx) | Client Component | **Interactive Job & Referral Browser.** Filters opportunities by domain, work mode (`remote`/`hybrid`/`onsite`), and tech stack; displays expiry deadlines & referral availability; submits single-per-job referral requests (`note`, optional `resumeUrl`, `portfolioUrl`). |

---

## 6. Student Analytics & Performance (`2` files)

| File | Kind | Purpose & Responsibilities |
| :--- | :--- | :--- |
| [`analytics/page.tsx`](../src/app/(app)/student/analytics/page.tsx) | Server Component | **Analytics Loader (`/student/analytics`).** Verifies `access_token`, fetches the student's `User` name and 12-month task metrics via `fetchStudent12MonthAnalytics(studentId)` (Redis-cached under `analytics:student:${studentId}`), and renders `<StudentAnalyticsView />`. |
| [`analytics/_components/student-analytics-view.tsx`](../src/app/(app)/student/analytics/_components/student-analytics-view.tsx) | Client Component | **Analytics Charts & Reputation View.** Displays Total Reputation Points (`+20/task`), Momentum Score, Mentor Assignments vs. Personal Sub-Tasks counts, a Recharts 12-month `BarChart` (`80%` mentor / `20%` student weighted score), and a custom SVG radial ring isolating Mentor Task Completeness. |

---

## 7. Student Profile & External Links (`3` files)

| File | Kind | Purpose & Responsibilities |
| :--- | :--- | :--- |
| [`profile/page.tsx`](../src/app/(app)/student/profile/page.tsx) | Server Component | **Profile Loader (`/student/profile`).** Fetches `getCachedUser()` and `getCachedStudentProfile()`, merges standalone + embedded `studentProfile` fields serialized cleanly to plain objects via [`src/lib/utils/profile-serialization.ts`](../src/lib/utils/profile-serialization.ts) (preventing Next.js RSC `toJSON` ObjectId errors across `projects`, `experience`, `codingProfiles`, `socialLinks`, and `otherLinks`), loads up to 5 upcoming `Session`s across active mentorships, and renders `<StudentProfileEditor />`. |
| [`profile/_components/student-profile-editor.tsx`](../src/app/(app)/student/profile/_components/student-profile-editor.tsx) | Client Component | **Editable Student Portfolio.** Handles banner and avatar uploads (`<ImageUpload />` + `updateBannerUrl` / `updateAvatarUrl`), inline bio & academic editing (`updateStudentBio`, `updateStudentEducation`), skill tags (`addStudentSkill`, `removeStudentSkill`), project & experience modals (`addStudentProject`, `deleteStudentProject`, `addStudentExperience`, `deleteStudentExperience`), and embeds `<StudentLinksCard />`. |
| [`profile/_components/student-links-card.tsx`](../src/app/(app)/student/profile/_components/student-links-card.tsx) | Client Component | **Coding, Social & Portfolio Links Manager.** Manages the student's LeetCode handle (`updateStudentCodingProfiles`), social profiles such as LinkedIn/GitHub (`addStudentSocialLink`, `removeStudentSocialLink`), and custom links (`addStudentOtherLink`, `removeStudentOtherLink`). |
