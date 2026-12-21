import mongoose from "mongoose";
import { withApiErrorLogging } from "@/lib/api-error-logging";

export interface PercentileStats {
  count: number;
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

function roundMs(value: number): number {
  return Math.round(Math.max(0, value) * 100) / 100;
}

function nearestRankPercentile(sorted: number[], percentile: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((percentile / 100) * sorted.length) - 1;
  const clamped = Math.min(sorted.length - 1, Math.max(0, idx));
  return roundMs(sorted[clamped]);
}

export function computePercentileStats(durations: number[]): PercentileStats {
  if (durations.length === 0) {
    return { count: 0, minMs: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }

  const sorted = [...durations].filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (sorted.length === 0) {
    return { count: 0, minMs: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }

  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    minMs: roundMs(sorted[0]),
    avgMs: roundMs(sum / sorted.length),
    p50Ms: nearestRankPercentile(sorted, 50),
    p95Ms: nearestRankPercentile(sorted, 95),
    p99Ms: nearestRankPercentile(sorted, 99),
    maxMs: roundMs(sorted[sorted.length - 1]),
  };
}

/**
 * Best-effort non-blocking telemetry recorder for API route latencies.
 * Never throws or delays callers significantly.
 */
export async function recordPassiveApiTiming(input: {
  route: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  statusCode: number;
  durationMs: number;
}): Promise<void> {
  try {
    if (mongoose.connection.readyState !== 1) return;
    const { ApiLatencyMetric } = await import("@/lib/models/AdminOps");
    await ApiLatencyMetric.create({
      route: input.route,
      method: input.method,
      statusCode: input.statusCode,
      durationMs: Math.max(0, Math.round(input.durationMs * 100) / 100),
      source: "passive",
      createdAt: new Date(),
    });
  } catch {
    // Never impact primary API execution
  }
}

/**
 * Wraps a Next.js Route Handler function to record real end-to-end server latency passively.
 */
export function withRouteLatency<TReq extends Request>(
  routeLabel: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  handler: (request: TReq) => Promise<Response>
): (request: TReq) => Promise<Response> {
  const loggedHandler = withApiErrorLogging(routeLabel, method, handler);
  return async (request: TReq) => {
    const start = performance.now();
    let statusCode = 500;
    try {
      const response = await loggedHandler(request);
      statusCode = response.status;
      return response;
    } finally {
      const durationMs = performance.now() - start;
      void recordPassiveApiTiming({
        route: routeLabel,
        method,
        statusCode,
        durationMs,
      });
    }
  };
}
