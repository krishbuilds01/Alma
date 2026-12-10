# Caching Layers, Redis, Cookies & LocalStorage Performance Guide

A complete technical walkthrough of how **Alma** combines **Upstash Redis**, **In-Memory Caches**, **Next.js App Router Caching**, **HTTP Cookies**, and **Browser `localStorage`** to reduce MongoDB load, prevent concurrency race conditions, speed up navigation, and keep authentication fast and secure.

> Related: See [`performance.md`](./performance.md) for high-level benchmarks and [`README.md`](./README.md) for the MongoDB data models reference.

---

## 1. Multi-Layer Architecture Overview

Rather than hitting MongoDB on every page transition, keystroke, or auth check, Alma routes data across **five coordinated storage and caching tiers**:

```mermaid
flowchart TB
    Browser["Browser Client"]
    LS["Layer 1: localStorage<br/>Drafts & Recently Viewed Tray (0ms, 0 API calls)"]
    Cookies["Layer 2: HTTP Cookies<br/>access_token (7d JWT), refresh_token (30d), csrf_token"]
    RouterCache["Layer 3: Next.js App Router & Request Cache<br/>staleTimes (180s), React.cache(), unstable_cache (3600s)"]
    MemCache["Layer 4: Process In-Memory Maps<br/>verifiedTokenCache (60s), Redis fallback memoryStore"]
    Redis["Layer 5: Upstash Serverless Redis<br/>Caches, Rate Limits, Ephemeral OTPs, Mutex Locks"]
    Mongo["Authoritative Storage: MongoDB<br/>Persistent Domain Collections"]

    Browser --> LS
    Browser --> Cookies
    Cookies --> RouterCache
    RouterCache --> MemCache
    MemCache --> Redis
    Redis -- "Cache Miss / Write Path / Circuit Breaker" --> Mongo
```

### Why Multi-Layering Matters
1. **Protects MongoDB from Repeated Cold Queries:** Heavy aggregations (officer analytics, student 12-month momentum, mentor directory assembly) are served from Upstash Redis and Next.js caches instead of scanning multiple collections on every view.
2. **Prevents Over-Booking Race Conditions:** Redis single-threaded `SET NX EX` locks serialize concurrent mentorship requests and acceptances before MongoDB writes occur, enforcing **Invariant 1 (Mentor Capacity Never Exceeded)**.
3. **Eliminates Auth Database Lookups on Every Request:** `access_token` JWT cookies paired with `verifiedTokenCache` let [`src/proxy.ts`](../src/proxy.ts) verify role permissions at the request boundary without querying MongoDB.
4. **Zero-Latency Perceived UX:** Client router caching (`staleTimes: 180`) makes tab switching instant, while `localStorage` protects unsent intro notes and chat drafts without server roundtrips.
5. **Graceful Fault Tolerance:** Every Redis helper in [`src/lib/redis.ts`](../src/lib/redis.ts) enforces a `120ms` timeout, a 5-minute circuit breaker, and automatic fallback to local in-memory maps and MongoDB.

---

## 2. Layer 5 — Upstash Redis (`src/lib/redis.ts`)

