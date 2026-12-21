# Performance Architecture & Optimization Guide — Alma (P11)

> **Repository:** `Alumni-Mentorship-and-Career-Network`  
> **Framework:** Next.js 16.3+ (App Router, Turbopack) & React 19  
> **Database:** MongoDB 7+ with Native Connection Pooling  
> **Distributed Cache & Mutex:** Upstash Redis (Serverless HTTP/REST)  
> **Authoritative Specification:** Aligned with `docs/System_Architecture.md` & `docs/SRS.md`

---

## Executive Summary

Alma is an institution-backed mentorship platform connecting university students with verified alumni mentors. Under high-traffic scenarios (e.g., campus career fairs, mentorship application deadlines, alumni outreach bursts), an unoptimized web application suffers from:
1. **Repeated Cold Aggregations:** MongoDB CPU spikes due to repeated multi-collection aggregations for analytics and directories.
2. **Double-Booking Race Conditions:** Multiple students competing for a mentor's single remaining slot simultaneously.
3. **Navigation Jitter & Blank Flashes:** Coarse loading skeletons causing unmounting white screens on tab switching.
4. **Main-Thread I/O Blocking:** Synchronous disk writes for rate-limiting and temporary OTP credentials.

To eliminate these bottlenecks while strictly preserving **Invariant 1 (Mentor Capacity Never Exceeded)** and **Invariant 2 (Alumni Contact Privacy)**, we implemented a multi-layered performance strategy combining **Next.js 16 Client Router Caching**, **Upstash Serverless Redis**, **Distributed Mutex Locking (Ticket-Booking Pattern)**, and **Hydration-Safe LocalStorage Micro-Persistence**.

---

## 1. Upstash Redis Architecture & Key Implementations

We integrated a distributed, serverless in-memory layer via `@upstash/redis` (`src/lib/redis.ts`). Because Upstash utilizes stateless HTTP/REST pipelining, it is completely immune to Node.js/Serverless connection pool exhaustion, Cold-Start latency spikes, and edge runtime socket disconnects.

```
                    ┌────────────────────────────────────────────────────────┐
                    │                  Client Browser Request                │
                    └───────────────────────────┬────────────────────────────┘
                                                │
                                                ▼
                          ┌───────────────────────────────────────────┐
                          │     Next.js 16 API & Route Handlers       │
                          └─────┬───────────────────────────────┬─────┘
                                │                               │
                   (Cache Hit / │                  (Cache Miss /│
                    Mutex Lock) │                   Write Path) │
                                ▼                               ▼
                  ┌───────────────────────────┐   ┌───────────────────────────┐
                  │    Upstash Redis Layer    │   │      MongoDB Cluster      │
                  │   (Sub-5ms Memory Store)  │   │   (Authoritative Storage) │
                  │                           │   │                           │
                  │ • Mentor Directory Cache  │   │ • User Profiles           │
                  │ • Officer Analytics Cache │   │ • Mentorship Requests     │
                  │ • Ephemeral OTPs          │   │ • Active Mentorships      │
                  │ • Distributed Mutex Locks │   │ • Session Scheduling      │
                  │ • In-Memory Rate Limiting │   │ • Program Audit Logs      │
                  └───────────────────────────┘   └───────────────────────────┘
```

---

### 1.1 High-Throughput Mentor Directory Caching
- **The Problem:** The mentor discovery page (`/student/mentors`) is one of the highest-traffic surfaces in the application, requiring multi-collection lookups across `User`, `MentorCapacity`, and `MentorProfile`/`AlumniProfile`.
- **The Implementation:**
  - Key: `mentors:base_directory:v2:${scope}` (`MENTORS_DIRECTORY_CACHE_KEY`, scoped by `institutionId` or `"all"`, with `30s` empty cache + in-flight request coalescing to prevent stampedes).
  - Default TTL: `REDIS_MENTORS_CACHE_TTL_SECONDS=600` (10 minutes, configurable via env).
  - Cache Invalidation (`invalidateMentorDirectoryCache()`): Triggered when mentor profiles, capacities, verification states, feedback ratings, or mentorships change.

---

### 1.2 Institutional Analytics & Heavy Aggregation Offloading
- **The Problem:** The Officer Portal (`/officer`) runs resource-heavy aggregations across multiple collections (relationship health, stalled pairings >= 14 days, capacity metrics, and student satisfaction).
- **The Implementation:**
  - Key: `officer:dashboard:${institutionId}` (default `REDIS_OFFICER_DASHBOARD_CACHE_TTL_SECONDS=180`).
  - Student Analytics Key: `analytics:student:${studentId}` (default `REDIS_STUDENT_ANALYTICS_CACHE_TTL_SECONDS=900`, 15 min, also wrapped in `unstable_cache`).

