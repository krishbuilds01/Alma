"use server";

import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  ApiLatencyMetric,
  LoadTestRun,
  type ILoadTestRouteBreakdown,
  type ILoadTestRun,
} from "@/lib/models";
import { writeSystemLog } from "@/lib/models/SystemLog";
import {
  classifyAdminError,
  getAdminContext,
  type AdminActionErrorCode,
} from "@/lib/admin-context";
import { computePercentileStats } from "@/lib/latency";

export interface RouteLatencySummary {
  route: string;
  method: string;
  requests: number;
  errorCount: number;
  errorRatePct: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface SerializedLoadTestRun {
  id: string;
  label: string;
  source: "ui_sanity" | "cli_benchmark";
  targetBaseUrl: string;
  routesTested: string[];
  totalRequests: number;
  concurrency: number;
  successCount: number;
  errorCount: number;
  errorRatePct: number;
  rps: number;
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  durationTotalMs: number;
  perRouteBreakdown: ILoadTestRouteBreakdown[];
  triggeredByEmail?: string;
  notes?: string;
  createdAt: string;
}

export interface AdminPerformanceData {
  windowHours: 1 | 24 | 168;
  overall: {
    sampleCount: number;
    errorCount: number;
    errorRatePct: number;
    avgMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
  };
  perRoute: RouteLatencySummary[];
  recentRuns: SerializedLoadTestRun[];
}

function serializeLoadTestRun(
  doc: Partial<ILoadTestRun> & { _id: unknown }
): SerializedLoadTestRun {
  return {
    id: String(doc._id),
    label: doc.label || "Load Test",
    source: doc.source === "ui_sanity" ? "ui_sanity" : "cli_benchmark",
    targetBaseUrl: doc.targetBaseUrl || "",
    routesTested: Array.isArray(doc.routesTested) ? doc.routesTested : [],
    totalRequests: Number(doc.totalRequests || 0),
    concurrency: Number(doc.concurrency || 1),
    successCount: Number(doc.successCount || 0),
    errorCount: Number(doc.errorCount || 0),
    errorRatePct: Number(doc.errorRatePct || 0),
    rps: Number(doc.rps || 0),
    minMs: Number(doc.minMs || 0),
    avgMs: Number(doc.avgMs || 0),
    p50Ms: Number(doc.p50Ms || 0),
    p95Ms: Number(doc.p95Ms || 0),
    p99Ms: Number(doc.p99Ms || 0),
    maxMs: Number(doc.maxMs || 0),
    durationTotalMs: Number(doc.durationTotalMs || 0),
    perRouteBreakdown: Array.isArray(doc.perRouteBreakdown)
      ? doc.perRouteBreakdown.map((b) => ({
          route: b.route,
          requests: Number(b.requests || 0),
          errorCount: Number((b as unknown as { errorCount?: number; errors?: number }).errorCount ?? (b as unknown as { errors?: number }).errors ?? 0),
          avgMs: Number(b.avgMs || 0),
          p50Ms: Number(b.p50Ms || 0),
          p95Ms: Number(b.p95Ms || 0),
          p99Ms: Number(b.p99Ms || 0),
        }))
      : [],
    triggeredByEmail: doc.triggeredByEmail,
    notes: doc.notes,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

export async function getAdminPerformanceData(
  requestedWindow: 1 | 24 | 168 = 24
): Promise<
  | { success: true; data: AdminPerformanceData }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    await getAdminContext();
    await connectDB();

    const windowHours: 1 | 24 | 168 =
      requestedWindow === 1 || requestedWindow === 168 ? requestedWindow : 24;
    const since = new Date(Date.now() - windowHours * 60 * 60 * 1000);

    const [metrics, runs] = await Promise.all([
      ApiLatencyMetric.find({ createdAt: { $gte: since } })
        .sort({ createdAt: -1 })
        .limit(5000)
        .select("route method statusCode durationMs")
        .lean(),
      LoadTestRun.find().sort({ createdAt: -1 }).limit(25).lean(),
    ]);

    const allDurations = metrics.map((m) => Number(m.durationMs || 0));
    const overallStats = computePercentileStats(allDurations);
    const totalErrors = metrics.filter((m) => Number(m.statusCode || 200) >= 500).length;
    const overallErrorPct =
      metrics.length > 0 ? Math.round((totalErrors / metrics.length) * 10000) / 100 : 0;

    const grouped = new Map<
      string,
      { route: string; method: string; durations: number[]; errorCount: number }
    >();

    for (const sample of metrics) {
      const key = `${sample.method || "GET"} ${sample.route}`;
      let entry = grouped.get(key);
      if (!entry) {
        entry = {
          route: sample.route,
          method: sample.method || "GET",
          durations: [],
          errorCount: 0,
        };
        grouped.set(key, entry);
      }
      entry.durations.push(Number(sample.durationMs || 0));
      if (Number(sample.statusCode || 200) >= 500) {
        entry.errorCount += 1;
      }
    }

    const perRoute: RouteLatencySummary[] = Array.from(grouped.values())
      .map((g) => {
        const s = computePercentileStats(g.durations);
        return {
          route: g.route,
          method: g.method,
          requests: s.count,
          errorCount: g.errorCount,
          errorRatePct: s.count > 0 ? Math.round((g.errorCount / s.count) * 10000) / 100 : 0,
          avgMs: s.avgMs,
          p50Ms: s.p50Ms,
          p95Ms: s.p95Ms,
          p99Ms: s.p99Ms,
          maxMs: s.maxMs,
        };
      })
      .sort((a, b) => b.p95Ms - a.p95Ms);

    return {
      success: true,
      data: {
        windowHours,
        overall: {
          sampleCount: overallStats.count,
          errorCount: totalErrors,
          errorRatePct: overallErrorPct,
          avgMs: overallStats.avgMs,
          p50Ms: overallStats.p50Ms,
          p95Ms: overallStats.p95Ms,
          p99Ms: overallStats.p99Ms,
        },
        perRoute,
        recentRuns: runs.map((r) => serializeLoadTestRun(r)),
      },
    };
  } catch (err) {
    return {
      success: false,
      errorCode: classifyAdminError(err),
      error: err instanceof Error ? err.message : "Failed to load latency & benchmark data.",
    };
  }
}

const probeSampleSchema = z
  .object({
    route: z.string().trim().min(1).max(120),
    statusCode: z.number().int().min(0).max(599),
    durationMs: z.number().min(0).max(120_000),
  })
  .strict();

const saveProbeSchema = z
  .object({
    label: z.string().trim().min(2).max(140),
    targetBaseUrl: z.string().trim().min(4).max(200),
    concurrency: z.number().int().min(1).max(10),
    durationTotalMs: z.number().min(1).max(300_000),
    samples: z.array(probeSampleSchema).min(1).max(25),
  })
  .strict();

export async function saveUiSanityProbeReport(
  input: z.infer<typeof saveProbeSchema>
): Promise<{
  success: boolean;
  run?: SerializedLoadTestRun;
  error?: string;
}> {
  try {
    const admin = await getAdminContext();
    const parsed = saveProbeSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid probe payload." };
    }

    await connectDB();

    const samples = parsed.data.samples;
    const allStats = computePercentileStats(samples.map((s) => s.durationMs));
    const errorCount = samples.filter((s) => s.statusCode === 0 || s.statusCode >= 500).length;
    const successCount = samples.length - errorCount;
    const errorRatePct = Math.round((errorCount / samples.length) * 10000) / 100;
    const rps =
      Math.round((samples.length / Math.max(0.05, parsed.data.durationTotalMs / 1000)) * 100) / 100;

    const routeMap = new Map<string, { durations: number[]; errors: number }>();
    for (const s of samples) {
      let bucket = routeMap.get(s.route);
      if (!bucket) {
        bucket = { durations: [], errors: 0 };
        routeMap.set(s.route, bucket);
      }
      bucket.durations.push(s.durationMs);
      if (s.statusCode === 0 || s.statusCode >= 500) {
        bucket.errors += 1;
      }
    }

    const perRouteBreakdown: ILoadTestRouteBreakdown[] = Array.from(routeMap.entries()).map(
      ([route, bucket]) => {
        const rs = computePercentileStats(bucket.durations);
        return {
          route,
          requests: rs.count,
          errorCount: bucket.errors,
          avgMs: rs.avgMs,
          p50Ms: rs.p50Ms,
          p95Ms: rs.p95Ms,
          p99Ms: rs.p99Ms,
        };
      }
    );

    const created = await LoadTestRun.create({
      label: parsed.data.label,
      source: "ui_sanity",
      targetBaseUrl: parsed.data.targetBaseUrl,
      routesTested: Array.from(routeMap.keys()),
      totalRequests: samples.length,
      concurrency: parsed.data.concurrency,
      successCount,
      errorCount,
      errorRatePct,
      rps,
      minMs: allStats.minMs,
      avgMs: allStats.avgMs,
      p50Ms: allStats.p50Ms,
      p95Ms: allStats.p95Ms,
      p99Ms: allStats.p99Ms,
      maxMs: allStats.maxMs,
      durationTotalMs: Math.round(parsed.data.durationTotalMs * 100) / 100,
      perRouteBreakdown,
      triggeredByEmail: admin.adminEmail,
      notes: "20-request live browser-origin sanity probe",
      createdAt: new Date(),
    });

    await writeSystemLog({
      level: errorCount > 0 ? "warn" : "info",
      category: "admin",
      action: "UI_SANITY_PROBE_SAVED",
      message: `${admin.adminEmail} ran 20-request sanity probe (p50=${allStats.p50Ms}ms, p95=${allStats.p95Ms}ms, p99=${allStats.p99Ms}ms).`,
      actorId: admin.adminId,
      actorRole: admin.role,
      actorEmail: admin.adminEmail,
    });

    return { success: true, run: serializeLoadTestRun(created.toObject()) };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to persist sanity probe report.",
    };
  }
}

export async function deleteLoadTestRun(runId: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    await getAdminContext();
    if (!mongoose.Types.ObjectId.isValid(runId)) {
      return { success: false, error: "Invalid benchmark report ID." };
    }
    await connectDB();
    await LoadTestRun.deleteOne({ _id: runId });
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete benchmark report.",
    };
  }
}
