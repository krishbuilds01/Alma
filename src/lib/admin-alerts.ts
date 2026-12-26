import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  PlatformSetting,
  SystemAlert,
  SystemLog,
  User,
  type IPlatformSetting,
  type SystemAlertCategory,
  type SystemAlertSeverity,
} from "@/lib/models";
import { DEFAULT_INSTITUTION_NAME } from "@/lib/config";
import { buildAlmaEmailHtml, escapeHtml, sendAlmaEmail } from "@/lib/email";
import { writeSystemLog } from "@/lib/models/SystemLog";
import { broadcastAdminOpsEvent } from "@/lib/pusher-server";
import {
  checkMlServiceHealth,
  getConfiguredMlServiceUrl,
} from "@/lib/recommendation/embedding";

const EMAIL_THROTTLE_MS = 60 * 60 * 1000; // Max 1 email per fingerprint per 60 minutes

export interface SerializedMaintenanceNotice {
  enabled: boolean;
  message: string;
  severity: "info" | "warning";
  updatedByEmail?: string;
  updatedAt: string | null;
}

export interface SerializedPlatformOpsSettings {
  maintenanceNotice: SerializedMaintenanceNotice;
  alertEmailEnabled: boolean;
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
}

function serializeSettings(doc: Partial<IPlatformSetting> | null): SerializedPlatformOpsSettings {
  const notice = doc?.maintenanceNotice;
  const qc = doc?.quotaConfig;
  return {
    maintenanceNotice: {
      enabled: Boolean(notice?.enabled),
      message:
        typeof notice?.message === "string" && notice.message.trim()
          ? notice.message.trim()
          : "Scheduled platform maintenance is underway. Some background exports may be delayed.",
      severity: notice?.severity === "warning" ? "warning" : "info",
      updatedByEmail: notice?.updatedByEmail,
      updatedAt: notice?.updatedAt ? new Date(notice.updatedAt).toISOString() : null,
    },
    alertEmailEnabled: doc?.alertEmailEnabled !== false,
    quotaConfig: {
      mongoLimitMb: typeof qc?.mongoLimitMb === "number" ? qc.mongoLimitMb : 512,
      emailDailyLimit: typeof qc?.emailDailyLimit === "number" ? qc.emailDailyLimit : 100,
      cloudinaryLimitMb: typeof qc?.cloudinaryLimitMb === "number" ? qc.cloudinaryLimitMb : 1024,
      monthlyBudgetUsd: typeof qc?.monthlyBudgetUsd === "number" ? qc.monthlyBudgetUsd : 50,
      mongoPlanCostUsd: typeof qc?.mongoPlanCostUsd === "number" ? qc.mongoPlanCostUsd : 0,
      renderPlanCostUsd: typeof qc?.renderPlanCostUsd === "number" ? qc.renderPlanCostUsd : 0,
      resendPlanCostUsd: typeof qc?.resendPlanCostUsd === "number" ? qc.resendPlanCostUsd : 0,
      cloudinaryPlanCostUsd:
        typeof qc?.cloudinaryPlanCostUsd === "number" ? qc.cloudinaryPlanCostUsd : 0,
      upstashPlanCostUsd: typeof qc?.upstashPlanCostUsd === "number" ? qc.upstashPlanCostUsd : 0,
      renderServiceId: typeof qc?.renderServiceId === "string" ? qc.renderServiceId : "",
      atlasProjectId: typeof qc?.atlasProjectId === "string" ? qc.atlasProjectId : "",
      customNotes: typeof qc?.customNotes === "string" ? qc.customNotes : "",
    },
  };
}

const SETTINGS_CACHE_TTL_MS = 60_000;
let settingsCache: { value: SerializedPlatformOpsSettings; expiresAt: number } | null = null;

export function invalidatePlatformOpsSettingsCache(): void {
  settingsCache = null;
}

/**
 * Loads global platform ops config (maintenance banner, email alerts toggle, quota budgets),
 * lazily initializing defaults if the document does not yet exist.
 * Cached in-process for 60s; writers call invalidatePlatformOpsSettingsCache().
 */
