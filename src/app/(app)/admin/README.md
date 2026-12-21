# Alma System Administration Portal (`src/app/(app)/admin/`)

The `src/app/(app)/admin/` route group implements the authenticated **System Administration Portal** in Next.js App Router. It serves as the platform's lean, privilege-separated **officer lifecycle, support escalation, dependency health, and security** plane.

---

## Table of Contents

- [Why the Admin Portal Is Required](#why-the-admin-portal-is-required)
- [System Design & Scope Boundaries](#system-design--scope-boundaries)
- [Access Control & Mandatory 2FA](#access-control--mandatory-2fa)
- [Directory Structure](#directory-structure)
- [Routes & Responsibilities](#routes--responsibilities)
- [Server Actions & API Endpoints](#server-actions--api-endpoints)
- [Security Invariants & Operational Rules](#security-invariants--operational-rules)

---

## Why the Admin Portal Is Required

In a multi-tenant institutional mentorship platform like Alma, **program governance** and **platform operations** have fundamentally different risk profiles and blast radii. Combining them into a single role violates least-privilege principles.

The Admin Portal is required to:

1. **Enforce Separation of Duties (Platform Ops vs. Program Governance):**
   - **Institutional Officers** (`/officer/*`) manage student/alumni workflows: degree & live-face verification, capacity watchdogs, mentorship momentum, grievances, and program analytics.
   - **System Administrators** (`/admin/*`) manage *who* is allowed to act as an Officer, inspect upstream dependency health (MongoDB, Upstash Redis, Resend, Cloudinary, ML service), review system/audit logs, and resolve officer support escalations—without interfering in student–mentor matching.
2. **Prevent Uncontrolled Privilege Escalation:**
   - Officer accounts (`alumni_relations_officer`, `placement_officer`) cannot self-register publicly. They must be explicitly provisioned, password-rotated, suspended, or session-revoked by a System Administrator.
   - Administrator accounts themselves are **not** creatable via the web UI; they are provisioned out-of-band via `scripts/seed-admin.ts` so a compromised browser session can never mint new root administrators.
3. **Diagnose Partial Dependency Failures:**
   - While full server/database outages must be monitored externally (e.g., Render/Vercel uptime checks), production issues are frequently *partial* (e.g., Resend quota exceeded, Redis unreachable, Cloudinary error, or ML service down). `/admin/health` and `/admin/logs` surface which upstream dependency failed without exposing internal secrets.
4. **Maintain Compliance & Immutable Auditability:**
   - Every sensitive administrative action (officer provisioning, password reset, suspension, session revocation, 2FA changes) is recorded in both `AuditLog` and `SystemLog`.

---

## System Design & Scope Boundaries

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                        Alma Platform Planes                             │
├──────────────────────────────┬──────────────────────────────────────────┤
│   System Admin (/admin/*)    │   Institutional Officer (/officer/*)     │
│   Role: administrator        │   Roles: alumni_relations_officer,       │
│                              │          placement_officer               │
├──────────────────────────────┼──────────────────────────────────────────┤
│ • Officer account lifecycle  │ • Alumni degree & live-face verification │
│ • Upstream dependency health │ • Mentor capacity watchdog               │
│ • System & Audit logs        │ • Mentorship momentum & nudges           │
│ • Officer support escalations│ • Student/mentor grievances & reports    │
│ • Mandatory 2FA & security   │ • Institutional programme analytics      │
└──────────────────────────────┴──────────────────────────────────────────┘
```

> **Architectural Note:** In-app `p95`/`p99` APM, billing meters, and static alert pages are intentionally omitted from `/admin/*`; infrastructure-level uptime and tail-latency telemetry belong in external observability tools (e.g., hosting platform metrics, Sentry, or Grafana) rather than inside the same Next.js process.

---

## Access Control & Mandatory 2FA

Implemented in [`layout.tsx`](layout.tsx) (`force-dynamic` Server Component), [`src/lib/admin-context.ts`](../../../lib/admin-context.ts), [`src/lib/admin-auth.ts`](../../../lib/admin-auth.ts), and [`src/proxy.ts`](../../../proxy.ts):

1. **JWT Session & Role Gate:** `getAdminContext()` verifies the `access_token` `HttpOnly` cookie and enforces `isAdminRole(role)` (`administrator` / `admin`). Non-admin roles are redirected to `/dashboard`; unauthenticated requests redirect to `/login`.
2. **Mandatory Second-Factor Authentication:** Signing in as an `administrator` via `/api/v1/auth/login` never issues a session directly—it issues a short-lived 2FA challenge (`issueAdmin2faChallengeResponse`) requiring either:
   - An enrolled **TOTP Authenticator** code (`twoFactorEnabled && twoFactorSecret`), or
   - A 6-digit **Email OTP** delivered via Resend (fallback when TOTP is not yet enrolled).
3. **Out-of-Band Provisioning:** Administrator accounts are seeded/updated exclusively via CLI (`scripts/seed-admin.ts`), never via public registration or Admin UI forms.

---

## Directory Structure

```text
src/app/(app)/admin/
├── README.md                                  # Admin portal architecture & operational guide
├── layout.tsx                                 # Admin auth gate, unread support count & AdminHeader
├── page.tsx                                   # System Administration Overview entry
├── officers/
│   └── page.tsx                               # Institutional Officer provisioning & lifecycle
├── support/
│   └── page.tsx                               # Officer support tickets & escalations
├── health/
│   └── page.tsx                               # Live service probes, MongoDB stats & runtime
├── logs/
│   └── page.tsx                               # 30-day SystemLog, AuditLog & collection storage
├── security/
│   └── page.tsx                               # TOTP 2FA enrollment & admin password rotation
└── _components/
    ├── admin-header.tsx                       # Direct 6-item nav, mobile drawer & Escape close
    ├── admin-overview-view.tsx                # Overview KPIs, service probes, runtime & recent logs
    ├── admin-officers-view.tsx                # Officer creation, one-time credentials & suspension
    ├── admin-support-view.tsx                 # Support ticket triage & replies
    ├── admin-health-view.tsx                  # Dependency health diagnostics
    ├── admin-logs-view.tsx                    # Searchable system/audit log viewer
    └── admin-security-view.tsx                # TOTP QR setup & password update form
```

---

## Routes & Responsibilities

### `/admin` (Overview)
- **Purpose:** Single-pane operational command center (`admin-overview-view.tsx`).
- **Displays:**
  - Officer access summary (Total, Active, First-login password pending, Suspended) with direct drill-down links to `/admin/officers` and `/admin/health`.
  - Live infrastructure probes (`MongoDB`, `Upstash Redis`, `ML Service`, `Resend`, `Cloudinary`, `Pusher`, `Grafana Cloud Loki`) with a **Live diagnostics →** link to `/admin/health`.
  - Node.js runtime snapshot (version, uptime, RSS, heap used) and the latest operational `SystemLog` events with a **View all logs →** link to `/admin/logs`.
  - Reminder banner if TOTP 2FA is not yet enrolled.

### `/admin/officers`
- **Purpose:** Full lifecycle management for `alumni_relations_officer` and `placement_officer` accounts.
- **Capabilities:** Provision new officers with auto-generated strong temporary passwords (`mustChangePassword: true`), dispatch onboarding emails via Resend, reset officer passwords, suspend/restore access, and revoke active `AuthRefreshToken` sessions.

### `/admin/support`
- **Purpose:** Real-time operational chat between institutional officers and System Administration, featuring keyword search across subjects/officers, status filtering, and unread badge counts surfaced in `AdminHeader`.

### `/admin/health` & `/admin/logs`
- **Purpose:** Upstream dependency diagnostics (`/admin/health`, including live MongoDB stats, Render runtime metadata, and Grafana Cloud Loki readiness) and filterable 30-day `SystemLog` / `AuditLog` / collection storage inspection (`/admin/logs`).
- **Logging & Export Features:** `/admin/logs` displays the live **Grafana Cloud Loki** connection status, provides a **Send Test Log** verification button, and supports one-click **Export CSV** and **Export JSON** for incident post-mortems and cold archival.

### `/admin/security`
- **Purpose:** Self-service security hardening for the signed-in administrator: enroll/disable TOTP authenticator 2FA (`otplib`) and rotate the administrator password.

---

## Server Actions & API Endpoints

- [`src/actions/admin.ts`](../../../actions/admin.ts): `getAdminOverviewData`, `getAdminOfficersData`, `provisionOfficerAccount`, `resetOfficerPassword`, `toggleOfficerSuspension`, `revokeOfficerSessions`, `getAdminSecurityData`, `beginAdminTotpEnrollment`, `confirmAdminTotpEnrollment`, `disableAdminTotp`, `updateAdminPassword`.
- [`src/actions/admin-telemetry.ts`](../../../actions/admin-telemetry.ts): Health probes, system/audit log queries, and `testGrafanaLokiAction`.
- [`src/actions/admin-support.ts`](../../../actions/admin-support.ts): Officer support ticket queries and responses.
- [`src/lib/loki-logger.ts`](../../../lib/loki-logger.ts) & [`src/lib/models/SystemLog.ts`](../../../lib/models/SystemLog.ts): Emits structured JSON to `stdout`/`stderr`, forwards logs non-blockingly to **Grafana Cloud Loki** (`GRAFANA_LOKI_URL`, `GRAFANA_LOKI_USER`, `GRAFANA_LOKI_API_KEY`), and writes best-effort 30-day TTL records to MongoDB `system_logs`.
- [`src/app/api/admin/health/route.ts`](../../api/admin/health/route.ts): Authenticated health-check endpoint.

---

## Security Invariants & Operational Rules

1. **No UI-Based Admin Creation:** Peer administrator accounts are never created through `/admin/*` forms; use `scripts/seed-admin.ts` with controlled database access.
2. **Immediate Session Revocation:** Suspending an officer or revoking their sessions immediately invalidates all active `AuthRefreshToken` records for that user.
3. **Strong Password Enforcement:** All administrator and officer password resets enforce `validatePasswordStrength()` and `bcrypt` cost factor `12`.
4. **Audit Trail Completeness:** Every mutating admin action writes both a compliance `AuditLog` entry and an operational `SystemLog` entry.
