# Institutional Officer Portal (`/officer`) — Technical Specification

> **Modules:** Verification, Capacity, Engagement, Governance, Support & Analytics (`M1`, `M2`, `M8`, `M10`, `M11`)  
> **Repository:** `Alumni-Mentorship-and-Career-Network`  
> **Route:** `src/app/(app)/officer/` (`layout.tsx`, `verifications`, `capacity`, `momentum`, `governance`, `reports`, `support`, `profile`)  
> **Access:** Strictly isolated to `alumni_relations_officer` & `placement_officer` via `isOfficerRole()` in [`src/proxy.ts`](../src/proxy.ts) & [`src/lib/officer-context.ts`](../src/lib/officer-context.ts)

---

## 1. Executive Summary & Purpose

The **Institutional Officer Portal** (`/officer`) is a tenant-scoped oversight and governance command center built exclusively for university `alumni_relations_officer` and `placement_officer` roles. System Administrators (`administrator`) are isolated inside `/admin/*` and do not cross into `/officer`.

Core portal guarantees:
1. **Invariant 1 (Capacity Guard):** Real-time monitoring of alumni mentor saturation prevents student over-allocation, with officer emergency pause/resume controls (`MentorCapacity.pauseSource: "officer"`).
2. **Invariant 2 (Contact Shielding) & Institutional Audit:** Credential evidence (`live_face_capture` + ID proofs) stays gated to reviewers, and every approval, rejection, pause, or termination logs a mandatory justification to `AuditEntry` (`audit_entries`).
3. **First-Login Password Rotation (`OfficerForcePasswordGate`):** Newly provisioned officers with `mustChangePassword: true` are gated inside `officer/layout.tsx` until they set a private password.

---

## 2. Core Operational Modules

```mermaid
flowchart TD
    subgraph OfficerPortal["Institutional Officer Portal (/officer)"]
        VQ["1. Verification Queue (/officer/verifications)"]
        CW["2. Capacity Watchdog (/officer/capacity)"]
        MW["3. Momentum & Nudges (/officer/momentum)"]
        GH["4. Governance Hub (/officer/governance)"]
        AT["5. Reports & Audit (/officer/reports)"]
        SP["6. Admin Support (/officer/support)"]
    end

    subgraph DataLayer["Typed Server Actions"]
        Decide["officer.ts: decideVerification / nudgeMentorship / pause"]
        Gov["governance.ts: scheduleTermination / Grievance / OfficerBroadcast"]
        Supp["admin-support.ts: Officer-to-Admin SupportTicket"]
    end

    subgraph Persistence["Authoritative MongoDB Collections"]
        VR[("VerificationRequest + VerificationDocument")]
        MC[("MentorCapacity")]
        G[("Grievance + OfficerBroadcast")]
        AL[("AuditEntry (Immutable) + SupportTicket")]
    end

    VQ --> Decide --> VR
    Decide --> AL
    CW --> Decide --> MC
    MW --> Decide
    GH --> Gov --> G
    SP --> Supp --> AL
```

### 2.1 Verification Review Queue (`verifications/page.tsx`, `verification-queue.tsx`, `document-modal.tsx`)
- **Capabilities:**
  - Tabular list of `pending`, `verified`, and `rejected` alumni verification requests scoped by `institutionId`.
  - Document inspection displaying graduation year, claimed degree, institutional ID proofs, supplementary files, and **`live_face_capture`** live webcam selfie previews in `DocumentModal`.
  - **Mandatory Justification Reason:** Officers must enter a non-empty justification string; approving sets `VerificationRequest.status = "verified"` and unlocks discovery + capacity.

### 2.2 Capacity Watchdog (`capacity/page.tsx`, `capacity-watchdog.tsx`)
- **Capabilities:**
  - Live saturation meter displaying `activeMentees / maxMentees` across alumni mentors.
  - Color-coded workload indicators (Available `< 80%`, Near Capacity `80–99%`, Saturated `100%`, Paused).
  - Officer emergency pause/resume controls recording `pauseSource: "officer"` and `pauseReason` on `MentorCapacity`.

### 2.3 Relationship Momentum & Inactivity Watchdog (`momentum/page.tsx`, `relationship-momentum.tsx`)
- **Capabilities:**
  - Classifies active pairings into `thriving`, `healthy`, `at_risk`, and `stalled` ($\ge 14$ days inactive) via `EngagementSnapshot`.
  - On-demand **Engagement Nudge** dispatched via Resend to both participants with a 7-day cooldown guard (`nudgeIssuedAt`).

### 2.4 Governance Hub, 7-Day Terminations & Grievances (`governance/page.tsx` & `_components/`)
- **`DirectoryManagement`:** Allows officers to schedule **7-day account terminations** (`terminationStatus: "pending_termination"`) with mandatory reason; users view/appeal at `/account-notice`, and expired accounts are cleanly purged (`purgeExpiredUserAccount()`).
- **`GrievancesInbox`:** Triages student/mentor complaints and `termination_appeal` tickets (`open`, `under_review`, `resolved`, `dismissed`) with threaded replies.
- **`OfficerBroadcastsManager`:** Publishes targeted `OfficerBroadcast` institution pop-ups (`alumni`, `mentees`, `both`).

### 2.5 Accredited Program Reports & Audit Trail (`reports/page.tsx`, `audit-reports.tsx`)
- Displays KPIs (Active Mentorships, Completion Rate, Student Satisfaction), chronological `AuditEntry` logs, CSV export, and [`ParticipantProfileModal`](../src/app/(app)/officer/_components/participant-profile-modal.tsx) (which omits direct email/contact info from officer modal payloads while fetching institutional profile details via `getOfficerParticipantProfile`).

### 2.6 Officer-to-Admin Support & Profile (`support/page.tsx`, `profile/page.tsx`)
- **`OfficerSupportView`:** Opens real-time operational `SupportTicket` threads with Platform System Administrators (`private-support-${ticketId}`).
- **`OfficerProfileView`:** Profile management and password rotation modal (`officer-password-modal.tsx`).

---

## 3. Server Actions & Security Architecture

Data mutations are guarded by `getOfficerContext()` (`src/lib/officer-context.ts`) across [`src/actions/officer.ts`](../src/actions/officer.ts), [`src/actions/governance.ts`](../src/actions/governance.ts), and [`src/actions/admin-support.ts`](../src/actions/admin-support.ts):

1. `getOfficerContext()`: Verifies `access_token`, confirms live MongoDB `User` (`!isDeleted`, `!isSuspended`, `!mustChangePassword`), and requires `isOfficerRole(user.role)` (`alumni_relations_officer` or `placement_officer` — never `administrator`).
2. `getTenantUserFilter(institutionId)`: Enforces tenant scoping across institutional queries (`INST-001` / institutional alias).
3. `decideVerification()`, `toggleMentorAcceptance()`, `sendNudgeEmailAction()`: Validate non-empty justification reasons, acquire Redis mutex locks where modifying capacity, append immutable `AuditEntry` records, and invalidate `officer:dashboard:${institutionId}` caches.

---

## 4. Multi-Tenant & Privacy Compliance

- **Tenant Isolation:** Every query explicitly enforces `institutionId: officer.institutionId`. Cross-tenant data inspection is impossible.
- **Invariant 2 Compliance:** Student-facing endpoints and `ParticipantProfileModal` shield personal phone numbers and home addresses; verification files & `live_face_capture` photos remain restricted to Officer credential review (`getVerificationRequests`). *(Note: [`getGovernanceDirectoryData()`](../src/actions/governance.ts) displays institutional user directory emails specifically to authorized institution officers for termination notice administration.)*
