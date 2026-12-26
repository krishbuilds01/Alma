"use server";

import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { cloudinary } from "@/lib/cloudinary";
import {
  AuditLog,
  EmailDispatchLog,
  PlatformSetting,
  SystemLog,
} from "@/lib/models";
import { writeSystemLog } from "@/lib/models/SystemLog";
import {
  classifyAdminError,
  getAdminContext,
  type AdminActionErrorCode,
} from "@/lib/admin-context";
import { collectAdminHealthSnapshot, type AdminHealthSnapshot } from "@/lib/admin-health";
import {
  getPlatformOpsSettings,
  invalidatePlatformOpsSettingsCache,
  raiseSystemAlert,
  resolveAlertByFingerprint,
} from "@/lib/admin-alerts";
import { isRedisAvailable, redis } from "@/lib/redis";
import { probeGrafanaLoki } from "@/lib/loki-logger";

export interface SerializedSystemLogRow {
  id: string;
  level: "info" | "warn" | "error" | "critical";
  category: string;
  action: string;
  message: string;
  actorEmail?: string;
  actorRole?: string;
  institutionId?: string;
  requestId?: string;
  createdAt: string;
}

export interface SerializedDbAuditRow {
  id: string;
  institutionId: string;
  action: string;
  resource: string;
  resourceId: string;
  actorRole: string;
  summary: string;
  timestamp: string;
}

export interface CollectionMetricRow {
  name: string;
  count: number;
  dataSizeMb: number;
  storageSizeMb: number;
  indexSizeMb: number;
  totalIndexes: number;
}

export interface AdminCostsSnapshot {
  quotaConfig: {
    mongoLimitMb: number;
    emailDailyLimit: number;
    cloudinaryLimitMb: number;
    monthlyBudgetUsd: number;
    mongoPlanCostUsd: number;
    renderPlanCostUsd: number;
    resendPlanCostUsd: number;
    cloudinaryPlanCostUsd: number;
    upstashPlanCostUsd: number;
    renderServiceId: string;
    atlasProjectId: string;
    customNotes: string;
  };
  usage: {
    mongoUsedMb: number;
    mongoDataMb: number;
    mongoIndexMb: number;
    mongoPct: number;
    emails24h: number;
    emails30d: number;
    emailDailyPct: number;
    cloudinary: {
      configured: boolean;
      usedStorageMb: number;
      usedBandwidthMb: number;
      objectsCount: number;
      creditsUsed: number | null;
      creditsLimit: number | null;
      storagePct: number;
      detail: string;
    };
    redis: {
      configured: boolean;
      keyCount: number | null;
      detail: string;
    };
  };
  budget: {
    totalMonthlyUsd: number;
    budgetLimitUsd: number;
    budgetPct: number;
  };
  billingIntegrations: {
    renderApiKeyConfigured: boolean;
    renderServiceId: string;
    renderLiveStatus: {
      synced: boolean;
      serviceName?: string;
      plan?: string;
      region?: string;
      suspended?: string;
      detail: string;
    };
    atlasKeysConfigured: boolean;
    atlasProjectId: string;
    atlasDetail: string;
  };
}

function roundMb(bytes: number): number {
  return Math.round((Math.max(0, bytes) / (1024 * 1024)) * 100) / 100;
}

function summarizeAuditDetails(details: unknown): string {
  if (!details || typeof details !== "object") return "—";
  const entries = Object.entries(details as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
  return entries.length > 0 ? entries.join(" · ") : "—";
}

export async function getAdminHealthData(): Promise<
  | { success: true; snapshot: AdminHealthSnapshot }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    await getAdminContext();
    const snapshot = await collectAdminHealthSnapshot();
    return { success: true, snapshot };
  } catch (err) {
    return {
      success: false,
      errorCode: classifyAdminError(err),
      error: err instanceof Error ? err.message : "Failed to load system health telemetry.",
    };
  }
}

