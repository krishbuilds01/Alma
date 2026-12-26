import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkMlServiceHealth,
  getConfiguredMlServiceUrl,
  getMlServiceUrl,
  probeMlServiceHealth,
} from "@/lib/recommendation/embedding";

test("ML URL resolution honors the legacy alias and uses the same URL for health requests", async () => {
  const previousAlmaUrl = process.env.ALMA_ML_SERVICE_URL;
  const previousLegacyUrl = process.env.ML_SERVICE_URL;
  const previousFetch = globalThis.fetch;

  try {
    delete process.env.ALMA_ML_SERVICE_URL;
    process.env.ML_SERVICE_URL = "https://ml.example.test/";
    assert.equal(getConfiguredMlServiceUrl(), "https://ml.example.test");
    assert.equal(getMlServiceUrl(), "https://ml.example.test");

    let requestedUrl = "";
    globalThis.fetch = (async (input) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify({ status: "ok", model_loaded: true, database_ok: true }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;

    assert.equal((await probeMlServiceHealth()).healthy, true);
    assert.equal(requestedUrl, "https://ml.example.test/api/health");
    assert.equal(await checkMlServiceHealth(), true);
  } finally {
    if (previousAlmaUrl === undefined) delete process.env.ALMA_ML_SERVICE_URL;
    else process.env.ALMA_ML_SERVICE_URL = previousAlmaUrl;
    if (previousLegacyUrl === undefined) delete process.env.ML_SERVICE_URL;
    else process.env.ML_SERVICE_URL = previousLegacyUrl;
    globalThis.fetch = previousFetch;
  }
});

test("ALMA_ML_SERVICE_URL takes precedence and missing configuration is explicit", () => {
  const previousAlmaUrl = process.env.ALMA_ML_SERVICE_URL;
  const previousLegacyUrl = process.env.ML_SERVICE_URL;
  const previousVercel = process.env.VERCEL;
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    Reflect.set(process.env, "NODE_ENV", "test");
    delete process.env.VERCEL;
    process.env.ALMA_ML_SERVICE_URL = "https://alma-ml.example.test/";
    process.env.ML_SERVICE_URL = "https://legacy-ml.example.test";
    assert.equal(getConfiguredMlServiceUrl(), "https://alma-ml.example.test");

    delete process.env.ALMA_ML_SERVICE_URL;
    delete process.env.ML_SERVICE_URL;
    assert.equal(getConfiguredMlServiceUrl(), null);
    assert.equal(getMlServiceUrl(), "http://127.0.0.1:8000");

    // No implicit production default: unconfigured stays null (heuristic fallback).
    process.env.VERCEL = "1";
    Reflect.set(process.env, "NODE_ENV", "production");
    assert.equal(getConfiguredMlServiceUrl(), null);
    assert.equal(getMlServiceUrl(), null);

    // With a secret set, non-loopback http is refused; https is accepted.
    const previousSecret = process.env.ALMA_ML_INTERNAL_SECRET;
    try {
      process.env.ALMA_ML_INTERNAL_SECRET = "test-secret";
      process.env.ALMA_ML_SERVICE_URL = "http://ml.example.test";
      assert.equal(getConfiguredMlServiceUrl(), null);
      process.env.ALMA_ML_SERVICE_URL = "https://ml.example.test";
      assert.equal(getConfiguredMlServiceUrl(), "https://ml.example.test");
    } finally {
      if (previousSecret === undefined) delete process.env.ALMA_ML_INTERNAL_SECRET;
      else process.env.ALMA_ML_INTERNAL_SECRET = previousSecret;
    }
  } finally {
    if (previousAlmaUrl === undefined) delete process.env.ALMA_ML_SERVICE_URL;
    else process.env.ALMA_ML_SERVICE_URL = previousAlmaUrl;
    if (previousLegacyUrl === undefined) delete process.env.ML_SERVICE_URL;
    else process.env.ML_SERVICE_URL = previousLegacyUrl;
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
    if (previousNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Reflect.set(process.env, "NODE_ENV", previousNodeEnv);
  }
});

test("ML health probe reports HTTP, model, database, and connection failures", async () => {
  const previousAlmaUrl = process.env.ALMA_ML_SERVICE_URL;
  const previousFetch = globalThis.fetch;
  try {
    process.env.ALMA_ML_SERVICE_URL = "https://ml.example.test";

    globalThis.fetch = (async () => new Response("unavailable", { status: 503 })) as typeof fetch;
    assert.match((await probeMlServiceHealth()).detail, /HTTP 503/);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ status: "degraded", model_loaded: true, database_ok: false }), {
        status: 200,
      })) as typeof fetch;
    assert.match((await probeMlServiceHealth()).detail, /database_ok=false/);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ status: "ok", model_loaded: false, database_ok: true }), {
        status: 200,
      })) as typeof fetch;
    assert.match((await probeMlServiceHealth()).detail, /model_loaded=false/);

    globalThis.fetch = (async () => {
      throw Object.assign(new Error("fetch failed"), {
        cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
      });
    }) as typeof fetch;
    const networkFailure = await probeMlServiceHealth();
    assert.equal(networkFailure.healthy, false);
    assert.match(networkFailure.detail, /ECONNREFUSED/);
  } finally {
    if (previousAlmaUrl === undefined) delete process.env.ALMA_ML_SERVICE_URL;
    else process.env.ALMA_ML_SERVICE_URL = previousAlmaUrl;
    globalThis.fetch = previousFetch;
  }
});
