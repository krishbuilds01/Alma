import assert from "node:assert/strict";
import { test } from "node:test";
import { logApiException, withApiErrorLogging } from "../src/lib/api-error-logging";
import { recordAuthEvent } from "../src/lib/auth-event-logger";
import { sanitizeStructuredLogPayload } from "../src/lib/loki-logger";
import type { StructuredLogPayload } from "../src/lib/loki-logger";

type LogEntry = Parameters<typeof import("../src/lib/models/SystemLog").writeSystemLog>[0];

function createWriter(entries: LogEntry[]) {
  return async (entry: LogEntry) => {
    entries.push(entry);
  };
}

test("invalid and successful login events use safe actor and severity fields", async () => {
  const entries: LogEntry[] = [];
  const writer = createWriter(entries);

  await recordAuthEvent({ kind: "login_invalid_credentials", requestId: "req-1", method: "password" }, writer);
  await recordAuthEvent({
    kind: "login_succeeded",
    requestId: "req-2",
    method: "password",
    actor: { userId: "user-7", role: "student", institutionId: "INST-2" },
  }, writer);

  assert.equal(entries[0].level, "warn");
  assert.equal(entries[0].actorId, undefined);
  assert.equal(entries[0].action, "AUTH_LOGIN_INVALID_CREDENTIALS");
  assert.equal(entries[1].level, "info");
  assert.equal(entries[1].actorId, "user-7");
  assert.equal(entries[1].institutionId, "INST-2");
});

test("logout and unexpected auth exceptions are classified without credential data", async () => {
  const entries: LogEntry[] = [];
  const writer = createWriter(entries);
  await recordAuthEvent({ kind: "logout_succeeded", requestId: "req-3" }, writer);
  await logApiException(
    new Error("authorization: Bearer abc.def password=secret-value"),
    { route: "/api/v1/auth/login", method: "POST" },
    writer
  );

  assert.equal(entries[0].action, "AUTH_LOGOUT_SUCCEEDED");
  assert.equal(entries[0].level, "info");
  assert.equal(entries[1].action, "API_UNEXPECTED_EXCEPTION");
  assert.equal(entries[1].category, "auth");
  assert.equal(entries[1].level, "error");
  const safe = sanitizeStructuredLogPayload(entries[1] as unknown as StructuredLogPayload);
  const serialized = JSON.stringify(safe);
  assert.equal(serialized.includes("abc.def"), false);
  assert.equal(serialized.includes("secret-value"), false);
});

test("unexpected API exceptions are logged once and validation responses remain quiet", async () => {
  const entries: LogEntry[] = [];
  const writer = createWriter(entries);
  const request = new Request("https://alma.test/api/v1/example?token=query-secret", {
    method: "POST",
    headers: { "x-request-id": "request-42", authorization: "Bearer header-secret" },
  });

  const validationHandler = withApiErrorLogging(
    "/api/v1/example",
    "POST",
    async () => Response.json({ error: "Invalid input" }, { status: 400 }),
    writer
  );
  assert.equal((await validationHandler(request)).status, 400);
  assert.equal(entries.length, 0);

  const expectedValidationError = Object.assign(new Error("Invalid request shape"), { status: 400 });
  const throwingValidationHandler = withApiErrorLogging(
    "/api/v1/example",
    "POST",
    async () => { throw expectedValidationError; },
    writer
  );
  await assert.rejects(throwingValidationHandler(request), expectedValidationError);
  await logApiException(expectedValidationError, { route: "/api/v1/example", method: "POST" }, writer);
  assert.equal(entries.length, 0);

  const failure = new Error("unexpected failure with token=body-secret");
  const failingHandler = withApiErrorLogging(
    "/api/v1/example",
    "POST",
    async () => { throw failure; },
    writer
  );
  await assert.rejects(failingHandler(request), failure);
  await logApiException(failure, {
    route: "/api/v1/example",
    method: "POST",
    requestId: "request-42",
  }, writer);

  assert.equal(entries.length, 1);
  assert.equal(entries[0].level, "error");
  assert.equal(entries[0].action, "API_UNEXPECTED_EXCEPTION");
  assert.equal(entries[0].requestId, "request-42");
  const safe = sanitizeStructuredLogPayload(entries[0] as unknown as StructuredLogPayload);
  const serialized = JSON.stringify(safe);
  assert.equal(serialized.includes("query-secret"), false);
  assert.equal(serialized.includes("header-secret"), false);
  assert.equal(serialized.includes("body-secret"), false);
});

test("logging failures do not break auth flows or the original API exception", async () => {
  const brokenWriter = async () => { throw new Error("logging unavailable"); };
  await assert.doesNotReject(recordAuthEvent({ kind: "logout_succeeded" }, brokenWriter));

  const originalError = new Error("route failed");
  const handler = withApiErrorLogging("/api/v1/example", "GET", async () => {
    throw originalError;
  }, brokenWriter);
  await assert.rejects(handler(new Request("https://alma.test/api/v1/example")), originalError);
});