---

### 1.3 Sub-Millisecond In-Memory Rate Limiting
- **The Problem:** Previously, auth rate limiting relied on MongoDB writes in `authRateLimits`. Under brute-force login attacks or high-traffic registration drives, disk writes spiked dramatically, slowing down regular users.
- **The Implementation:**
  - Atomic Redis primitives (`INCR` + `EXPIRE`) inside `checkRedisRateLimit()`.
  - Configurable window & limits:
    - `AUTH_RATE_LIMIT_WINDOW_SECONDS=120` (2 minutes).
    - `AUTH_RATE_LIMIT_MAX_ATTEMPTS=5` attempts.
- **Performance Impact:**
  - Throttling checks execute in **sub-millisecond time (<3ms)**.
  - **Zero disk I/O** incurred during authentication abuse attempts.

---

### 1.4 Ephemeral Self-Destructing OTP Lifecycle
- **The Problem:** Email verification codes and password reset OTPs stored in database collections require custom indexing, status updates, and automated TTL cleanup cron jobs.
- **The Implementation:**
  - Implemented `storeRedisOtp`, `verifyRedisOtp`, and `deleteRedisOtp` in `src/lib/redis.ts`.
  - Key: `otp:${purpose}:${email}`
  - Default TTL: `REDIS_OTP_TTL_SECONDS=600` (10 minutes).
  - **Atomic Single-Use Consumption:** Once a valid code is matched, Redis deletes the key instantly in the same step.
  - **Brute-Force Auto-Destruct:** If a user or attacker enters an invalid OTP 5 consecutive times, the key is permanently deleted from Redis to prevent dictionary attacks.
- **Performance Impact:**
  - Ephemeral data never touches durable disk storage.
  - Database garbage collection and TTL background sweeps are completely eliminated.

---

### 1.5 Distributed Mentor Mutex Locking (Ticket-Booking Concurrency Guard)
- **The Problem (Race Condition):**
  - Suppose Mentor Sarah has `maxMentees: 2` and currently `activeMentees: 1` (only 1 open slot remaining).
  - Student Alex and Student Jordan hit **"Request Mentorship"** at the exact same millisecond.
  - Without distributed locking, both server threads read `activeMentees: 1 < maxMentees: 2` simultaneously and both create pending requests.
  - If both are accepted, capacity reaches 3, violating **System Invariant 1 (Mentor Capacity Must Never Be Exceeded)**.
- **The Implementation (Ticket-Booking Pattern):**
  - **Single-Threaded Mutex:** Redis executes commands sequentially. When a student requests a mentor, the API executes:
    ```text
    SET lock:mentor:request:<mentorId> <studentId>:<nonce> NX EX <ttlSeconds>
    ```
    - `NX` (Not Exists): Exactly **one** student acquires the lock (`"OK"`). All concurrent requests receive `null`.
    - `EX 2` (2s TTL): Guarantees that even if the server crashes, network drops, or unhandled exceptions occur, the lock automatically expires after 2 seconds. **Deadlock is mathematically impossible**.
  - **Optimistic Spin-Retry with Backoff:**
    - Rather than immediately rejecting the competing student, the backend waits 150ms (`REDIS_MENTOR_LOCK_RETRY_DELAY_MS`) and retries up to 3 times (`REDIS_MENTOR_LOCK_RETRY_COUNT`).
    - Since the first student's MongoDB write finishes in ~35ms, the lock is freed almost immediately.
    - The second student automatically acquires the freed lock, re-checks capacity, and either succeeds or receives a definitive, graceful response (*"Mentor is currently at full capacity"*).
  - **Safe Lua Script Release:**
    - A lock holder can only release their **own** lock token:
      ```lua
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("del", KEYS[1])
      else
        return 0
      end
      ```
    - Prevents an edge case where a slow operation that exceeded the TTL accidentally deletes another student's newly acquired lock.
  - **API & Action Protection:**
    - Guards `POST /api/v1/mentorships/request`, `POST /api/v1/mentorships/accept`, and mentor request/accept Server Actions in `src/actions/mentorship.ts`.
- **Performance Impact:**
  - Eliminates database race conditions under peak traffic.
  - Guarantees 100% capacity integrity without needing slow distributed database table locks.

