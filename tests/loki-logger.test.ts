import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import {
  flushLokiBatch,
  probeGrafanaLoki,
  pushToGrafanaLoki,
  sanitizeStructuredLogPayload,
  type StructuredLogPayload,
} from "../src/lib/loki-logger";

const envKeys = [
  "GRAFANA_LOKI_URL",
  "GRAFANA_LOKI_USER",
  "GRAFANA_LOKI_API_KEY",
  "GRAFANA_LOKI_BATCH_SIZE",
  "GRAFANA_LOKI_MAX_BATCH_BYTES",
  "GRAFANA_LOKI_MAX_QUEUE_EVENTS",
  "GRAFANA_LOKI_FLUSH_INTERVAL_MS",
] as const;
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]));
const originalFetch = globalThis.fetch;
const originalConsoleError = console.error;

function payload(overrides: Partial<StructuredLogPayload> = {}): StructuredLogPayload {
  return {
    timestamp: "2026-06-01T12:30:00.123Z",
    level: "error",
    category: "system",
    action: "TEST_EVENT",
    message: "test event",
    ...overrides,
  };
}

beforeEach(() => {
  process.env.GRAFANA_LOKI_URL = "https://logs.example.test/";
  process.env.GRAFANA_LOKI_USER = "123456";
  process.env.GRAFANA_LOKI_API_KEY = "test-token";
  delete process.env.GRAFANA_LOKI_BATCH_SIZE;
  delete process.env.GRAFANA_LOKI_MAX_BATCH_BYTES;
  delete process.env.GRAFANA_LOKI_MAX_QUEUE_EVENTS;
  delete process.env.GRAFANA_LOKI_FLUSH_INTERVAL_MS;
  console.error = () => undefined;
});

afterEach(async () => {
  await flushLokiBatch();
  globalThis.fetch = originalFetch;
  console.error = originalConsoleError;
  for (const key of envKeys) {
    const value = originalEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("push builds Loki endpoint, Basic auth, low-cardinality labels, and safe nanosecond timestamps", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(null, { status: 204 });
  };

  await pushToGrafanaLoki(payload({ institutionId: "TENANT-44" }));
  await pushToGrafanaLoki(payload({ timestamp: "not-a-date", action: "INVALID_TIME" }));
  await flushLokiBatch();

  assert.equal(requestUrl, "https://logs.example.test/loki/api/v1/push");
  assert.equal(new Headers(requestInit?.headers).get("authorization"), `Basic ${Buffer.from("123456:test-token").toString("base64")}`);
  const body = JSON.parse(String(requestInit?.body)) as { streams: Array<{ stream: Record<string, string>; values: string[][] }> };
  assert.deepEqual(Object.keys(body.streams[0].stream).sort(), ["app", "category", "env", "level"]);
  assert.equal(body.streams[0].values[0][0], "1780317000123000000");
  assert.equal(JSON.parse(body.streams[0].values[0][1]).institutionId, "TENANT-44");
  assert.match(body.streams[0].values[1][0], /^\d{19}$/);
});

test("an empty flush does not make an HTTP request", async () => {
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return new Response(null, { status: 204 });
  };
  await flushLokiBatch();
  assert.equal(requests, 0);
});

test("flushes at the configured event count in one request", async () => {
  process.env.GRAFANA_LOKI_BATCH_SIZE = "20";
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return new Response(null, { status: 204 });
  };

  for (let index = 0; index < 20; index += 1) {
    await pushToGrafanaLoki(payload({ message: `event ${index}` }));
  }
  await flushLokiBatch();
  assert.equal(requests, 1);
});

test("retries 5xx responses and does not retry permanent authorization failures", async () => {
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    return attempts === 1 ? new Response("server error", { status: 503 }) : new Response(null, { status: 204 });
  };
  await pushToGrafanaLoki(payload());
  await flushLokiBatch();
  assert.equal(attempts, 2);

  for (const status of [400, 401, 403]) {
    attempts = 0;
    globalThis.fetch = async () => {
      attempts += 1;
      return new Response("denied", { status });
    };
    await pushToGrafanaLoki(payload());
    await flushLokiBatch();
    assert.equal(attempts, 1);
  }
});

test("retries rate limiting and honors Retry-After", async () => {
  let attempts = 0;
  const start = Date.now();
  globalThis.fetch = async () => {
    attempts += 1;
    return attempts === 1
      ? new Response("rate limited", { status: 429, headers: { "Retry-After": "1" } })
      : new Response(null, { status: 204 });
  };
  await pushToGrafanaLoki(payload());
  await flushLokiBatch();
  assert.equal(attempts, 2);
  assert.ok(Date.now() - start >= 900);
});

test("retries network timeouts a bounded number of times", async () => {
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    throw new Error("simulated timeout");
  };
  await pushToGrafanaLoki(payload());
  await flushLokiBatch();
  assert.equal(attempts, 3);
});

test("rejects invalid endpoints and readiness does not require logs:read", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response("ready", { status: 200 });
  };
  const result = await probeGrafanaLoki();
  assert.equal(result.status, "healthy");
  assert.equal(requestUrl, "https://logs.example.test/ready");
  assert.equal(new Headers(requestInit?.headers).has("authorization"), false);

  process.env.GRAFANA_LOKI_URL = "javascript:alert(1)";
  assert.equal((await probeGrafanaLoki()).status, "unconfigured");
});

test("redacts credential keys, bearer tokens, and JWTs", () => {
  const safe = sanitizeStructuredLogPayload(payload({
    message: "Authorization: Bearer abc.def and token=secret-value",
    metadata: { password: "hidden", nested: { value: "eyJabc.def.ghi" } },
  }));
  assert.equal(safe.message.includes("abc.def"), false);
  assert.equal(safe.message.includes("secret-value"), false);
  assert.deepEqual(safe.metadata, { password: "[REDACTED]", nested: { value: "[REDACTED]" } });
});

test("drops events larger than the configured payload limit", async () => {
  process.env.GRAFANA_LOKI_MAX_BATCH_BYTES = "1024";
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return new Response(null, { status: 204 });
  };
  await pushToGrafanaLoki(payload({ message: "x".repeat(2_000) }));
  await flushLokiBatch();
  assert.equal(requests, 0);
});

test("bounds the queue and sends events arriving during a flush in a later batch", async () => {
  process.env.GRAFANA_LOKI_MAX_QUEUE_EVENTS = "20";
  process.env.GRAFANA_LOKI_BATCH_SIZE = "100";
  let releaseFirst!: (response: Response) => void;
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    if (requests === 1) return new Promise<Response>((resolve) => { releaseFirst = resolve; });
    return new Response(null, { status: 204 });
  };

  for (let index = 0; index < 20; index += 1) await pushToGrafanaLoki(payload({ message: `queued ${index}` }));
  const firstFlush = flushLokiBatch();
  await Promise.resolve();
  await pushToGrafanaLoki(payload({ message: "arrived during flush" }));
  const concurrentFlush = flushLokiBatch();
  releaseFirst(new Response(null, { status: 204 }));
  await Promise.all([firstFlush, concurrentFlush]);
  assert.equal(requests, 2);

  for (let index = 0; index < 21; index += 1) await pushToGrafanaLoki(payload({ message: `overflow ${index}` }));
  await flushLokiBatch();
  assert.equal(requests, 3);
});