export async function getPlatformOpsSettings(): Promise<SerializedPlatformOpsSettings> {
  if (settingsCache && Date.now() < settingsCache.expiresAt) return settingsCache.value;
  await connectDB();
  let doc = await PlatformSetting.findOne({ key: "global_ops" }).lean();
  if (!doc) {
    doc = await PlatformSetting.findOneAndUpdate(
      { key: "global_ops" },
      { $setOnInsert: { key: "global_ops" } },
      { upsert: true, new: true }
    ).lean();
  }
  const value = serializeSettings(doc);
  settingsCache = { value, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
  return value;
}

/**
 * Raises or refreshes a deduplicated system alert in MongoDB and dispatches
 * a throttled Resend email to active administrators for critical events.
 */
export async function raiseSystemAlert(input: {
  fingerprint: string;
  severity: SystemAlertSeverity;
  category: SystemAlertCategory;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
  forceEmail?: boolean;
}) {
  try {
    await connectDB();
    const updatePayload = {
      $set: {
        severity: input.severity,
        category: input.category,
        title: input.title,
        message: input.message,
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
      $setOnInsert: {
        fingerprint: input.fingerprint,
        status: "open" as const,
      },
    };
    const activeFilter = {
      fingerprint: input.fingerprint,
      status: { $in: ["open", "acknowledged"] as Array<"open" | "acknowledged"> },
    };

    let alert: Awaited<ReturnType<typeof SystemAlert.findOne>> = null;
    try {
      alert = await SystemAlert.findOneAndUpdate(activeFilter, updatePayload, {
        upsert: true,
        returnDocument: "after",
      });
    } catch (err) {
      const mongoErr = err as { code?: number };
      if (mongoErr?.code === 11000) {
        alert = await SystemAlert.findOneAndUpdate(activeFilter, updatePayload, {
          returnDocument: "after",
        });
      } else {
        throw err;
      }
    }

    if (!alert) return null;

    await broadcastAdminOpsEvent("alert-updated", {
      alertId: String(alert._id),
      fingerprint: alert.fingerprint,
      severity: alert.severity,
      status: alert.status,
      title: alert.title,
    });

    const shouldConsiderEmail = input.severity === "critical" || Boolean(input.forceEmail);
    if (shouldConsiderEmail) {
      const settings = await getPlatformOpsSettings();
      const lastSentMs = alert.lastEmailSentAt ? new Date(alert.lastEmailSentAt).getTime() : 0;
      const throttleElapsed = Date.now() - lastSentMs >= EMAIL_THROTTLE_MS;

      if (settings.alertEmailEnabled && throttleElapsed) {
        const admins = await User.find({
          role: "administrator",
          isDeleted: { $ne: true },
          isSuspended: { $ne: true },
        })
          .select("email")
          .lean();

        const adminEmails = admins
          .map((a) => (typeof a.email === "string" ? a.email.trim().toLowerCase() : ""))
          .filter(Boolean);

        if (adminEmails.length > 0) {
          const html = buildAlmaEmailHtml({
            previewText: `[${input.severity.toUpperCase()}] ${input.title}`,
            institutionName: DEFAULT_INSTITUTION_NAME,
            ctaLabel: "Open System Alerts",
            ctaPath: "/admin/health",
            ctaVariant: "dark",
            bodyHtml: `
              <h2 style="margin:0 0 10px 0;font-size:19px;font-weight:700;color:#2d2038;">${escapeHtml(input.title)}</h2>
              <p style="margin:0 0 12px 0;font-size:13px;font-weight:600;color:#b45309;">Severity: ${escapeHtml(input.severity.toUpperCase())} · Category: ${escapeHtml(input.category)}</p>
              <p style="margin:0 0 16px 0;font-size:14px;color:#57505f;line-height:1.55;">${escapeHtml(input.message)}</p>
              <p style="margin:0;font-size:12px;color:#64748b;">Additional alerts for this issue are throttled for 60 minutes to avoid inbox noise.</p>
            `,
          });

          const results = await Promise.all(
            adminEmails.map((email) =>
              sendAlmaEmail({
                to: email,
                subject: `[Alma Ops ${input.severity.toUpperCase()}] ${input.title}`,
                text: `${input.title}\nSeverity: ${input.severity}\n\n${input.message}`,
                html,
              })
            )
          );

          if (results.some((r) => !r.error && !r.skipped)) {
            await SystemAlert.updateOne(
              { _id: alert._id },
              { $set: { lastEmailSentAt: new Date() } }
            );
            await writeSystemLog({
              level: input.severity === "critical" ? "error" : "warn",
              category: "system",
              action: "ADMIN_ALERT_EMAIL_SENT",
              message: `Sent throttled ${input.severity} alert email for "${input.title}".`,
              metadata: { fingerprint: input.fingerprint, recipientCount: adminEmails.length },
            });
          }
        }
      }
    }

    return alert;
  } catch (err) {
    console.error("[AdminAlerts] Failed to raise alert:", err);
    return null;
  }
}

export async function resolveAlertByFingerprint(fingerprint: string) {
  try {
    await connectDB();
    const res = await SystemAlert.updateMany(
      { fingerprint, status: { $in: ["open", "acknowledged"] } },
      { $set: { status: "resolved", resolvedAt: new Date() } }
    );
    if (res.modifiedCount > 0) {
      await broadcastAdminOpsEvent("alert-updated", {
        fingerprint,
        status: "resolved",
      });
    }
  } catch {
    // Non-blocking
  }
}

/**
 * Evaluates live operational thresholds (MongoDB quota, ML recommendation service, recent error bursts).
 */
export async function evaluateOperationalAlerts() {
  const settings = await getPlatformOpsSettings();

  // 1. MongoDB storage threshold (>80% of configured quota limit)
  try {
    await connectDB();
    const db = mongoose.connection.db;
    if (db) {
      const stats = await db.stats();
      const totalBytes = Number(stats.storageSize || 0) + Number(stats.indexSize || 0);
      const usedMb = Math.round((totalBytes / (1024 * 1024)) * 100) / 100;
      const limitMb = Math.max(1, settings.quotaConfig.mongoLimitMb);
      const pct = Math.round((usedMb / limitMb) * 100);

      if (pct >= 80) {
        await raiseSystemAlert({
          fingerprint: "quota_mongo_usage",
          severity: pct >= 95 ? "critical" : "warning",
          category: "quota",
          title: `MongoDB storage at ${pct}% of configured quota`,
          message: `Current storage + indexes consume ${usedMb} MB out of the ${limitMb} MB quota limit.`,
          metadata: { usedMb, limitMb, pct },
        });
      } else {
        await resolveAlertByFingerprint("quota_mongo_usage");
      }
    }
  } catch {
    // Skip if DB stats temporarily fails
  }

  // 2. ML recommendation service probe (only alert if ALMA_ML_SERVICE_URL / ML_SERVICE_URL is configured)
  const mlUrl = getConfiguredMlServiceUrl();
  if (mlUrl) {
    const mlHealthy = await checkMlServiceHealth().catch(() => false);
    if (!mlHealthy) {
      await raiseSystemAlert({
        fingerprint: "ml_service_unreachable",
        severity: "warning",
        category: "ml_service",
        title: "ML Recommendation service unreachable",
        message: `Health check failed against ${mlUrl}. Semantic mentor recommendations are running on fallback scoring.`,
      });
    } else {
      await resolveAlertByFingerprint("ml_service_unreachable");
    }
  }

  // 3. Recent critical SystemLog error burst check (last 15 minutes)
  try {
    const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);
    const errorCount = await SystemLog.countDocuments({
      level: { $in: ["error", "critical"] },
      createdAt: { $gte: fifteenMinAgo },
    });
    if (errorCount >= 5) {
      await raiseSystemAlert({
        fingerprint: "system_error_burst",
        severity: errorCount >= 15 ? "critical" : "warning",
        category: "database",
        title: `${errorCount} system errors logged in the past 15 minutes`,
        message: `Inspect recent error entries in System Logs to pinpoint the root cause.`,
        metadata: { errorCount },
      });
    } else {
      await resolveAlertByFingerprint("system_error_burst");
    }
  } catch {
    // Non-blocking
  }
}