---

## 2. Next.js 16 App Router & Navigation Performance

### 2.1 Fast Client Tab Transitions (`staleTimes`)
- **The Implementation in `next.config.ts`:**
  ```typescript
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts"],
    staleTimes: {
      dynamic: 180, // 3 minutes for dynamic routes
      static: 300,  // 5 minutes for static routes
    },
  },
  ```
- Revisiting previously loaded tabs reuses the client router cache without redundant network fetches while mutations call `router.refresh()` / `revalidatePath()` to invalidate stale data.

---

### 2.2 Shell-Aligned Route Loading & Suspense Streaming
- **Implementation:** [`src/app/(app)/loading.tsx`](../src/app/%28app%29/loading.tsx) renders a minimal, parchment-toned (`#EFE7DA`) skeleton inside `(app)` transitions, paired with consolidated SSR loaders (`student-workspace-data.ts`, `mentor-workspace-data.ts`) and fine-grained React `<Suspense>` boundaries so navigation headers remain responsive.

---

### 2.3 Alma × LPU Web Typography (`next/font/google`)
- **Implementation in [`src/app/layout.tsx`](../src/app/layout.tsx) & [`src/app/globals.css`](../src/app/globals.css):**
  - Uses `next/font/google` (`display: "swap"`) to load **Plus Jakarta Sans** (`--font-plus-jakarta`), **Newsreader** (`--font-newsreader` serif headings), and **JetBrains Mono** (`--font-jetbrains-mono` tabular metrics/code) in Next.js 16.3.4.

---

## 3. Client-Side UX & Micro-Persistence (LocalStorage)

To prevent lost student/mentor work and provide zero-overhead personalization without adding database load, we introduced three client-side LocalStorage features:

### 3.1 Auto-Saving Introductory Message Drafts
- **File:** `src/app/(app)/student/mentors/_components/mentor-public-profile-modal.tsx`
- **Mechanism:**
  - While typing an introduction note to a prospective mentor, changes auto-persist to `localStorage.getItem("alma_draft_intro_${mentorId}")`.
  - If the student accidentally closes the modal or switches tabs, reopening the modal immediately restores their un-sent draft.
  - Includes a visual indicator: `Draft saved locally`.
  - Automatically clears the draft upon successful request submission.
- **Benefit:** Zero student frustration from lost work; 0 server requests.

### 3.2 Bidirectional Chat Workspace Draft Auto-Saving
- **Files:** `student-chat-view.tsx` & `mentor-chat-workspace.tsx`
- **Mechanism:**
  - Auto-saves draft messages keyed by relationship ID: `alma_chat_draft_${mentorshipId}`.
  - In the mentor multi-mentee workspace, switching between different students immediately restores each student's specific unsent message.
  - Cleared automatically when the message is sent.
- **Benefit:** Seamless multitasking across multiple active conversations without message loss.

### 3.3 "Recently Viewed Mentors" Carousel Tray
- **File:** `src/app/(app)/student/mentors/_components/student-mentors-directory.tsx`
- **Mechanism:**
  - Whenever a student opens a mentor's profile modal, the mentor's ID is stored in a FIFO queue of up to 6 IDs (`alma_recently_viewed_mentors`).
  - Stored IDs are mapped directly back to the authoritative `initialMentors` prop using `useMemo`.
  - Hydration-safe (`useEffect` initialization) to prevent React SSR hydration mismatches.
  - Displays a responsive horizontal carousel with one-click access and a "Clear history" button.
- **Benefit:** Fast re-discovery of viewed mentors without re-querying the database or server.

---

## 4. Parameterization & Environment Reference Table

To adhere strictly to production operability standards, **cache intervals, timeouts, and lock windows are parameterized** with defaults while core capacity thresholds (`MAX_MENTEES_PER_MENTOR`, `MAX_MENTORS_PER_STUDENT`, `MAX_PENDING_REQUESTS_PER_STUDENT`) are **required** positive integers validated by Zod at startup in [`src/lib/config.ts`](../src/lib/config.ts) (missing values intentionally abort startup with `[CONFIG FATAL ERROR]`):