Alma uses the stateless HTTP/REST `@upstash/redis` client initialized in [`src/lib/redis.ts`](../src/lib/redis.ts#L97-L116). Because it runs over HTTP rather than persistent TCP sockets, it avoids serverless connection-pool exhaustion and cold-start socket hangs.

### 2.1 Resilience: Timeout, Circuit Breaker & In-Memory Fallback
Inside [`src/lib/redis.ts`](../src/lib/redis.ts#L13-L91):
- **Fail-Fast Timeout (`REDIS_NETWORK_TIMEOUT_MS = 120`):** `withTimeout()` races every Redis call against a `120ms` timer so a slow or unreachable Redis endpoint never stalls user requests.
- **Circuit Breaker (`CIRCUIT_BREAKER_RESET_MS = 300_000`):** After `2` consecutive failures (`recordFailure()`), Redis calls pause for **5 minutes**, logging a warning and routing reads/writes to process-local `memoryStore`, `memoryRateLimits`, and `memoryLocks` until the half-open probe succeeds.
- **Local Mirroring:** `getCached()` and `setCached()` mirror hot entries into `memoryStore` (with a `60s` local read mirror on cache hits and automatic cleanup when size exceeds `2000` keys) for sub-millisecond repeated lookups inside the same runtime instance.

---

### 2.2 Complete Redis Key & Code Inventory

| Feature | Exact Redis Key | Default TTL | Read / Write / Invalidation Locations |
| :--- | :--- | :--- | :--- |
| **Verified Mentor Directory Cache** | `mentors:base_directory` | `600s` (10 min) | Read & populated in [`getBaseMentorDirectory()`](../src/lib/dal.ts#L69-L192); invalidated via [`invalidateMentorDirectoryCache()`](../src/lib/dal.ts#L197-L199) in [`src/actions/mentorship.ts`](../src/actions/mentorship.ts#L833) & [`src/actions/officer.ts`](../src/actions/officer.ts#L709) |
| **Officer Institutional Dashboard Cache** | `officer:dashboard:${institutionId}` | `180s` (3 min) | Read & populated in [`getOfficerDashboardData()`](../src/actions/officer.ts#L138-L152) / [`setCached`](../src/actions/officer.ts#L442); invalidated on verification decisions, nudges, user status updates, feedback ratings, and terminations in [`src/actions/officer.ts`](../src/actions/officer.ts#L709), [`src/actions/feedback.ts`](../src/actions/feedback.ts#L318), and [`src/actions/mentorship.ts`](../src/actions/mentorship.ts#L1126) |
| **Student 12-Month Analytics Cache** | `analytics:student:${studentId}` | `900s` (15 min) | Read & populated in [`fetchStudent12MonthAnalytics()`](../src/lib/utils/analytics.ts#L60-L309); invalidated via [`invalidateStudentAnalyticsCache()`](../src/lib/utils/analytics.ts#L316-L318) |
| **Ephemeral Email OTPs** | `otp:${purpose}:${email}` | `600s` (10 min) | [`storeRedisOtp()` / `verifyRedisOtp()` / `deleteRedisOtp()`](../src/lib/redis.ts#L222-L337); called in [`send-otp`](../src/app/api/v1/auth/send-otp/route.ts#L58), [`verify-otp`](../src/app/api/v1/auth/verify-otp/route.ts#L31), [`login-otp`](../src/app/api/v1/auth/login-otp/route.ts), and [`reset-password`](../src/app/api/v1/auth/reset-password/route.ts) |
| **Auth Rate Limiting** | `ratelimit:${key}` | `120s` (2 min) | [`checkRedisRateLimit()` / `resetRedisRateLimit()`](../src/lib/redis.ts#L343-L385), orchestrated by [`checkRateLimit()` / `resetRateLimit()`](../src/lib/auth-security.ts#L86-L148) with MongoDB [`AuthRateLimit`](../src/lib/models/Auth.ts#L51-L124) fallback |
| **Distributed Mentor Capacity Mutex** | `lock:mentor:request:${mentorId}` | `2s` (auto-expiry) | [`acquireMentorLock()` / `releaseMentorLock()`](../src/lib/redis.ts#L391-L480); guards [`POST /api/v1/mentorships/request`](../src/app/api/v1/mentorships/request/route.ts#L63), [`POST /api/v1/mentorships/accept`](../src/app/api/v1/mentorships/accept/route.ts#L54), and [`src/actions/mentorship.ts`](../src/actions/mentorship.ts#L101) |

---

### 2.3 How Each Redis Workload Improves the Project

#### A. Mentor Directory & Analytics Caching (Cache-Aside Pattern)
- **Mentor Directory ([`src/lib/dal.ts`](../src/lib/dal.ts#L76-L192)):** Queries across `User`, `MentorCapacity` (`$expr: { $lt: ["$activeMentees", "$maxMentees"] }`), and `AlumniProfile` are collapsed into a sanitized `CachedMentorBase[]` array (preserving **Invariant 2** by excluding contact details) and stored at `mentors:base_directory` for `10` minutes.
- **Officer Dashboard ([`src/actions/officer.ts`](../src/actions/officer.ts#L133-L445)):** Offloads multi-collection institutional counts, capacity breakdowns, feedback averages, recent pairings, and audit logs under `officer:dashboard:${institutionId}` for `3` minutes.
- **Student Momentum Analytics ([`src/lib/utils/analytics.ts`](../src/lib/utils/analytics.ts#L60-L318)):** Caches the 12-month `$dateToString` MongoDB aggregation pipeline (`80%` mentor task weight / `20%` student task weight) at `analytics:student:${studentId}` for `15` minutes.

#### B. Ephemeral Single-Use OTPs (`storeRedisOtp` / `verifyRedisOtp`)
- Stored in memory with automatic TTL expiration (`REDIS_OTP_TTL_SECONDS = 600`), avoiding persistent MongoDB writes and cleanup sweeps whenever Redis is active.
- **Brute-force protection:** [`verifyRedisOtp()`](../src/lib/redis.ts#L260-L322) tracks wrong guesses on the stored payload; after **5 failed attempts**, it deletes the key immediately (`reason: "too_many_attempts"`). On a match, it consumes and deletes the OTP atomically.
- If Redis returns `expired` or wasn't available at send time, [`verify-otp/route.ts`](../src/app/api/v1/auth/verify-otp/route.ts#L57-L85) seamlessly checks the MongoDB `AuthEmailOtp` collection fallback.

#### C. Sub-Millisecond Rate Limiting (`checkRedisRateLimit`)
- [`checkRedisRateLimit()`](../src/lib/redis.ts#L343-L376) uses atomic `redis.incr(redisKey)` and sets `redis.expire(redisKey, windowSeconds)` on the first attempt (`attempts === 1`).
- Enforces `AUTH_RATE_LIMIT_MAX_ATTEMPTS = 5` requests per `AUTH_RATE_LIMIT_WINDOW_SECONDS = 120` window (and resets immediately on successful login via `resetRateLimit()`), keeping brute-force bursts off MongoDB disk I/O unless Redis is unreachable.

#### D. Distributed Mentor Lock (Ticket-Booking Concurrency Guard)
When two students try to request a mentor with 1 open slot at the exact same millisecond—or a mentor accepts while a student submits—`acquireMentorLock()` serializes access per mentor:

```mermaid
sequenceDiagram
    participant S1 as Student A Request
    participant S2 as Student B Request
    participant R as Upstash Redis
    participant DB as MongoDB

    par Concurrent Requests
        S1->>R: SET lock:mentor:request:M1 tokenA NX EX 2
        S2->>R: SET lock:mentor:request:M1 tokenB NX EX 2
    end

    R-->>S1: "OK" (Lock acquired)
    R-->>S2: null (Contested - wait 150ms, retry up to 3x)

    S1->>DB: Re-check capacity & create request
    DB-->>S1: Committed
    S1->>R: Lua script: if GET == tokenA then DEL

    S2->>R: Retry SET lock:mentor:request:M1 tokenB NX EX 2
    R-->>S2: "OK" (Lock acquired)
    S2->>DB: Re-check capacity (now full / throttled)
    DB-->>S2: Return 409 / at-capacity error cleanly
    S2->>R: Lua script release tokenB
```

- **No Deadlocks:** `EX 2` (`REDIS_MENTOR_LOCK_TTL_SECONDS`) ensures locks auto-expire if a serverless function crashes mid-operation.
- **Safe Ownership Release:** [`RELEASE_LOCK_LUA_SCRIPT`](../src/lib/redis.ts#L395-L401) checks `redis.call("get", KEYS[1]) == ARGV[1]` before deleting so a slow holder whose lock already expired never deletes a newer caller's lock.

---

## 3. Layers 3 & 4 — Next.js Caching & Process In-Memory Caches

| Mechanism | Source | TTL / Scope | What It Optimizes |
| :--- | :--- | :--- | :--- |
| **`verifiedTokenCache`** | [`src/lib/token-verify.ts`](../src/lib/token-verify.ts#L18-L61) | `60s` valid / `10s` invalid (`Map`, max `2000` entries) | Caches decoded `VerifiedTokenPayload` from `jwtVerify()`, skipping repeated Web Crypto signature verification across rapid navigation requests in [`src/proxy.ts`](../src/proxy.ts). |
| **`React.cache()` Memoization** | [`src/lib/dal.ts`](../src/lib/dal.ts#L14-L51) | Per-server-request | Deduplicates `getCachedUser`, `getCachedStudentProfile`, `getCachedMentorProfile`, `getCachedPendingRequestsCount`, and `getCachedActiveMentorships` when both a Layout and Page query the same record in one render pass. |
| **`unstable_cache`** | [`src/lib/utils/analytics.ts`](../src/lib/utils/analytics.ts#L324-L330) | `3600s` (1 hour) | Wraps `fetchStudent12MonthAnalytics()` under Next.js data cache tag `["analytics", "student-analytics"]`. |
| **Client Router `staleTimes`** | [`next.config.ts`](../next.config.ts#L13-L17) | `180s` (`dynamic` & `static`) | Enables 0ms client-side tab switching between visited routes in Next.js 16 (invalidated on mutations via `revalidatePath()` / `router.refresh()`), paired with `optimizePackageImports: ["lucide-react", "recharts"]`. |

---

## 4. Layer 2 — HTTP Cookies (Auth, Token Rotation & CSRF)

Alma uses HTTP cookies cleanly separated by security boundary (`HttpOnly` for tokens vs. JS-readable double-submit token for CSRF):

| Cookie Name | Flags & Attributes | Lifetime | Issued / Updated In | Verified / Cleared In |
| :--- | :--- | :--- | :--- | :--- |
| **`access_token`** | `HttpOnly; SameSite=Lax; Path=/` (+ `Secure` in prod) | **7 days** (`604,800s`) | [`POST /api/v1/auth/login`](../src/app/api/v1/auth/login/route.ts#L74-L80), [`register`](../src/app/api/v1/auth/register/route.ts#L405), [`refresh`](../src/app/api/v1/auth/refresh/route.ts#L46-L52), [`authCookies()`](../src/lib/app-tokens.ts#L136-L142) | Verified statelessly in [`src/proxy.ts`](../src/proxy.ts#L67-L124), [`extractAuthenticatedUser()`](../src/lib/app-tokens.ts#L165-L190), [`currentUser()`](../src/lib/auth-security.ts#L64-L70), and Server Actions. Cleared on logout or invalid-token redirect. |
| **`refresh_token`** | `HttpOnly; SameSite=Lax; Path=/` (+ `Secure` in prod) | **30 days** (`2,592,000s`) | [`login`](../src/app/api/v1/auth/login/route.ts#L82-L88), [`register`](../src/app/api/v1/auth/register/route.ts#L413), rotated in [`refresh`](../src/app/api/v1/auth/refresh/route.ts#L54-L60) | Read & rotated in [`rotateRefreshToken()`](../src/lib/app-tokens.ts#L59-L109) (backed by `AuthRefreshToken` family replay detection); revoked in [`POST /api/v1/auth/logout`](../src/app/api/v1/auth/logout/route.ts#L20-L59). |
| **`csrf_token`** | `SameSite=Lax; Path=/` (+ `Secure` in prod; **not** `HttpOnly`) | Session | [`GET /api/v1/me`](../src/app/api/v1/me/route.ts#L13-L16) (also echoed in `X-CSRF-Token` header) | Checked on mutating HTTP requests (`POST`, `PUT`, `PATCH`, `DELETE`) by [`checkCsrf()`](../src/lib/auth-security.ts#L56-L61) using `timingSafeEqual` against the `x-csrf-token` header + `checkOrigin()`. |
| **`better-auth.session_token`** | `HttpOnly; SameSite=Lax; Path=/` | Managed by Better Auth (`7d` in [`auth.ts`](../src/lib/auth.ts#L40)) | Better Auth adapter ([`src/lib/auth.ts`](../src/lib/auth.ts)) | Explicitly cleared alongside `access_token` & `refresh_token` in [`clearResponseAuthCookies()`](../src/lib/token-verify.ts#L121-L135) and [`logout`](../src/app/api/v1/auth/logout/route.ts#L61-L68). |

### How Cookies Improve Performance & Reliability
- **0ms Public Page Fast-Path:** In [`src/proxy.ts`](../src/proxy.ts#L113-L115), public marketing routes (`/`, `/features`, `/how-it-works`, `/journey/*`, etc.) skip JWT parsing entirely.
- **Stateless Edge Role Dispatching:** Protected routes (`/student/*`, `/mentor/*`, `/officer/*`, `/dashboard`) inspect `access_token` via Web Crypto (`jose`) + `verifiedTokenCache` without querying MongoDB.
- **Redirect-Loop Prevention:** If an `access_token` is expired, malformed, or fails signature checks, [`redirectToLoginWithCleanCookies()`](../src/lib/token-verify.ts#L141-L153) purges all auth cookies in the redirect response so `/login` never bounces back into a loop.

---

## 5. Layer 1 — Browser `localStorage` Micro-Persistence

All `localStorage` usage is guarded with `typeof window !== "undefined"`, `try/catch` quota protection, and client-side `useEffect` hydration so Next.js SSR never hits hydration mismatches.

| Key Pattern | Component File | Purpose & Lifecycle |
| :--- | :--- | :--- |
| **`alma_draft_intro_${mentorId}`** | [`mentor-public-profile-modal.tsx`](../src/app/(app)/student/mentors/_components/mentor-public-profile-modal.tsx#L97-L186) | Auto-saves the student's introductory mentorship request note on every keystroke; restores immediately if the modal closes/reopens; removes the key when cleared or after `requestMentorship()` succeeds. |
| **`alma_chat_draft_${mentorshipId}`** | [`student-chat-view.tsx`](../src/app/(app)/student/mentorship/[mentorId]/chat/_components/student-chat-view.tsx#L118-L410) & [`mentor-chat-workspace.tsx`](../src/app/(app)/mentor/chat/_components/mentor-chat-workspace.tsx#L156-L482) | Auto-saves unsent 1-on-1 chat input per mentorship ID so switching mentees or refreshing preserves drafts, and removes `alma_chat_draft_${mentorshipId}` from `localStorage` on send. |
| **`alma_recently_viewed_mentors`** | [`student-mentors-directory.tsx`](../src/app/(app)/student/mentors/_components/student-mentors-directory.tsx#L39-L100) | Stores a FIFO JSON array of up to **6** recently opened mentor IDs. Hydrates via `useEffect`, maps IDs back to fresh `initialMentors` objects in `useMemo` (preserving live capacity/availability), and exposes a "Clear history" action. |

---

## 6. Parameterized Configuration (`src/lib/config.ts`)

All Redis TTLs, rate limits, and lock retry timings are centrally validated with Zod in [`src/lib/config.ts`](../src/lib/config.ts#L82-L95):

| Environment Variable | Default | Purpose |
| :--- | :--- | :--- |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | `""` | Upstash REST endpoint & bearer token (if unset, falls back cleanly to in-memory/MongoDB) |
| `REDIS_MENTORS_CACHE_TTL_SECONDS` | `600` | TTL for `mentors:base_directory` |
| `REDIS_OFFICER_DASHBOARD_CACHE_TTL_SECONDS` | `180` | TTL for `officer:dashboard:${institutionId}` |
| `REDIS_STUDENT_ANALYTICS_CACHE_TTL_SECONDS` | `900` | TTL for `analytics:student:${studentId}` |
| `REDIS_OTP_TTL_SECONDS` | `600` | TTL for `otp:${purpose}:${email}` |
| `AUTH_RATE_LIMIT_WINDOW_SECONDS` | `120` | Sliding/fixed window for auth rate limiting |
| `AUTH_RATE_LIMIT_MAX_ATTEMPTS` | `5` | Max attempts per window before HTTP `429` |
| `REDIS_MENTOR_LOCK_TTL_SECONDS` | `2` | Auto-expiry for `lock:mentor:request:${mentorId}` |
| `REDIS_MENTOR_LOCK_RETRY_COUNT` | `3` | Spin-retry attempts when a mentor lock is contended |
| `REDIS_MENTOR_LOCK_RETRY_DELAY_MS` | `150` | Delay between lock acquisition retries |