export async function testGrafanaLokiAction(): Promise<{
  success: boolean;
  message: string;
  latencyMs?: number;
}> {
  try {
    const admin = await getAdminContext();
    const probe = await probeGrafanaLoki();

    if (probe.status === "unconfigured") {
      return { success: false, message: probe.detail };
    }

    await writeSystemLog({
      level: "info",
      category: "system",
      action: "LOKI_SINK_TEST",
      message: `Admin ${admin.adminEmail} triggered Grafana Cloud Loki verification log.`,
      actorId: admin.adminId,
      actorRole: admin.role,
      actorEmail: admin.adminEmail,
      institutionId: admin.institutionId,
    });

    if (probe.status !== "healthy") {
      return {
        success: false,
        message: probe.detail,
        latencyMs: probe.latencyMs,
      };
    }

    return {
      success: true,
      message: `Loki endpoint is ready (${probe.latencyMs ?? 0} ms). A test event was recorded and scheduled for delivery; this readiness check does not verify the push token.`,
      latencyMs: probe.latencyMs,
    };
  } catch (err) {
    return {
      success: false,
      message: err instanceof Error ? err.message : "Unable to test Grafana Loki sink.",
    };
  }
}

export async function getAdminLogsData(filters?: {
  level?: string;
  category?: string;
  search?: string;
}): Promise<
  | {
      success: true;
      systemLogs: SerializedSystemLogRow[];
      logStats24h: { total: number; info: number; warn: number; error: number; critical: number };
      databaseAuditLogs: SerializedDbAuditRow[];
      collections: CollectionMetricRow[];
    }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    await getAdminContext();
    await connectDB();

    const levelFilter = filters?.level?.trim();
    const categoryFilter = filters?.category?.trim();
    const search = filters?.search?.trim() || "";

    const sysQuery: Record<string, unknown> = {};
    if (levelFilter && levelFilter !== "all") {
      sysQuery.level = levelFilter;
    }
    if (categoryFilter && categoryFilter !== "all") {
      sysQuery.category = categoryFilter;
    }
    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      sysQuery.$or = [{ action: rx }, { message: rx }, { actorEmail: rx }];
    }

    const auditQuery: Record<string, unknown> = {};
    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      auditQuery.$or = [{ action: rx }, { resource: rx }, { institutionId: rx }];
    }

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [systemDocs, agg24h, auditDocs] = await Promise.all([
      SystemLog.find(sysQuery).sort({ createdAt: -1 }).limit(150).lean(),
      SystemLog.aggregate<{ _id: string; count: number }>([
        { $match: { createdAt: { $gte: since24h } } },
        { $group: { _id: "$level", count: { $sum: 1 } } },
      ]),
      AuditLog.find(auditQuery).sort({ timestamp: -1 }).limit(120).lean(),
    ]);

    const logStats24h = { total: 0, info: 0, warn: 0, error: 0, critical: 0 };
    for (const row of agg24h) {
      logStats24h.total += row.count;
      if (row._id === "info") logStats24h.info = row.count;
      else if (row._id === "warn") logStats24h.warn = row.count;
      else if (row._id === "error") logStats24h.error = row.count;
      else if (row._id === "critical") logStats24h.critical = row.count;
    }

    // Collect per-collection MongoDB storage & index metrics
    const collections: CollectionMetricRow[] = [];
    const db = mongoose.connection.db;
    if (db) {
      const listed = await db.listCollections({}, { nameOnly: true }).toArray();
      const statsResults = await Promise.all(
        listed.slice(0, 40).map(async (c) => {
          try {
            const collStats = (await db.command({ collStats: c.name })) as Record<
              string,
              unknown
            >;
            return {
              name: c.name,
              count: Number(collStats.count || 0),
              dataSizeMb: roundMb(Number(collStats.size || 0)),
              storageSizeMb: roundMb(Number(collStats.storageSize || 0)),
              indexSizeMb: roundMb(Number(collStats.totalIndexSize || 0)),
              totalIndexes: Number(collStats.nindexes || 0),
            };
          } catch {
            return {
              name: c.name,
              count: await db.collection(c.name).estimatedDocumentCount().catch(() => 0),
              dataSizeMb: 0,
              storageSizeMb: 0,
              indexSizeMb: 0,
              totalIndexes: 0,
            };
          }
        })
      );
      statsResults.sort((a, b) => b.storageSizeMb + b.indexSizeMb - (a.storageSizeMb + a.indexSizeMb));
      collections.push(...statsResults);
    }

    return {
      success: true,
      systemLogs: systemDocs.map((doc) => ({
        id: String(doc._id),
        level:
          doc.level === "warn" || doc.level === "error" || doc.level === "critical"
            ? doc.level
            : "info",
        category: doc.category || "system",
        action: doc.action || "",
        message: doc.message || "",
        actorEmail: doc.actorEmail,
        actorRole: doc.actorRole,
        institutionId: doc.institutionId,
        requestId: doc.requestId,
        createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
      })),
      logStats24h,
      databaseAuditLogs: auditDocs.map((doc) => ({
        id: String(doc._id),
        institutionId: doc.institutionId || "INST-001",
        action: doc.action || "",
        resource: doc.resource || "",
        resourceId: doc.resourceId || "",
        actorRole: doc.actorRole || "",
        summary: summarizeAuditDetails(doc.details),
        timestamp: doc.timestamp ? new Date(doc.timestamp).toISOString() : new Date().toISOString(),
      })),
      collections,
    };
  } catch (err) {
    return {
      success: false,
      errorCode: classifyAdminError(err),
      error: err instanceof Error ? err.message : "Failed to load system & database logs.",
    };
  }
}

