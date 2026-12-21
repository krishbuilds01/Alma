export interface StructuredLogPayload {
  timestamp: string;
  level: "info" | "warn" | "error" | "critical";
  category: string;
  action: string;
  message: string;
  actorId?: string;
  actorRole?: string;
  actorEmail?: string;
  institutionId?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
}

const LOKI_BATCH_INTERVAL_MS = 2_000;
const LOKI_BATCH_MAX_EVENTS = 20;
const LOKI_QUEUE_MAX_EVENTS = 1_000;
const LOKI_MAX_BATCH_BYTES = 256 * 1024;
const LOKI_RETRY_MAX_ATTEMPTS = 3;

function lokiFlushIntervalMs(): number {
  return boundedIntegerEnv("GRAFANA_LOKI_FLUSH_INTERVAL_MS", LOKI_BATCH_INTERVAL_MS, 100, 30_000);
}

function getLokiPushEndpoint(): string | null {
  const rawUrl = process.env.GRAFANA_LOKI_URL?.trim();
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    const path = url.pathname.replace(/\/+$/, "");
    url.pathname = path.endsWith("/loki/api/v1/push") ? path : `${path}/loki/api/v1/push`;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

const SENSITIVE_LOG_KEY = /password|passwd|token|secret|authorization|cookie|session|api.?key|credential/i;
const SENSITIVE_LOG_TEXT = /\bBearer\s+[A-Za-z0-9._~+/-]+=*|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|\b(?:glc|glsa|gh[pousr]|xox[baprs]|re)_[A-Za-z0-9_-]{12,}|\bsk-[A-Za-z0-9_-]{16,}|(["']?(?:password|passwd|access[_ -]?token|refresh[_ -]?token|token|secret|api[_-]?key|authorization|cookie|session(?:id)?)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi;

function redactLogText(value: string): string {
  return value
    .replace(/(authorization\s*[:=]\s*)(?:Bearer|Basic)\s+[^\s,;]+/gi, "$1[REDACTED]")
    .replace(SENSITIVE_LOG_TEXT, (match, assignment: string | undefined) =>
    assignment ? `${assignment}[REDACTED]` : "[REDACTED]"
  );
}

function sanitizeLogValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return redactLogText(value).slice(0, 4_000);
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return "[OMITTED]";
  if (value === null || typeof value !== "object") return value;
  if (depth >= 6 || seen.has(value)) return "[OMITTED]";
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => sanitizeLogValue(item, depth + 1, seen));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).slice(0, 100).map(([key, item]) => [
      key,
      SENSITIVE_LOG_KEY.test(key) ? "[REDACTED]" : sanitizeLogValue(item, depth + 1, seen),
    ])
  );
}

/** Redacts common credential fields before logs reach any destination. */
export function sanitizeStructuredLogPayload<T extends StructuredLogPayload>(payload: T): T {
  return {
    ...payload,
    action: redactLogText(payload.action),
    message: redactLogText(payload.message),
    actorEmail: payload.actorEmail ? redactLogText(payload.actorEmail) : undefined,
    metadata: payload.metadata ? sanitizeLogValue(payload.metadata) as Record<string, unknown> : undefined,
  };
}

export function isGrafanaLokiConfigured(): boolean {
  return Boolean(
    getLokiPushEndpoint() &&
      process.env.GRAFANA_LOKI_USER?.trim() &&
      process.env.GRAFANA_LOKI_API_KEY?.trim()
  );
}

/**
 * Checks Loki readiness without requiring logs:read or writing a dummy event.
 * The /admin/logs test action records a real event to verify write credentials.
 */
