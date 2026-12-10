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
  - [Layer 1 — Edge Middleware (`src/middleware.ts`)](#layer-1--edge-middleware-srcmiddlewarets)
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
    Req["Incoming HTTP Request / Server Action"] --> MW["Layer 1: Next.js Edge Middleware\n(src/middleware.ts + token-verify.ts via jose)"]
    MW -- "Invalid/Expired Cookie on Protected Route" --> Clean["Redirect /login + Clear Cookies"]
    MW -- "Valid JWT + Role Matches Route Prefix" --> Portal["Layer 2: Portal Layout Guard\n(student/layout.tsx, mentor/layout.tsx, officer/layout.tsx)"]
    MW -- "/api/* Route" --> API["Layer 3: Route Handler Security\n(requireRole / authorize / Zod .strict() / RateLimit)"]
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
| `otplib` | `^13.5.0` | `package.json` | Installed in dependencies; active TOTP MFA generation/verification in the current codebase runs through Better Auth's `twoFactor` plugin (`src/lib/auth.ts`) |

### Internal Security & RBAC Modules

| File | Primary Exports / Symbols | Responsibility |
|---|---|---|
| [`src/middleware.ts`](../src/middleware.ts) | `middleware`, `config` | Edge route protection, public marketing fast-path, auth page redirect for signed-in users, and role-based URL dispatching |
| [`src/lib/token-verify.ts`](../src/lib/token-verify.ts) | `verifyAccessToken`, `clearResponseAuthCookies`, `redirectToLoginWithCleanCookies`, `isMentorRole`, `isOfficerRole`, `isStudentRole`, `getRoleDashboard` | Edge/Node-safe JWT verification (`jose`) with 60s in-memory cache (`2000` cap), cookie cleanup, and canonical role-matching helpers |
| [`src/lib/app-tokens.ts`](../src/lib/app-tokens.ts) | `signAccessToken`, `generateRefreshToken`, `rotateRefreshToken`, `issueTokens`, `rotateRefresh`, `revokeRefresh`, `verifyAccess`, `authCookies`, `clearAuthCookies`, `getUserById` | Issues HS256 JWTs, manages 30-day SHA-256 refresh token families with replay-attack family revocation, and builds cookie headers |
| [`src/lib/auth.ts`](../src/lib/auth.ts) | `getAuth`, `db` | Better Auth singleton configured with MongoDB adapter, `emailOTP`, `twoFactor`, trusted origins, and `DEFAULT_USER_ROLE` creation hook |
| [`src/lib/auth-security.ts`](../src/lib/auth-security.ts) | `csrfToken`, `checkRequest`, `checkOrigin`, `currentUser`, `requireRole`, `checkRateLimit`, `resetRateLimit`, `rateLimit` | Origin/Referer verification, timing-safe double-submit CSRF checks, `requireRole()` middleware helper, and Redis-first / Mongo-fallback rate limiting |
| [`src/lib/authorization.ts`](../src/lib/authorization.ts) | `authorize` | Fine-grained guard checking authentication (`401`), `roles`, `institutionId` (bypassed only for `administrator`/`admin`), `ownerId`, and `relationshipUserIds` (`403`) |
| [`src/lib/redis.ts`](../src/lib/redis.ts) | `storeRedisOtp`, `verifyRedisOtp`, `deleteRedisOtp`, `checkRedisRateLimit`, `resetRedisRateLimit`, `acquireMentorLock`, `releaseMentorLock` | Ephemeral OTP store (max 5 attempts), sliding rate-limit counters, and mentor capacity mutex with `400ms` timeout & `300s` circuit breaker |
| [`src/lib/config.ts`](../src/lib/config.ts) | `validateConfig`, `config` | Zod `.strict()` startup validation enforcing positive integer thresholds (`MAX_MENTEES_PER_MENTOR`, `MAX_MENTORS_PER_STUDENT`, `MAX_PENDING_REQUESTS_PER_STUDENT`) |
| [`src/lib/models/Auth.ts`](../src/lib/models/Auth.ts) | `AuthRefreshToken`, `AuthRateLimit`, `AuthEmailOtp` | Mongoose schemas with automatic TTL expiration (`expires: 0`) for refresh families, rate-limit buckets, and OTP fallbacks |
| [`src/lib/session-service.ts`](../src/lib/session-service.ts) | `validateMeetingLink`, `serializeSession`, `generate5MinSlots` | Video host allow-list, 15-minute pre-session meeting link redaction for mentees, and atomic 5-minute slot conflict prevention |

---

## Authentication & Token Lifecycle

### 1. Password & Passwordless OTP Authentication
- **Registration (`POST /api/v1/auth/register`):** Validates payload with `zod`, hashes passwords using `bcryptjs` (cost `10`), assigns role (`student`, `alumni`, `administrator`), defaults `institutionId` (e.g., `INST-001`), creates `VerificationRequest` / `VerificationDocument` records for alumni, and issues `access_token` + `refresh_token` cookies.
- **Email/Password Login (`POST /api/v1/auth/login`):** Enforces `checkRateLimit(normalizedEmail)` prior to DB lookup, verifies hash with `bcrypt.compare`, resets rate limit on success, and sets `HttpOnly`, `SameSite=Lax` cookies (`Secure` in production).
- **Email OTP Flow (`send-otp`, `verify-otp`, `login-otp`, `reset-password`, `verify-email`):**
  - `POST /api/v1/auth/send-otp` generates a 6-digit OTP, stores it in Upstash Redis (`otp:{purpose}:{email}`, TTL `REDIS_OTP_TTL_SECONDS`, default `600s`) with MongoDB `AuthEmailOtp` fallback, and emails it via `Resend`.
  - `verifyRedisOtp()` enforces a 5-attempt lockout before deleting the OTP on success or exhaustion.
  - `POST /api/v1/auth/verify-email` delegates to Better Auth's `verifyEmailOTP` protected by `rateLimit` and `checkOrigin`.

### 2. JWT Access Tokens & Rotating Refresh Token Families
- **Access Token (`access_token`):** Signed in `src/lib/app-tokens.ts` (`signAccessToken`) using `jose`'s `SignJWT` (`HS256`, secret `BETTER_AUTH_SECRET`, issuer `BETTER_AUTH_URL || "alma-network"`, audience `"alumni-api"`, claims `sub`, `email`, `role`). In `app-tokens.ts` and `login/route.ts`, `access_token` expiration is configured to **7 days** (`604,800` seconds).
- **Refresh Token (`refresh_token`):** 48 random bytes (`base64url`) stored only as a **SHA-256 hash** (`digest()`) in `AuthRefreshToken` with a **30-day** TTL (`expiresAt`) and a shared `family` identifier.
- **Rotation & Replay Detection (`POST /api/v1/auth/refresh` -> `rotateRefreshToken`):**
  1. Revokes the presented refresh token (`revokedAt = new Date()`) and issues a new token in the same `family`.
  2. **Replay Attack Guard:** If a previously revoked token is presented again (`record.revokedAt` is set), `rotateRefreshToken()` immediately revokes **every token in that `family`** (`AuthRefreshToken.updateMany({ family }, { $set: { revokedAt } })`) and returns `null` (`401`).
- **Logout (`POST` / `GET /api/v1/auth/logout`):** Calls `revokeRefresh()` to revoke the entire token family and expires `access_token`, `refresh_token`, and `better-auth.session_token`.

### 3. Administrator TOTP Two-Factor Authentication
- Better Auth's `twoFactor` plugin (`src/lib/auth.ts`) configures 6-digit TOTP with a 30-second period (`issuer: "Alumni Mentorship Network"`).
- `POST /api/v1/auth/verify-totp` enforces `rateLimit(request, 5)` and `checkOrigin(request)`, validates a 6-digit code via `getAuth().api.verifyTOTP`, and issues app `access_token` + `refresh_token` cookies.
- `POST /api/v1/auth/session` checks `if (["administrator", "admin"].includes(user.role || "") && !user.twoFactorEnabled)` and blocks with `403` (`"Administrator TOTP enrollment required"`) if 2FA is not enabled.

---

## RBAC Model & Enforcement Layers

### Canonical Roles & Helpers
Defined in [`src/lib/models/User.ts`](../src/lib/models/User.ts) (`UserRole`) and categorized in [`src/lib/token-verify.ts`](../src/lib/token-verify.ts):

| Role Category | Database `User.role` / Accepted Values | Helper in `token-verify.ts` | Default Workspace (`getRoleDashboard`) |
|---|---|---|---|
| **Student (Mentee)** | `student` (default) | `isStudentRole(role)` | `/student/dashboard` |
| **Alumni (Mentor)** | `alumni`, `alumni_mentor` *(plus `"mentor"` in helpers)* | `isMentorRole(role)` | `/mentor/dashboard` |
| **Officer / Admin** | `alumni_relations_officer`, `administrator`, `placement_officer` *(plus `"admin"` in helpers)* | `isOfficerRole(role)` | `/officer` |

### Layer 1 — Edge Middleware (`src/middleware.ts`)
- **Public Marketing Fast-Path:** Static routes (`/`, `/community`, `/connect`, `/discover`, `/features`, `/how-it-works`, `/journey`, `/journey/*`, `/measure`, `/resources`) bypass JWT verification completely.
- **Public Auth Routes:** `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-otp` redirect already-authenticated users to `getRoleDashboard(payload.role)` and clear corrupt cookies to prevent redirect loops.
- **Protected Portal Dispatching:**
  - Missing or invalid `access_token` triggers `redirectToLoginWithCleanCookies()`.
  - `/dashboard` dispatches to `getRoleDashboard(role)`.
  - `/student/*` blocks mentors (`-> /mentor/dashboard`) and non-`administrator` officers (`-> /officer`).
  - `/mentor/*` blocks students (`-> /student/dashboard`) and non-`administrator` officers (`-> /officer`).
  - `/officer/*` blocks anyone failing `isOfficerRole(role)`.
- **API Guard (`/api/*`):** Skips `/api/v1/auth/*` and `/api/auth/*`; for other `/api/*` routes, validates any present `access_token` cookie and returns `401` with purged cookies if corrupt, delegating granular RBAC to the handler.

### Layer 2 — App Router Layout Gatekeepers
Even after Edge Middleware, Server Component layouts re-verify the `access_token` and query MongoDB directly:
- [`src/app/(app)/student/layout.tsx`](../src/app/%28app%29/student/layout.tsx): Rejects deleted/missing DB users, redirects mentor/officer roles to their portals.
- [`src/app/(app)/mentor/layout.tsx`](../src/app/%28app%29/mentor/layout.tsx): Permits `alumni`, `mentor`, `alumni_mentor`, `administrator`, `admin`; checks `VerificationRequest` & `User.isVerified` and locks unverified/rejected mentors inside `MentorVerificationPending`.
- [`src/app/(app)/officer/layout.tsx`](../src/app/%28app%29/officer/layout.tsx): Restricts access strictly to officer roles via `isOfficerRole` (`alumni_relations_officer`, `administrator`, `admin`, `placement_officer`).

### Layer 3 — API Route Handlers & Authorization Helpers
- **`requireRole(request, roles)` (`src/lib/auth-security.ts`):** Combines `checkRequest()` (CSRF + Origin check), `currentUser()` (`401`), and `roles.includes(role)` (`403`).
- **`authorize(request, { roles, institutionId, ownerId, relationshipUserIds })` (`src/lib/authorization.ts`):** Enforces role membership, tenant match (`institutionId`, allowing `administrator` / `admin` cross-tenant access), document ownership (`ownerId`), and bilateral relationship membership (`relationshipUserIds`).
- **Route-Specific RBAC Enforcement:**
  - `GET /api/mentor/mentees` & `POST /api/sessions`: Restricted to `alumni`, `mentor`, `administrator`.
  - `PATCH /api/sessions/[id]/cancel`: Restricted to `session.mentorId === authUser.sub` or `administrator`.
  - `POST /api/v1/mentorships/accept`: Restricted to `String(mentorshipRequest.mentorId) === authUser.sub`.
  - `POST /api/pusher/auth`: Parses `private-chat-<mentorshipId>`, confirms `Mentorship.status === "active"` and `isDeleted !== true`, and verifies `authenticatedUserId` is strictly `studentId` or `mentorId`.
  - `GET /api/v1/chat/download` & `GET /api/v1/me`: Requires valid `access_token` JWT (`401` otherwise).

### Layer 4 — Server Actions & Resource/Relationship Scoping
- `src/actions/officer.ts` (`getOfficerContext()`): Verifies `access_token` AND queries MongoDB `User` to enforce `isOfficerRole(user.role)`.
- `src/actions/mentorship.ts`: Checks caller identity (`verifyAccess`), prevents self-mentorship, enforces verified mentor status on request submission, restricts acceptance/decline to the target mentor, restricts session material edits to the owning mentor within 1 hour, and restricts termination to active participants.
- `src/actions/chat.ts` & `src/actions/broadcast.ts`: Enforces active bilateral `Mentorship` membership for chat uploads/messages and creator ownership for editing/deleting messages (within `CHAT_MESSAGE_EDIT_WINDOW_MINUTES`, default 15 min) or closing/deleting mentor polls & broadcasts.
- `src/actions/tasks.ts`: Verifies task ownership/creator authorization before toggling, editing, or deleting `Action` / `MentorTask` items.

---

## CSRF, Origin Checks & Rate Limiting

Implemented in [`src/lib/auth-security.ts`](../src/lib/auth-security.ts) and [`src/lib/redis.ts`](../src/lib/redis.ts):

- **Origin / Referer Allow-List (`checkOrigin`):** Mutating methods (`POST`, `PUT`, `PATCH`, `DELETE`) verify `Origin` or `Referer` against `AUTH_TRUSTED_ORIGINS` (comma-separated origins, default `http://localhost:3000`).
- **Double-Submit CSRF Cookie (`checkCsrf` & `GET /api/v1/me`):**
  - `GET /api/v1/me` generates a 32-byte `base64url` token via `csrfToken()`, sets a non-`HttpOnly` `csrf_token` cookie (`SameSite=Lax`), and returns the `X-CSRF-Token` response header.
  - `checkCsrf()` compares the `csrf_token` cookie against the `x-csrf-token` request header using Node's constant-time `timingSafeEqual`.
- **Two-Tier Rate Limiting (`checkRateLimit` & `rateLimit`):**
  1. Primary: Upstash Redis `INCR` + `EXPIRE` (`ratelimit:{key}`) with `400ms` timeout and automatic in-memory fallback if Redis fails (`AUTH_RATE_LIMIT_MAX_ATTEMPTS=5` per `AUTH_RATE_LIMIT_WINDOW_SECONDS=120` by default).
  2. Fallback: MongoDB `AuthRateLimit` collection with TTL `resetAt` index.
  3. Applied to `/api/v1/auth/login`, `login-otp`, `send-otp`, `reset-password`, `verify-email`, `verify-totp`, and `session`.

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

## Audit Logging & Governance

- **`AuditEntry` / `AuditLog` (`src/lib/models/Analytics.ts`):** Append-only `audit_entries` collection (`timestamps: { createdAt: true, updatedAt: false }`) indexed on `{ institutionId: 1, timestamp: -1 }` and `{ actorId: 1, timestamp: -1 }`.
- Records `institutionId`, `actorId`, `actorRole`, `action`, `resource`, `resourceId`, and `details` (including mandatory justification reasons for officer verification approvals/rejections, capacity changes, and mentorship terminations).

---

## Environment Configuration & Fail-Fast Guards

[`src/lib/config.ts`](../src/lib/config.ts) validates critical security & capacity environment variables at initialization with Zod `.strict()`. Server initialization aborts with `[CONFIG FATAL ERROR]` if any threshold (`MAX_MENTEES_PER_MENTOR`, `MAX_MENTORS_PER_STUDENT`, `MAX_PENDING_REQUESTS_PER_STUDENT`) is missing or non-positive.