async function fetchRenderLiveStatus(
  serviceId: string
): Promise<AdminCostsSnapshot["billingIntegrations"]["renderLiveStatus"]> {
  const apiKey = process.env.RENDER_API_KEY?.trim();
  if (!apiKey) {
    return {
      synced: false,
      detail: "Set RENDER_API_KEY in Render environment variables to query live service status.",
    };
  }
  if (!serviceId) {
    return {
      synced: false,
      detail: "Enter your Render Service ID (e.g. srv-xxxxx) below to sync live plan metadata.",
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(`https://api.render.com/v1/services/${encodeURIComponent(serviceId)}`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return {
        synced: false,
        detail: `Render API returned HTTP ${res.status}. Verify RENDER_API_KEY and Service ID.`,
      };
    }

    const payload = (await res.json()) as {
      name?: string;
      suspended?: string;
      serviceDetails?: { plan?: string; region?: string };
    };
    return {
      synced: true,
      serviceName: payload.name || serviceId,
      plan: payload.serviceDetails?.plan || "configured",
      region: payload.serviceDetails?.region || "default",
      suspended: payload.suspended || "not_suspended",
      detail: `Synced live service "${payload.name || serviceId}" via Render API.`,
    };
  } catch (err) {
    return {
      synced: false,
      detail: err instanceof Error ? err.message : "Render API request failed.",
    };
  }
}

export async function getAdminCostsData(): Promise<
  | { success: true; snapshot: AdminCostsSnapshot }
  | { success: false; errorCode: AdminActionErrorCode; error: string }
> {
  try {
    await getAdminContext();
    await connectDB();

    const settings = await getPlatformOpsSettings();
    const qc = settings.quotaConfig;

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // 1. MongoDB stats + Resend email counts
    const db = mongoose.connection.db;
    const [mongoRawStats, emails24h, emails30d] = await Promise.all([
      db ? db.stats().catch(() => null) : Promise.resolve(null),
      EmailDispatchLog.countDocuments({ createdAt: { $gte: since24h } }),
      EmailDispatchLog.countDocuments({ createdAt: { $gte: since30d } }),
    ]);

    const mongoDataMb = roundMb(Number(mongoRawStats?.dataSize || 0));
    const mongoStorageMb = roundMb(Number(mongoRawStats?.storageSize || 0));
    const mongoIndexMb = roundMb(Number(mongoRawStats?.indexSize || 0));
    const mongoUsedMb = Math.round((mongoStorageMb + mongoIndexMb) * 100) / 100;
    const mongoPct = Math.round((mongoUsedMb / Math.max(1, qc.mongoLimitMb)) * 100);
    const emailDailyPct = Math.round((emails24h / Math.max(1, qc.emailDailyLimit)) * 100);

    // 2. Cloudinary automatic usage probe
    const cloudName =
      process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const cloudinaryConfigured = Boolean(
      process.env.CLOUDINARY_URL ||
        (cloudName && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
    );

    let cloudinaryUsage: AdminCostsSnapshot["usage"]["cloudinary"] = {
      configured: cloudinaryConfigured,
      usedStorageMb: 0,
      usedBandwidthMb: 0,
      objectsCount: 0,
      creditsUsed: null,
      creditsLimit: null,
      storagePct: 0,
      detail: cloudinaryConfigured
        ? "Pending usage read"
        : "Cloudinary credentials not configured in environment.",
    };

    if (cloudinaryConfigured) {
      try {
        const usage = (await cloudinary.api.usage()) as {
          storage?: { usage?: number };
          bandwidth?: { usage?: number };
          objects?: { usage?: number };
          resources?: number;
          credits?: { usage?: number; limit?: number };
        };
        const storageMb = roundMb(Number(usage?.storage?.usage || 0));
        const bandwidthMb = roundMb(Number(usage?.bandwidth?.usage || 0));
        const objectsCount = Number(usage?.objects?.usage ?? usage?.resources ?? 0);
        const creditsUsed =
          typeof usage?.credits?.usage === "number" ? usage.credits.usage : null;
        const creditsLimit =
          typeof usage?.credits?.limit === "number" ? usage.credits.limit : null;
        cloudinaryUsage = {
          configured: true,
          usedStorageMb: storageMb,
          usedBandwidthMb: bandwidthMb,
          objectsCount,
          creditsUsed,
          creditsLimit,
          storagePct: Math.round((storageMb / Math.max(1, qc.cloudinaryLimitMb)) * 100),
          detail: "Synced live from Cloudinary Admin Usage API.",
        };
      } catch (err) {
        cloudinaryUsage.detail =
          err instanceof Error ? err.message : "Unable to read Cloudinary usage API.";
      }
    }

    // 3. Redis key count
    let redisInfo: AdminCostsSnapshot["usage"]["redis"] = {
      configured: false,
      keyCount: null,
      detail: "Upstash Redis not configured.",
    };
    if (isRedisAvailable() && redis) {
      try {
        const keyCount = await redis.dbsize();
        redisInfo = {
          configured: true,
          keyCount: Number(keyCount),
          detail: `${keyCount} active ephemeral keys stored in Upstash.`,
        };
      } catch (err) {
        redisInfo = {
          configured: true,
          keyCount: null,
          detail: err instanceof Error ? err.message : "Unable to query Redis key count.",
        };
      }
    }

    // 4. Budget & Billing Hooks
    const totalMonthlyUsd =
      Math.round(
        (qc.mongoPlanCostUsd +
          qc.renderPlanCostUsd +
          qc.resendPlanCostUsd +
          qc.cloudinaryPlanCostUsd +
          qc.upstashPlanCostUsd) *
          100
      ) / 100;
    const budgetLimitUsd = Math.max(1, qc.monthlyBudgetUsd);
    const budgetPct = Math.round((totalMonthlyUsd / budgetLimitUsd) * 100);

    const effectiveRenderServiceId =
      qc.renderServiceId || process.env.RENDER_SERVICE_ID || "";
    const renderLiveStatus = await fetchRenderLiveStatus(effectiveRenderServiceId);

    const atlasKeysConfigured = Boolean(
      process.env.ATLAS_PUBLIC_KEY?.trim() && process.env.ATLAS_PRIVATE_KEY?.trim()
    );
    const effectiveAtlasProjectId =
      qc.atlasProjectId || process.env.MONGODB_ATLAS_GROUP_ID || "";

    const atlasDetail =
      atlasKeysConfigured && effectiveAtlasProjectId
        ? `Atlas Admin API credentials detected for project ${effectiveAtlasProjectId}.`
        : "Optional hook — set ATLAS_PUBLIC_KEY, ATLAS_PRIVATE_KEY, and Atlas Project ID to integrate Atlas billing.";

    return {
      success: true,
      snapshot: {
        quotaConfig: qc,
        usage: {
          mongoUsedMb,
          mongoDataMb,
          mongoIndexMb,
          mongoPct,
          emails24h,
          emails30d,
          emailDailyPct,
          cloudinary: cloudinaryUsage,
          redis: redisInfo,
        },
        budget: {
          totalMonthlyUsd,
          budgetLimitUsd,
          budgetPct,
        },
        billingIntegrations: {
          renderApiKeyConfigured: Boolean(process.env.RENDER_API_KEY?.trim()),
          renderServiceId: effectiveRenderServiceId,
          renderLiveStatus,
          atlasKeysConfigured,
          atlasProjectId: effectiveAtlasProjectId,
          atlasDetail,
        },
      },
    };
  } catch (err) {
    return {
      success: false,
      errorCode: classifyAdminError(err),
      error: err instanceof Error ? err.message : "Failed to compute cost & quota usage.",
    };
  }
}

const costSettingsSchema = z
  .object({
    mongoLimitMb: z.number().min(10).max(1_000_000),
    emailDailyLimit: z.number().min(10).max(1_000_000),
    cloudinaryLimitMb: z.number().min(10).max(10_000_000),
    monthlyBudgetUsd: z.number().min(1).max(100_000),
    mongoPlanCostUsd: z.number().min(0).max(50_000),
    renderPlanCostUsd: z.number().min(0).max(50_000),
    resendPlanCostUsd: z.number().min(0).max(50_000),
    cloudinaryPlanCostUsd: z.number().min(0).max(50_000),
    upstashPlanCostUsd: z.number().min(0).max(50_000),
    renderServiceId: z.string().trim().max(120),
    atlasProjectId: z.string().trim().max(120),
    customNotes: z.string().trim().max(500),
  })
  .strict();

export async function updateAdminCostSettings(
  input: z.infer<typeof costSettingsSchema>
): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const admin = await getAdminContext();
    const parsed = costSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Invalid budget values." };
    }

    await connectDB();
    await PlatformSetting.findOneAndUpdate(
      { key: "global_ops" },
      { $set: { quotaConfig: parsed.data } },
      { upsert: true, new: true }
    );
    invalidatePlatformOpsSettingsCache();

    const totalMonthlyUsd =
      parsed.data.mongoPlanCostUsd +
      parsed.data.renderPlanCostUsd +
      parsed.data.resendPlanCostUsd +
      parsed.data.cloudinaryPlanCostUsd +
      parsed.data.upstashPlanCostUsd;
    const budgetPct = Math.round((totalMonthlyUsd / Math.max(1, parsed.data.monthlyBudgetUsd)) * 100);

    if (budgetPct >= 80) {
      await raiseSystemAlert({
        fingerprint: "monthly_cost_budget_80",
        severity: budgetPct >= 100 ? "critical" : "warning",
        category: "quota",
        title: `Monthly infrastructure spend at ${budgetPct}% of $${parsed.data.monthlyBudgetUsd} budget`,
        message: `Configured platform plan costs total $${totalMonthlyUsd.toFixed(2)}/month against a $${parsed.data.monthlyBudgetUsd} budget target.`,
        metadata: { totalMonthlyUsd, monthlyBudgetUsd: parsed.data.monthlyBudgetUsd },
      });
    } else {
      await resolveAlertByFingerprint("monthly_cost_budget_80");
    }

    await writeSystemLog({
      level: "info",
      category: "admin",
      action: "COST_QUOTA_SETTINGS_UPDATED",
      message: `${admin.adminEmail} updated infrastructure quota limits & plan budgets ($${totalMonthlyUsd.toFixed(2)}/${parsed.data.monthlyBudgetUsd} USD/mo).`,
      actorId: admin.adminId,
      actorRole: admin.role,
      actorEmail: admin.adminEmail,
    });

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to save cost & quota configuration.",
    };
  }
}