export async function probeGrafanaLoki(): Promise<{
  status: "healthy" | "degraded" | "down" | "unconfigured";
  latencyMs?: number;
  detail: string;
}> {
  const pushEndpoint = getLokiPushEndpoint();
  const rawUrl = process.env.GRAFANA_LOKI_URL?.trim();
  const user = process.env.GRAFANA_LOKI_USER?.trim();
  const apiKey = process.env.GRAFANA_LOKI_API_KEY?.trim();

  if (!rawUrl || !user || !apiKey) {
    return {
      status: "unconfigured",
      detail: "GRAFANA_LOKI_* env vars unset; logging to stdout & MongoDB only.",
    };
  }
  if (!pushEndpoint) {
    return {
      status: "unconfigured",
      detail: "GRAFANA_LOKI_URL must be a valid HTTP(S) endpoint without embedded credentials or query parameters.",
    };
  }

  const base = pushEndpoint.replace(/\/loki\/api\/v1\/push$/, "");
  // /ready does not require logs:read, unlike /loki/api/v1/labels. The explicit
  // Send Test Log action verifies write credentials through /loki/api/v1/push.
  const probeUrl = `${base}/ready`;
  const start = Date.now();

  try {
    const res = await fetch(probeUrl, {
      method: "GET",
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    const latencyMs = Date.now() - start;

    if (res.ok) {
      return {
        status: latencyMs > 1500 ? "degraded" : "healthy",
        latencyMs,
        detail: `Loki endpoint ready (${base.replace(/^https?:\/\//, "")}); write credentials are verified when logs are pushed.`,
      };
    }

    return {
      status: "degraded",
      latencyMs,
      detail: `Loki readiness endpoint returned HTTP ${res.status}.`,
    };
  } catch (err) {
    return {
      status: "down",
      latencyMs: Date.now() - start,
      detail: err instanceof Error ? err.message : "Grafana Loki unreachable.",
    };
  }
}

/**
 * Emits a structured JSON log line to stdout/stderr so platform log drains
 * capture operational events even if MongoDB is unavailable.
 */
export function emitStdoutJsonLog(payload: StructuredLogPayload): void {
  const safePayload = sanitizeStructuredLogPayload(payload);
  const line = JSON.stringify({
    service: "alma",
    env: process.env.NODE_ENV || "development",
    ...safePayload,
  });

  if (safePayload.level === "error" || safePayload.level === "critical") {
    console.error(line);
  } else if (safePayload.level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

const pendingLokiLogs: StructuredLogPayload[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let flushInProgress: Promise<void> | undefined;
let droppedLokiEvents = 0;
const diagnosticCounts = new Map<string, number>();

function boundedIntegerEnv(name: string, fallback: number, min: number, max: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function writeLokiDiagnostic(event: string, detail: string): void {
  // Diagnostics stay on stderr to avoid recursively entering writeSystemLog().
  const count = (diagnosticCounts.get(event) ?? 0) + 1;
  diagnosticCounts.set(event, count);
  if (count > 1 && count % 100 !== 0) return;
  console.error(JSON.stringify({ service: "alma", category: "integration", action: event, detail }));
}

function scheduleLokiFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    void flushLokiBatch();
  }, lokiFlushIntervalMs());
  // Do not keep a short-lived server process alive solely for log shipping.
  if (typeof flushTimer === "object" && "unref" in flushTimer) {
    flushTimer.unref();
  }
}

function makeLokiStream(payload: StructuredLogPayload): Record<string, string> {
  return {
    app: "alma",
    env: process.env.NODE_ENV || "development",
    level: payload.level,
    category: payload.category,
  };
}

function buildBatchBody(payloads: StructuredLogPayload[]): string {
  const streams = new Map<
    string,
    { stream: Record<string, string>; values: [string, string][] }
  >();

  for (const payload of payloads) {
    const stream = makeLokiStream(payload);
    const key = JSON.stringify(stream);
    const entry = streams.get(key) ?? { stream, values: [] };
    const parsedTimestamp = Date.parse(payload.timestamp);
    const timestampMs = Number.isFinite(parsedTimestamp) ? parsedTimestamp : Date.now();
    entry.values.push([
      (BigInt(timestampMs) * BigInt(1_000_000)).toString(),
      JSON.stringify(payload),
    ]);
    streams.set(key, entry);
  }

  return JSON.stringify({
    streams: Array.from(streams.values(), ({ stream, values }) => ({ stream, values })),
  });
}

function getRetryDelayMs(response: Response | undefined, attempt: number): number {
  const retryAfter = response?.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const dateDelay = Date.parse(retryAfter) - Date.now();
    const delay = Number.isFinite(seconds) ? seconds * 1_000 : dateDelay;
    if (Number.isFinite(delay) && delay > 0) return Math.min(delay, 2_000);
  }
  const backoff = Math.min(250 * 2 ** attempt, 2_000);
  return backoff + Math.floor(Math.random() * Math.max(1, backoff * 0.25));
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendLokiBatch(body: string, count: number, endpoint: string, user: string, apiKey: string): Promise<void> {
  const authHeader = `Basic ${Buffer.from(`${user}:${apiKey}`).toString("base64")}`;
  for (let attempt = 0; attempt < LOKI_RETRY_MAX_ATTEMPTS; attempt += 1) {
    let response: Response | undefined;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: authHeader },
        body,
        signal: AbortSignal.timeout(2500),
      });
      if (response.ok) return;
      await response.body?.cancel().catch(() => undefined);

      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      if (!retryable) {
        const hint = response.status === 401
          ? "Check the numeric Loki instance ID and access policy token."
          : response.status === 403
            ? "Check that the access policy token has logs:write scope."
            : response.status === 400
              ? "Loki rejected the push payload (HTTP 400)."
              : `Loki rejected the push (HTTP ${response.status}).`;
        writeLokiDiagnostic("LOKI_PUSH_REJECTED", `${hint} ${count} event(s) were not delivered.`);
        return;
      }
    } catch {
      // Network and timeout failures are transient and receive bounded retries.
    }

    if (attempt + 1 < LOKI_RETRY_MAX_ATTEMPTS) {
      await wait(getRetryDelayMs(response, attempt));
    }
  }
  writeLokiDiagnostic("LOKI_PUSH_FAILED", `Transient delivery failed after ${LOKI_RETRY_MAX_ATTEMPTS} attempts for ${count} event(s).`);
}

