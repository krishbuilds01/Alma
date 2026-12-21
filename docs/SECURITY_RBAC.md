# Alma Security & RBAC Architecture (`docs/SECURITY_RBAC.md`)

This document describes Alma's authentication, session lifecycle, Role-Based Access Control (RBAC), relationship/tenant authorization, CSRF & rate-limiting protections, privacy invariants, and **every external and internal module used** across the stack.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Modules & Packages Used](#modules--packages-used)
  - [External NPM Packages & Built-in Modules](#external-npm-packages--built-in-modules)
  - [Internal Security & RBAC Modules](#internal-security--rbac-modules)
- [Authentication & Token Lifecycle](#authentication--token-lifecycle)
  - [1. Password & Passwordless OTP Authentication](#1-password--passwordless-otp-authentication)
  - [2. JWT Access Tokens & Rotating Refresh Token Families](#2-jwt-access-tokens--rotating-refresh-token-families)
  - [3. Administrator TOTP Two-Factor Authentication](#3-administrator-totp-two-factor-authentication)
- [RBAC Model & Enforcement Layers](#rbac-model--enforcement-layers)
  - [Canonical Roles & Helpers](#canonical-roles--helpers)
  - [Layer 1 — Edge Request Proxy (`src/proxy.ts`)](#layer-1--edge-request-proxy-srcproxyts)
  - [Layer 2 — App Router Layout Gatekeepers](#layer-2--app-router-layout-gatekeepers)
  - [Layer 3 — API Route Handlers & Authorization Helpers](#layer-3--api-route-handlers--authorization-helpers)
  - [Layer 4 — Server Actions & Resource/Relationship Scoping](#layer-4--server-actions--resourcerelationship-scoping)
- [CSRF, Origin Checks & Rate Limiting](#csrf-origin-checks--rate-limiting)
- [Multi-Tenancy, Privacy & Concurrency Invariants](#multi-tenancy-privacy--concurrency-invariants)
- [Audit Logging & Governance](#audit-logging--governance)
- [Environment Configuration & Fail-Fast Guards](#environment-configuration--fail-fast-guards)

---

## Architecture Overview

```mermaid
flowchart TD
    Req["Incoming HTTP Request / Server Action"] --> MW["Layer 1: Next.js 16 Proxy Guard\n(src/proxy.ts + token-verify.ts via jose)"]
    MW -- "Invalid/Expired Cookie or Cross-Portal Route" --> Clean["Redirect /login + Clear All Auth Cookies"]
    MW -- "Valid JWT + Role Matches Portal Prefix" --> Portal["Layer 2: Portal Layout Guard\n(student, mentor, officer, admin layouts)"]
    MW -- "/api/* Route" --> API["Layer 3: Route Handler Security\n(requireAuthenticatedDbUser / authorize / Zod .strict() / RateLimit)"]
    Portal --> SA["Layer 4: Server Actions & Resource Scoping\n(src/actions/* + MongoDB + Redis Lock)"]
    API --> SA
    SA --> DB[("MongoDB 7+\nUser, AuthRefreshToken, Mentorship, AuditEntry")]
    API --> Redis[("Upstash Redis\nOTP, Rate Limits, Distributed Lock")]
```

---

## Modules & Packages Used

### External NPM Packages & Built-in Modules

Exact versions from [`package.json`](../package.json):

| Module / Package | Version | Where Used | Security / RBAC Responsibility |
|---|---|---|---|
| `jose` | `^6.2.13` | `src/lib/app-tokens.ts`, `src/lib/token-verify.ts` | Signs HS256 JWT `access_token` (`SignJWT`) and verifies tokens (`jwtVerify`) using Web Crypto across Edge Middleware, Server Components, and Route Handlers |
| `better-auth` | `^1.7.14` | `src/lib/auth.ts`, `src/app/api/auth/[...all]/route.ts`, `src/app/api/v1/auth/session`, `verify-email`, `verify-totp` | Core auth engine providing `emailOTP` (6-digit hashed OTP, 300s expiry, max 3 attempts) and `twoFactor` (6-digit TOTP, 30s period) plugins |
| `@better-auth/mongo-adapter` | `^1.7.14` | `src/lib/auth.ts` | Connects Better Auth user/session/verification persistence to MongoDB via `MongoClient` |
| `bcryptjs` | `^3.0.3` | `src/app/api/v1/auth/login`, `register`, `reset-password`, `src/actions/officer.ts` | Hashes passwords (`bcrypt.hash` with 10 salt rounds) and compares credentials (`bcrypt.compare`) |
| `node:crypto` | Node built-in | `src/lib/app-tokens.ts`, `src/lib/auth-security.ts` | Cryptographically random token generation (`randomBytes`), SHA-256 refresh token hashing (`createHash("sha256")`), and constant-time CSRF comparison (`timingSafeEqual`) |
| `@upstash/redis` | `^1.41.0` | `src/lib/redis.ts` | Serverless HTTP Redis for ephemeral OTPs, atomic `INCR`/`EXPIRE` rate limiting, and `SET NX EX` + Lua CAS distributed mentor capacity locks (with circuit breaker & in-memory fallback) |
| `mongoose` & `mongodb` | `^9.11.4` / `^7.7.0` | `src/lib/models/Auth.ts`, `User.ts`, `Analytics.ts`, `Mentorship.ts`, `MentorSession.ts` | Durable auth models (`AuthRefreshToken`, `AuthRateLimit`, `AuthEmailOtp`), RBAC `User.role` & `institutionId`, TTL indexes, soft-delete hooks, and `AuditEntry`/`AuditLog` |
| `zod` | `^4.6.7` | `src/lib/config.ts`, `src/app/api/v1/auth/*`, `src/app/api/sessions`, `src/app/api/v1/mentorships/*` | Enforces `.strict()` JSON payload schemas on API mutations and fatal startup validation of thresholds & environment variables |
| `resend` | `^6.35.0` | `src/lib/auth.ts`, `src/app/api/v1/auth/send-otp/route.ts`, `src/actions/officer.ts` | Delivers transactional OTP emails, administrator sign-in codes, verification notices, and stalled-mentorship nudges |
| `pusher` | `^5.3.4` | `src/app/api/pusher/auth/route.ts`, `src/lib/pusher-server.ts` | Authorizes private WebSocket chat subscriptions (`pusher.authorizeChannel`) strictly for verified active `Mentorship` participants |
| `cloudinary` | `^2.11.0` | `src/app/api/v1/chat/download/route.ts`, `src/lib/cloudinary.ts` | Generates server-signed private download URLs (`cloudinary.utils.private_download_url`) behind JWT auth |
| `otplib` | `^13.5.0` | `package.json` | Used directly via `verifySync()` in [`src/lib/admin-auth.ts`](../src/lib/admin-auth.ts) for Administrator TOTP verification (`admin-verify-2fa`), alongside Better Auth's `twoFactor` plugin (`src/lib/auth.ts`) and `/api/v1/auth/verify-totp` |

### Internal Security & RBAC Modules

| File | Primary Exports / Symbols | Responsibility |
|---|---|---|
| [`src/proxy.ts`](../src/proxy.ts) | `proxy`, `config` | Edge/proxy route protection, public marketing fast-path, strict 4-portal isolation, `/account-notice` access, and invalid-cookie purge |
| [`src/lib/token-verify.ts`](../src/lib/token-verify.ts) | `verifyAccessToken`, `clearResponseAuthCookies`, `redirectToLoginWithCleanCookies`, `isAdminRole`, `isMentorRole`, `isOfficerRole`, `isStudentRole`, `getRoleDashboard` | Edge/Node-safe JWT verification (`jose`) with 60s in-memory cache (`2000` cap), cookie cleanup (`admin_2fa_challenge` + `__Secure-*` variants), and portal routing helpers |
| [`src/lib/app-tokens.ts`](../src/lib/app-tokens.ts) | `signAccessToken`, `generateRefreshToken`, `rotateRefreshToken`, `issueTokens`, `revokeRefresh`, `requireAuthenticatedDbUser`, `signAdmin2faChallengeToken`, `verifyAdmin2faChallengeToken`, `getUserById` | Issues 7-day HS256 JWTs, manages 30-day SHA-256 refresh families with replay revocation, validates live DB account state (`!isDeleted && !isSuspended && terminationStatus !== "pending_termination"`), and signs 5-minute Admin 2FA challenge cookies |
| [`src/lib/admin-auth.ts`](../src/lib/admin-auth.ts) | `issueAdmin2faChallengeResponse`, `verifyAdmin2faCode` | Issues and verifies mandatory Admin 2FA challenges using enrolled `otplib` TOTP (`verifySync`) or 6-digit Resend Email OTP (`AuthEmailOtp` / Redis `admin-2fa`) |
| [`src/lib/admin-context.ts`](../src/lib/admin-context.ts) & [`src/lib/officer-context.ts`](../src/lib/officer-context.ts) | `getAdminContext`, `getOfficerContext` | Server Action guards enforcing strict `isAdminRole` (for `/admin/*`) and `isOfficerRole` + `!mustChangePassword` + `institutionId` tenant scoping (for `/officer/*`) |
| [`src/lib/auth.ts`](../src/lib/auth.ts) | `getAuth`, `db` | Better Auth singleton configured with MongoDB adapter, `emailOTP`, `twoFactor`, trusted origins, and `DEFAULT_USER_ROLE` creation hook |
| [`src/lib/auth-security.ts`](../src/lib/auth-security.ts) | `csrfToken`, `checkRequest`, `checkOrigin`, `checkOriginIfPresent`, `currentUser`, `requireRole`, `checkRateLimit`, `resetRateLimit`, `rateLimit` | Origin/Referer verification (`checkOrigin` & non-blocking `checkOriginIfPresent`), timing-safe double-submit CSRF checks, `requireRole()`, and Redis-first / Mongo-fallback rate limiting |
| [`src/lib/authorization.ts`](../src/lib/authorization.ts) | `authorize` | Fine-grained guard checking authentication (`401`), `terminationStatus`, `roles`, `institutionId` (`administrator`/`admin` cross-tenant allowed), `ownerId`, and `relationshipUserIds` (`403`) |
| [`src/lib/redis.ts`](../src/lib/redis.ts) | `storeRedisOtp`, `verifyRedisOtp`, `deleteRedisOtp`, `checkRedisRateLimit`, `resetRedisRateLimit`, `acquireMentorLock`, `releaseMentorLock` | Ephemeral OTP store (max 5 attempts), sliding rate-limit counters, and mentor capacity mutex with `1200ms` default `REDIS_NETWORK_TIMEOUT_MS`, `2`-failure trip threshold, & `300s` circuit breaker |
| [`src/lib/config.ts`](../src/lib/config.ts) | `validateConfig`, `config` | Zod `.strict()` startup validation enforcing positive integer thresholds (`MAX_MENTEES_PER_MENTOR`, `MAX_MENTORS_PER_STUDENT`, `MAX_PENDING_REQUESTS_PER_STUDENT`) |
| [`src/lib/models/Auth.ts`](../src/lib/models/Auth.ts) | `AuthRefreshToken`, `AuthRateLimit`, `AuthEmailOtp` | Mongoose schemas with automatic TTL expiration (`expires: 0`) for refresh families, rate-limit buckets, and OTP fallbacks |
| [`src/lib/session-service.ts`](../src/lib/session-service.ts) | `validateMeetingLink`, `serializeSession`, `generate5MinSlots` | Video host allow-list, 15-minute pre-session meeting link redaction for mentees, and atomic 5-minute slot conflict prevention |

---

## Authentication & Token Lifecycle

### 1. Password & Passwordless OTP Authentication
- **Registration (`POST /api/v1/auth/register`):** Accepts `application/json` or `multipart/form-data`, restricts self-signup roles to `student` or `alumni` (default `student`), hashes passwords using `bcryptjs`, defaults `institutionId` (e.g., `INST-001`), uploads alumni proof files + optional live webcam selfie (`idProof`, `extraDocument`, `faceCapture` -> `VerificationDocument` with `live_face_capture`) to create `VerificationRequest` records, and issues `access_token` + `refresh_token` cookies. *(Institutional officers are provisioned separately by System Administrators with temporary passwords and `mustChangePassword: true`.)*
- **Email/Password Login (`POST /api/v1/auth/login`):** Enforces `checkOriginIfPresent`, IP `rateLimit(20, 60)` + email `checkRateLimit` prior to DB lookup, rejects suspended accounts (`user.isSuspended -> 403`), evaluates expired 7-day governance termination (`evaluateUserTerminationOnLogin`), verifies hash via `bcrypt.compare`, and either triggers Admin 2FA (`isAdminRole`) or sets `HttpOnly`, `SameSite=Lax` session cookies (`Secure` on HTTPS/production). Wrapped with `withRouteLatency` + `recordAuthEvent`.
- **Email OTP Flow (`send-otp`, `verify-otp`, `login-otp`, `reset-password`, `verify-email`):**
  - `POST /api/v1/auth/send-otp` generates a 6-digit OTP, stores it in Upstash Redis (`otp:{purpose}:{email}`, TTL `REDIS_OTP_TTL_SECONDS`, default `600s`) with MongoDB `AuthEmailOtp` fallback, and emails it via `Resend`.
  - `verifyRedisOtp()` enforces a 5-attempt lockout before deleting the OTP on success or exhaustion.
  - `POST /api/v1/auth/verify-email` delegates to Better Auth's `verifyEmailOTP` protected by `rateLimit` and `checkOrigin`.

### 2. JWT Access Tokens, Rotating Refresh Families & Clean Session Termination
- **Access Token (`access_token`):** Signed in `src/lib/app-tokens.ts` (`signAccessToken`) using `jose`'s `SignJWT` (`HS256`, secret `BETTER_AUTH_SECRET`, issuer `BETTER_AUTH_URL || "alma-network"`, audience `"alumni-api"`, claims `sub`, `email`, `role`). Expiration is configured to **7 days** (`604,800` seconds).
- **Refresh Token (`refresh_token`):** 48 random bytes (`base64url`) stored only as a **SHA-256 hash** (`digest()`) in `AuthRefreshToken` with a **30-day** TTL (`expiresAt`) and a shared `family` identifier.
- **Rotation & Replay Detection (`POST /api/v1/auth/refresh` -> `rotateRefreshToken`):**
  1. Revokes the presented refresh token (`revokedAt = new Date()`) and issues a new token in the same `family`.
  2. **Replay Attack Guard:** If a previously revoked token is presented again (`record.revokedAt` is set), `rotateRefreshToken()` immediately revokes **every token in that `family`** (`AuthRefreshToken.updateMany({ family }, { $set: { revokedAt } })`) and returns `null` (`401`), clearing response cookies.
- **Logout & Session Reset (`POST`/`GET /api/v1/auth/logout`, `GET /api/v1/auth/clear-session`):**
  - Bounds refresh-token and Better Auth session revocation (`1200ms` timeout) so external outages never hang logout.
  - Clears all session cookies (`access_token`, `refresh_token`, `better-auth.session_token`, `better-auth.session_data`, `better-auth.two_factor`, `__Secure-better-auth.*`, `csrf_token`, `admin_2fa_challenge`) via `clearResponseAuthCookies()`, breaking stale/corrupt-cookie redirect loops (`303` redirect on form/GET calls, `200` JSON on XHR `POST`).

### 3. Mandatory Administrator Two-Factor Authentication (2FA)
- **Primary Admin Sign-In (`POST /api/v1/auth/login` -> `issueAdmin2faChallengeResponse`):** Any user with `isAdminRole(user.role)` never receives `access_token` / `refresh_token` on password login. Instead, the server sets a 5-minute `HttpOnly` signed JWT cookie (`admin_2fa_challenge`, audience `"admin-2fa-challenge"`) and responds `{ requiresAdmin2fa: true, method: "totp" | "email_otp" }`. If TOTP is not enrolled, a 6-digit single-use security code is sent via Resend (`purpose: "admin-2fa"`, 5-minute TTL).
- **Second-Factor Verification (`POST /api/v1/auth/admin-verify-2fa`):** Validates the `admin_2fa_challenge` cookie and rate-limits by IP (`15/min`) and challenge email (`5/2min`). Verifies either an `otplib` TOTP token (`verifySync`, `epochTolerance: 30`) or the 6-digit Email OTP (`action: "verify"` | `"resend"`), updates `lastLoginAt`, logs `ADMIN_2FA_LOGIN_VERIFIED` + `AUTH_LOGIN_SUCCEEDED` to `system_logs`, clears `admin_2fa_challenge`, and issues full `access_token` + `refresh_token` cookies.
- **Better Auth Legacy Endpoints (`POST /api/v1/auth/verify-totp` & `POST /api/v1/auth/session`):** `verify-totp` verifies via `getAuth().api.verifyTOTP`; `/session` enforces `if (["administrator", "admin"].includes(user.role || "") && !user.twoFactorEnabled)` (`403`).

---

## RBAC Model & Enforcement Layers

### Canonical Roles & Portal Isolation
Defined in [`src/lib/models/User.ts`](../src/lib/models/User.ts) (`UserRole`) and categorized in [`src/lib/token-verify.ts`](../src/lib/token-verify.ts):

| Portal Category | Database `User.role` / Accepted Values | Helper in `token-verify.ts` | Default Workspace (`getRoleDashboard`) |
|---|---|---|---|
| **Student (Mentee)** | `student` (default) | `isStudentRole(role)` | `/student/dashboard` |
| **Alumni (Mentor)** | `alumni`, `alumni_mentor` *(plus `"mentor"` in helpers)* | `isMentorRole(role)` | `/mentor/dashboard` |
| **Institutional Officer** | `alumni_relations_officer`, `placement_officer` | `isOfficerRole(role)` | `/officer` |
| **System Administrator** | `administrator` *(plus `"admin"` in helpers)* | `isAdminRole(role)` | `/admin` |

### Layer 1 — Edge Request Proxy (`src/proxy.ts`)
- **Public Marketing Fast-Path:** Static routes (`/`, `/community`, `/connect`, `/discover`, `/features`, `/how-it-works`, `/journey`, `/journey/*`, `/measure`, `/resources`) and crawler metadata (`/.well-known/*`, `/robots.txt`, `/sitemap.xml`, `/manifest.*`) bypass JWT verification completely.
- **Public Auth Routes:** `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-otp` purge stale/corrupt cookies via `clearResponseAuthCookies` when invalid, and defer authenticated redirects to `(auth)/layout.tsx` after live MongoDB user validation (preventing deleted-user bounce loops).
- **Strict 4-Portal Isolation (Zero Cross-Portal Redirects):**
  - Missing, expired, or corrupt `access_token` on any protected route triggers `redirectToLoginWithCleanCookies(request, pathname)`.
  - `/dashboard` dispatches to `getRoleDashboard(role)`.
  - `/account-notice` is reachable by any authenticated user with a recognized role (supporting 7-day `pending_termination` notice & appeal submission).
  - `/profile/*` and `/analytics`, `/mentors`, `/mentorship` (plus `/student/*`) require `isStudentRole(role)` (`profile/*` allows any authenticated role).
  - `/mentor/*` requires `isMentorRole(role)`; `/officer/*` requires `isOfficerRole(role)`; `/admin/*` requires `isAdminRole(role)`.
  - **Violation Rule:** Visiting any portal prefix outside the caller's role (including `administrator` visiting `/officer/*` or `/student/*`) clears all auth cookies and redirects to `/login` (`redirectToLoginWithCleanCookies`) rather than cross-redirecting portals.
- **API Guard (`/api/*`):** Skips `/api/v1/auth/*` and `/api/auth/*`; for other `/api/*` routes, validates any present `access_token` cookie and returns `401` with purged cookies if corrupt, delegating granular DB + role authorization to the handler.

### Layer 2 — App Router Layout Gatekeepers
Even after Edge Proxy checks, Server Component layouts re-verify `access_token` and live MongoDB user status (`verifySessionUser()` in [`src/lib/dal.ts`](../src/lib/dal.ts)):
- [`src/app/(app)/student/layout.tsx`](../src/app/%28app%29/student/layout.tsx): Rejects missing/deleted/suspended/non-student sessions via `/api/v1/auth/clear-session` and routes `pending_termination` accounts to `/account-notice`.
- [`src/app/(app)/mentor/layout.tsx`](../src/app/%28app%29/mentor/layout.tsx): Strictly enforces `isMentorRole` (blocking students, officers, and administrators), evaluates `pending_termination -> /account-notice`, and locks unverified/rejected mentors inside `MentorVerificationPending`.
- [`src/app/(app)/officer/layout.tsx`](../src/app/%28app%29/officer/layout.tsx): Strictly enforces `isOfficerRole` (excluding administrators), forces first-time password rotation via `OfficerForcePasswordGate` when `mustChangePassword === true`, and loads institution-scoped verification, inactivity, grievance, and support counters.
- [`src/app/(app)/admin/layout.tsx`](../src/app/%28app%29/admin/layout.tsx): Strictly enforces `isAdminRole` (redirecting non-admins via `/api/v1/auth/clear-session?next=%2Fadmin`), counts open alerts and unread officer support tickets, and blocks officers, mentors, and students.

### Layer 3 — API Route Handlers & Authorization Helpers
- **`requireAuthenticatedDbUser(request)` (`src/lib/app-tokens.ts`):** Verifies JWT + fetches live MongoDB `User` record, rejecting `isDeleted === true`, `isSuspended === true`, or `terminationStatus === "pending_termination"` while preserving `503` error propagation on DB outages.
- **`requireRole(request, roles)` & `authorize(request, ...)`:** Enforce role membership, `terminationStatus`, `institutionId` scoping (bypassed only for `administrator`/`admin`), `ownerId`, and `relationshipUserIds`.
- **Route-Specific RBAC Enforcement:**
  - `GET /api/admin/health`: Strictly restricted to `isAdminRole(dbAuth.role)`.
  - `GET /api/mentor/mentees`, `POST /api/sessions`, `PATCH /api/sessions/[id]/cancel`: Require `isMentorRole(dbAuth.role)` plus `isVerified && verificationStatus === "verified"`, and ownership checks on cancel (`session.mentorId === dbAuth.userId`). *(Note: `GET /api/sessions` serves both verified mentors and active student mentees via `isStudentRole` / `isMentorRole`.)*
  - `GET /api/v1/mentors/discovery`, `POST /api/v1/mentorships/recommendations`, `POST /api/v1/mentorships/request`: Restricted to `isStudentRole`.
  - `POST /api/v1/mentorships/accept`: Restricted to `isMentorRole` + verified status + `String(mentorshipRequest.mentorId) === mentorId`.
  - `POST /api/pusher/auth`: Authorizes `private-admin-ops` (`isAdminRole`), `private-support-<ticketId>` (`isAdminRole` or owning `isOfficerRole`), and `private-chat-<mentorshipId>` (active bilateral `studentId`/`mentorId` matching `isStudentRole`/`isMentorRole`).
  - `GET /api/v1/chat/download` & `GET /api/v1/me`: Require valid `access_token` JWT (`401` otherwise, with cookie cleanup on `/me` failure).

### Layer 4 — Server Actions & Resource/Relationship Scoping
- [`src/actions/admin.ts`](../src/actions/admin.ts), [`admin-telemetry.ts`](../src/actions/admin-telemetry.ts), [`admin-performance.ts`](../src/actions/admin-performance.ts): Guarded by `getAdminContext()` (strict `isAdminRole`, never officers).
- [`src/actions/admin-support.ts`](../src/actions/admin-support.ts): Splits officer ticket creation/reply actions (`getOfficerContext()`) from admin triage, alert acknowledgment, maintenance banner, and quota settings (`getAdminContext()`).
- [`src/actions/officer.ts`](../src/actions/officer.ts) & [`src/actions/governance.ts`](../src/actions/governance.ts): Guarded by `getOfficerContext()` + `getTenantUserFilter(institutionId)` for directory/verification/health actions, while `submitTerminationAppealAction`, grievance submission, and broadcast acknowledgements authenticate active students/mentors via `verifySessionUser()`.
- [`src/actions/jobs.ts`](../src/actions/jobs.ts): Restricts posting and referral triage (`refer`/`decline`) to verified mentors; restricts job browsing and referral applications to students within matching `institutionId`.
- [`src/actions/mentorship.ts`](../src/actions/mentorship.ts), [`feedback.ts`](../src/actions/feedback.ts), [`chat.ts`](../src/actions/chat.ts), [`broadcast.ts`](../src/actions/broadcast.ts), [`tasks.ts`](../src/actions/tasks.ts): Enforce `verifySessionUser()`, role boundaries, mentorship contract ownership, 24-hour session rating windows, and `CHAT_MESSAGE_EDIT_WINDOW_MINUTES` (default 15 min).

---

## CSRF, Origin Checks & Rate Limiting

Implemented in [`src/lib/auth-security.ts`](../src/lib/auth-security.ts) and [`src/lib/redis.ts`](../src/lib/redis.ts):

- **Origin / Referer Allow-List (`checkOrigin` & `checkOriginIfPresent`):** Mutating methods (`POST`, `PUT`, `PATCH`, `DELETE`) verify `Origin` or `Referer` against `AUTH_TRUSTED_ORIGINS`, `BETTER_AUTH_URL`, `PRODUCTION_APP_URL`, and trusted forwarded request origins. Auth and REST endpoints use `checkOriginIfPresent()` to permit non-browser API clients without an `Origin` header while enforcing origin checks on browser requests; `verify-totp` and `verify-email` enforce strict `checkOrigin()`.
- **Double-Submit CSRF Cookie (`checkCsrf` & `GET /api/v1/me`):**
  - `GET /api/v1/me` generates a 32-byte `base64url` token via `csrfToken()`, sets a non-`HttpOnly` `csrf_token` cookie (`SameSite=Lax`), and returns the `X-CSRF-Token` response header.
  - `checkCsrf()` compares the `csrf_token` cookie against the `x-csrf-token` request header using Node's constant-time `timingSafeEqual` (enforced by `checkRequest` / `requireRole`).
- **Two-Tier Rate Limiting (`checkRateLimit` & `rateLimit`):**
  1. Primary: Upstash Redis `INCR` + `EXPIRE` (`ratelimit:{key}`) with `1200ms` default timeout (`REDIS_NETWORK_TIMEOUT_MS`) and automatic in-memory fallback if Redis fails (`AUTH_RATE_LIMIT_MAX_ATTEMPTS=5` per `AUTH_RATE_LIMIT_WINDOW_SECONDS=120` by default).
  2. Fallback: MongoDB `AuthRateLimit` collection with TTL `resetAt` index.
  3. Applied to `/api/v1/auth/login`, `login-otp`, `register`, `send-otp`, `reset-password`, `verify-email`, `verify-totp`, `admin-verify-2fa`, `refresh`, `/api/pusher/auth`, and `mentorships/*`.

---

## Multi-Tenancy, Privacy & Concurrency Invariants

1. **Invariant 1 — Mentor Capacity Must Never Be Exceeded:**
   - `POST /api/v1/mentorships/request`, `POST /api/v1/mentorships/accept`, and `src/actions/mentorship.ts` acquire a per-mentor Upstash Redis distributed lock (`acquireMentorLock(mentorId)` using `SET NX EX` + Lua compare-and-delete release `releaseMentorLock`).
   - MongoDB capacity updates validate `activeMentees < maxMentees` inside a transaction/conditional guard before creating an active `Mentorship`.
2. **Invariant 2 — Alumni Contact Details Must Never Leak:**
   - Student-facing discovery (`src/lib/dal.ts` `getBaseMentorDirectory()`, `GET /api/v1/mentors/discovery`, `POST /api/v1/mentorships/recommendations`), public profiles (`src/app/(app)/profile/[id]/page.tsx` using `.select("-password -email")`), and ML sync/formatting (`src/lib/recommendation/embedding.ts`, `backend/app/utils/profile_formatter.py`) strip `email`, `phone`, and physical coordinates at the server boundary.
3. **Meeting Link Privacy & Anti-XSS Allow-List (`src/lib/session-service.ts`):**
   - `validateMeetingLink()` rejects `javascript:`, `data:`, `vbscript:`, `file:`, non-`https:` links, embedded URL credentials, and unapproved hosts (allowing only `meet.google.com`, `zoom.us` / `*.zoom.us`, `meet.jit.si`, `8x8.vc`).
   - `serializeSession()` withholds `meetingLink` from mentees until 15 minutes before `startTime`.
4. **Multi-Tenant `institutionId` & Soft-Delete Scoping:**
   - Domain models (`User`, `VerificationRequest`, `Mentorship`, `MatchScore`, `AuditEntry`, `Institution`) index `institutionId`.
   - `UserSchema` attaches Mongoose `pre("find" | "findOne" | "countDocuments")` middleware (`excludeDeletedUsers`) so soft-deleted users (`isDeleted: true`) are automatically excluded.

---

## Audit Logging & Security Telemetry

- **`AuditEntry` / `AuditLog` (`src/lib/models/Analytics.ts`):** Append-only `audit_entries` collection (`timestamps: { createdAt: true, updatedAt: false }`) indexed on `{ institutionId: 1, timestamp: -1 }` and `{ actorId: 1, timestamp: -1 }`. Records `institutionId`, `actorId`, `actorRole`, `action`, `resource`, `resourceId`, and `details` (including mandatory justification reasons for officer verification approvals/rejections, capacity changes, 7-day account terminations, and mentorship terminations).
- **`SystemLog` (`src/lib/models/SystemLog.ts`):** 30-day structured platform & auth event log (`system_logs`) written via `writeSystemLog()` and forwarded best-effort to Grafana Cloud Loki (`src/lib/loki-logger.ts`). Records credential-free authentication telemetry via [`recordAuthEvent()`](../src/lib/auth-event-logger.ts) and unhandled route exceptions via [`onRequestError`](../src/instrumentation.ts). See [`Observability.md`](./Observability.md).

---

## Environment Configuration & Fail-Fast Guards

[`src/lib/config.ts`](../src/lib/config.ts) validates critical security & capacity environment variables at initialization with Zod `.strict()`. Server initialization aborts with `[CONFIG FATAL ERROR]` if any threshold (`MAX_MENTEES_PER_MENTOR`, `MAX_MENTORS_PER_STUDENT`, `MAX_PENDING_REQUESTS_PER_STUDENT`) is missing or non-positive.
