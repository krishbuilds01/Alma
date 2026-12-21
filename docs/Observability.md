# Alma logging and Loki operations

Alma sends system events to three destinations:

- **MongoDB `system_logs`** is the durable 30-day application/admin history shown in `/admin/logs` and used for JSON/CSV export.
- **JSON stdout/stderr** is emitted synchronously so the hosting platform can collect it. Common credential fields and token patterns are redacted before output.
- **Grafana Cloud Loki** is a best-effort operational copy. Long-running Node deployments batch in memory; Vercel schedules delivery with Next.js `after()` so the invocation can finish the push after returning its response. Loki delivery is not guaranteed if the hosting process terminates or the bounded retries fail; MongoDB remains the durable in-app history.

## Grafana Cloud credentials

Set these server-only variables in `.env.local` and in the deployment's environment settings. Never use `NEXT_PUBLIC_` names for them.

```env
GRAFANA_LOKI_URL=https://logs-prod-<region>.grafana.net
GRAFANA_LOKI_USER=<numeric Loki instance ID>
GRAFANA_LOKI_API_KEY=<Cloud Access Policy token with logs:write>
GRAFANA_LOKI_BATCH_SIZE=20
GRAFANA_LOKI_MAX_BATCH_BYTES=262144
GRAFANA_LOKI_MAX_QUEUE_EVENTS=1000
GRAFANA_LOKI_FLUSH_INTERVAL_MS=2000
```

Find the exact push URL and numeric instance ID in Grafana Cloud Portal under **Connections → Cloud Logs → Details**. Use an Access Policy token scoped to `logs:write`; the application readiness check calls `/ready` and does not need `logs:read`. The `/admin/logs` test action records a test event, but its readiness result does not independently confirm that the write token was accepted. Check Grafana Explore for ingestion after testing.

Batch size is bounded to 1–100 events, batch bytes to 1 KiB–1 MiB, queue size to 20–10,000 events, and flush interval to 100–30,000 ms. Defaults are 20 events, 256 KiB, 1,000 queued events, and 2 seconds. Transient network errors, HTTP 408, 429, and 5xx responses receive at most three attempts with backoff and `Retry-After`; 400, 401, and 403 responses are reported to stderr and dropped from the Loki queue. MongoDB records remain available. Queue overflow and oversize events are reported directly to stderr without recursively creating logs.

Vercel delivery is still best-effort: `after()` extends the invocation for the push, but an exhausted function duration or failed request can prevent Loki ingestion. On Render or another long-running Node host, batching uses a process-local bounded queue and timer; shutdown can also discard queued events. stdout and MongoDB provide independent fallback history.

## Loki labels and LogQL

Loki labels are deliberately limited to `app`, `env`, `level`, and `category`. Institution IDs, actor IDs, emails, request IDs, messages, and metadata stay in the JSON log body to avoid high-cardinality indexes. Categories and levels come from the system-log model's controlled enums.

```logql
{app="alma", env="production", level=~"error|critical"}
{app="alma", category="auth"} | json
{app="alma"} | json | action=~".*API.*FAIL.*"
{app="alma", env="production"} | json | line_format "{{.timestamp}} {{.level}} {{.action}}: {{.message}}"
```

## Troubleshooting

- **401:** confirm `GRAFANA_LOKI_USER` is the numeric Loki instance ID and rotate/check the Access Policy token.
- **403:** grant the token `logs:write` for push requests.
- **400:** check that the configured URL is the stack's Loki endpoint and inspect recent stderr diagnostics for payload-size drops.
- **No logs in Explore:** confirm deployment variables are set, select the matching `env`, and allow up to the configured flush interval. Inspect host stdout/stderr for `LOKI_PUSH_*`, `LOKI_QUEUE_OVERFLOW`, or `LOKI_EVENT_TOO_LARGE` diagnostics.
- **Readiness is healthy but pushes fail:** `/ready` checks the Loki endpoint only. It intentionally does not use `/loki/api/v1/labels`, which requires a separate `logs:read` scope.

---

## App-Wide Error Capture, Auth Logging & Latency Telemetry

Beyond Grafana Cloud Loki forwarding inside [`writeSystemLog()`](../src/lib/models/SystemLog.ts), Alma wires automated telemetry across Next.js App Router API handlers:

1. **System Admin Health & Diagnostics (`GET /api/admin/health` & `/admin/health`):**
   - [`src/lib/admin-health.ts`](../src/lib/admin-health.ts) (`collectAdminHealthSnapshot`) runs parallel live probes for MongoDB Atlas (`db.stats()` + ping), Upstash Redis, FastAPI BGE ML service, Resend configuration, Cloudinary (`cloudinary.api.ping()`), Pusher configuration, and Grafana Cloud Loki (`/ready`), alongside Node runtime memory and Render deployment metadata.
   - [`src/app/api/admin/health/route.ts`](../src/app/api/admin/health/route.ts) restricts live health snapshots strictly to `isAdminRole`, disables caching (`no-store`), returns `503` when `overallStatus === "critical"`, and wraps execution with `withRouteLatency()`.
2. **Global Unhandled Route Exception Capture ([`src/instrumentation.ts`](../src/instrumentation.ts) + [`src/lib/api-error-logging.ts`](../src/lib/api-error-logging.ts)):**
   - `onRequestError` captures unhandled exceptions escaping Node.js Route Handlers (`context.routeType === "route"`), extracts a safe `x-request-id` and verified cookie actor context (omitting `/auth/*` actors), redacts credentials via `sanitizeStructuredLogPayload`, deduplicates per error object via `WeakSet`, and persists `API_UNEXPECTED_EXCEPTION` records into `system_logs` + Loki without altering response codes.
   - Expected client `4xx` / `ZodError` validations are intentionally skipped by `isExpectedApiClientError()`.
3. **Structured Auth Event Auditing ([`src/lib/auth-event-logger.ts`](../src/lib/auth-event-logger.ts)):**
   - `recordAuthEvent()` writes credential-free audit events (`AUTH_LOGIN_SUCCEEDED`, `AUTH_LOGIN_INVALID_CREDENTIALS`, `AUTH_LOGIN_ACCESS_DENIED`, `AUTH_LOGIN_RATE_LIMITED`, `AUTH_LOGOUT_SUCCEEDED`, `AUTH_LOGOUT_FAILED`, `AUTH_PASSWORD_RESET_*`, `AUTH_SESSION_ACCESS_REJECTED`, `AUTH_SESSION_REFRESH_REJECTED`) to `system_logs` with `category: "auth"`.
4. **API Latency & Load-Test Benchmarks ([`src/lib/latency.ts`](../src/lib/latency.ts) & [`scripts/loadtest.mjs`](../scripts/loadtest.mjs)):**
   - `withRouteLatency()` wraps Route Handlers with both `withApiErrorLogging` and non-blocking `recordPassiveApiTiming()`, persisting passive sample durations to `api_latency_metrics` (7-day MongoDB TTL).
   - Aggregated `min` / `avg` / `p50` / `p95` / `p99` / `max` metrics and `scripts/loadtest.mjs` benchmark runs (`load_test_runs`) are surfaced to System Administrators on `/admin/security` via [`src/actions/admin-performance.ts`](../src/actions/admin-performance.ts).
5. **Cross-References:** See [`SECURITY_RBAC.md`](./SECURITY_RBAC.md) for security event enforcement and [`performance.md`](./performance.md) §7 for latency benchmarks.