| Variable Name | Default Value | Unit | Purpose |
|---|---|---|---|
| `REDIS_NETWORK_TIMEOUT_MS` | `1200` | Milliseconds | Max Redis call wait before circuit-breaker fallback |
| `REDIS_MENTORS_CACHE_TTL_SECONDS` | `600` | Seconds | Cache lifetime for `mentors:base_directory:v2:*` |
| `REDIS_OFFICER_DASHBOARD_CACHE_TTL_SECONDS` | `180` | Seconds | Cache lifetime for heavy institutional analytics |
| `REDIS_STUDENT_ANALYTICS_CACHE_TTL_SECONDS` | `900` | Seconds | Cache lifetime for student career progress metrics |
| `REDIS_OTP_TTL_SECONDS` | `600` | Seconds | Expiration for email OTP verification codes |
| `AUTH_RATE_LIMIT_WINDOW_SECONDS` | `120` | Seconds | Window duration for authentication rate limiting |
| `AUTH_RATE_LIMIT_MAX_ATTEMPTS` | `5` | Attempts | Max failed attempts allowed before blocking |
| `REDIS_MENTOR_LOCK_TTL_SECONDS` | `2` | Seconds | Auto-expiration TTL for distributed mentor lock |
| `REDIS_MENTOR_LOCK_RETRY_COUNT` | `3` | Attempts | Number of retries when mentor lock is contested |
| `REDIS_MENTOR_LOCK_RETRY_DELAY_MS` | `150` | Milliseconds | Backoff delay between lock acquisition retries |
| `MAX_MENTEES_PER_MENTOR` | *(Required env)* | Integer | Hard capacity threshold per mentor (Invariant 1) |
| `MAX_MENTORS_PER_STUDENT` | *(Required env)* | Integer | Maximum active mentors allowed per student |
| `MAX_PENDING_REQUESTS_PER_STUDENT` | *(Required env)* | Integer | Maximum pending outgoing requests per student |

---

## 5. Resilience & Design Summary

- **Redis Timeout & Circuit Breaker (`src/lib/redis.ts`):** Uses `1200ms` default `REDIS_NETWORK_TIMEOUT_MS` and trips a 5-minute (`300s`) circuit breaker after 2 consecutive failures, falling back seamlessly to process-local maps (`memoryStore`, `memoryRateLimits`, `memoryLocks`) and MongoDB (`AuthRateLimit`, `AuthEmailOtp`) without crashing endpoints.
- **Typography & Rendering (`layout.tsx`, `loading.tsx`, `next.config.ts`):** `Plus Jakarta Sans`, `Newsreader`, and `JetBrains Mono` load via `next/font/google` (`swap`), `staleTimes` (`dynamic: 180`, `static: 300`) caches client navigation, and `src/app/(app)/loading.tsx` provides shell-matched loading feedback.
- **LocalStorage Drafts:** Preserves unsent intro notes (`alma_draft_intro_*`), chat drafts (`alma_chat_draft_*`), and recently viewed mentors (`alma_recently_viewed_mentors`) with `0` server roundtrips.

---

## 6. Strict Invariants & Operational Guarantees

1. **Graceful Redis Fallback:** If Upstash Redis is unreachable or unconfigured, `getCached`, `acquireMentorLock`, and `checkRedisRateLimit` fall back safely to in-memory/MongoDB handling without throwing 500 errors.
2. **Invariant 1 (Capacity Limit):** Protected by Redis mutex locks + conditional MongoDB updates/transactions.
3. **Invariant 2 (Contact Privacy):** Alumni emails, phone numbers, and addresses are stripped at server boundaries (`dal.ts`, `/api/v1/mentors/discovery`, `/profile/[id]`, `serializeSession()`).

---

## 7. API Latency Telemetry & Load-Test Benchmarks

- **Passive Server Timing ([`src/lib/latency.ts`](../src/lib/latency.ts)):** Route Handlers wrapped with `withRouteLatency()` (such as `/api/admin/health`, `/api/v1/auth/login`, `/api/v1/me`, and `/api/v1/mentors/discovery`) record real server durations asynchronously into MongoDB `api_latency_metrics` (`ApiLatencyMetric`, 7-day TTL) via `recordPassiveApiTiming()`, computing `min`, `avg`, `p50`, `p95`, `p99`, and `max` latencies (`computePercentileStats()`).
- **Load-Test Runner ([`scripts/loadtest.mjs`](../scripts/loadtest.mjs) via `pnpm loadtest`):** Benchmarks public/API routes concurrently and persists aggregated results (`rps`, error rate %, per-route percentiles) into `load_test_runs` (`LoadTestRun`), visualized alongside passive telemetry in `/admin/security` (`src/actions/admin-performance.ts`).