/** Flushes all queued log events in one Loki push request. */
export async function flushLokiBatch(): Promise<void> {
  if (flushInProgress) {
    await flushInProgress;
    if (pendingLokiLogs.length > 0) return flushLokiBatch();
    return;
  }

  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = undefined;
  }

  if (pendingLokiLogs.length === 0) return;

  const endpoint = getLokiPushEndpoint();
  const user = process.env.GRAFANA_LOKI_USER?.trim();
  const apiKey = process.env.GRAFANA_LOKI_API_KEY?.trim();
  if (!endpoint || !user || !apiKey) return;

  const maxEvents = boundedIntegerEnv("GRAFANA_LOKI_BATCH_SIZE", LOKI_BATCH_MAX_EVENTS, 1, 100);
  const maxBytes = boundedIntegerEnv("GRAFANA_LOKI_MAX_BATCH_BYTES", LOKI_MAX_BATCH_BYTES, 1_024, 1_048_576);
  const batch: StructuredLogPayload[] = [];
  let body = "";
  while (batch.length < maxEvents && pendingLokiLogs.length > 0) {
    const candidate = [...batch, pendingLokiLogs[0]];
    const candidateBody = buildBatchBody(candidate);
    if (Buffer.byteLength(candidateBody, "utf8") > maxBytes) {
      if (batch.length === 0) {
        pendingLokiLogs.shift();
        droppedLokiEvents += 1;
        writeLokiDiagnostic("LOKI_EVENT_TOO_LARGE", `One event exceeded the ${maxBytes}-byte batch limit and was dropped.`);
        continue;
      }
      break;
    }
    batch.push(pendingLokiLogs.shift()!);
    body = candidateBody;
  }
  if (batch.length === 0) return;

  flushInProgress = sendLokiBatch(body, batch.length, endpoint, user, apiKey)
    .finally(() => { flushInProgress = undefined; });

  await flushInProgress;
  if (pendingLokiLogs.length > 0) scheduleLokiFlush();
}

/**
 * Queues a structured event for non-blocking delivery to Grafana Loki.
 * Flushes after two seconds by default or when the configured batch size is reached.
 */
export async function pushToGrafanaLoki(
  payload: StructuredLogPayload
): Promise<void> {
  if (!isGrafanaLokiConfigured()) return;

  const safePayload = sanitizeStructuredLogPayload(payload);

  const maxQueueEvents = boundedIntegerEnv("GRAFANA_LOKI_MAX_QUEUE_EVENTS", LOKI_QUEUE_MAX_EVENTS, 20, 10_000);
  if (pendingLokiLogs.length >= maxQueueEvents) {
    droppedLokiEvents += 1;
    writeLokiDiagnostic("LOKI_QUEUE_OVERFLOW", `Queue limit reached; dropped event (${droppedLokiEvents} total).`);
    return;
  }

  pendingLokiLogs.push(safePayload);
  const maxEvents = boundedIntegerEnv("GRAFANA_LOKI_BATCH_SIZE", LOKI_BATCH_MAX_EVENTS, 1, 100);
  if (pendingLokiLogs.length >= maxEvents) {
    await flushLokiBatch();
    return;
  }
  scheduleLokiFlush();
}

