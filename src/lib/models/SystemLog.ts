import mongoose, { Schema, Document, Model } from "mongoose";
import { after } from "next/server";
import {
  emitStdoutJsonLog,
  flushLokiBatch,
  pushToGrafanaLoki,
  sanitizeStructuredLogPayload,
} from "@/lib/loki-logger";

function scheduleLokiDelivery(payload: Parameters<typeof pushToGrafanaLoki>[0]): void {
  if (process.env.VERCEL === "1") {
    try {
      // Next.js keeps this work alive for the invocation without holding up its response.
      after(async () => {
        await pushToGrafanaLoki(payload);
        await flushLokiBatch();
      });
      return;
    } catch {
      // Scripts and non-request contexts have no Next.js after() scope; use best-effort fallback.
    }
  }
  void pushToGrafanaLoki(payload);
}

export type SystemLogLevel = "info" | "warn" | "error" | "critical";
export type SystemLogCategory =
  | "auth"
  | "admin"
  | "officer"
  | "database"
  | "integration"
  | "system";

export interface ISystemLog extends Document {
  level: SystemLogLevel;
  category: SystemLogCategory;
  action: string;
  message: string;
  actorId?: string;
  actorRole?: string;
  actorEmail?: string;
  institutionId?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

const SYSTEM_LOG_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days automatic retention

export const SystemLogSchema = new Schema<ISystemLog>(
  {
    level: {
      type: String,
      enum: ["info", "warn", "error", "critical"],
      default: "info",
      index: true,
    },
    category: {
      type: String,
      enum: ["auth", "admin", "officer", "database", "integration", "system"],
      default: "system",
      index: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    actorId: {
      type: String,
      trim: true,
    },
    actorRole: {
      type: String,
      trim: true,
    },
    actorEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    institutionId: {
      type: String,
      trim: true,
      index: true,
    },
    requestId: { type: String, trim: true, maxlength: 120 },
    metadata: {
      type: Schema.Types.Mixed,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      index: { expires: SYSTEM_LOG_TTL_SECONDS },
    },
  },
  {
    timestamps: false,
    collection: "system_logs",
  }
);

SystemLogSchema.index({ level: 1, createdAt: -1 });
SystemLogSchema.index({ category: 1, createdAt: -1 });

export const SystemLog: Model<ISystemLog> =
  mongoose.models.SystemLog ||
  mongoose.model<ISystemLog>("SystemLog", SystemLogSchema);

/**
 * Best-effort structured system log writer that never throws into caller flows.
 */
export async function writeSystemLog(entry: {
  level?: SystemLogLevel;
  category: SystemLogCategory;
  action: string;
  message: string;
  actorId?: string;
  actorRole?: string;
  actorEmail?: string;
  institutionId?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const now = new Date();
  const level: SystemLogLevel = entry.level ?? "info";
  const trimmedMessage = entry.message.slice(0, 1000);

  const payload = sanitizeStructuredLogPayload({
    timestamp: now.toISOString(),
    level,
    category: entry.category,
    action: entry.action,
    message: trimmedMessage,
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    actorEmail: entry.actorEmail,
    institutionId: entry.institutionId,
    requestId: entry.requestId,
    metadata: entry.metadata,
  });

  // 1. Always emit structured JSON to stdout/stderr (survives DB outages)
  emitStdoutJsonLog(payload);

  // 2. Forward to Loki. Vercel uses Next.js after() so the invocation stays
  // alive for delivery; long-running Node processes use bounded memory batching.
  scheduleLokiDelivery(payload);

  // 3. Best-effort MongoDB persistence (30-day TTL) for /admin/logs
  try {
    await SystemLog.create({
      level: payload.level,
      category: payload.category,
      action: payload.action,
      message: payload.message,
      actorId: payload.actorId,
      actorRole: payload.actorRole,
      actorEmail: payload.actorEmail,
      institutionId: payload.institutionId,
      requestId: payload.requestId,
      metadata: payload.metadata,
      createdAt: now,
    });
  } catch (err) {
    console.warn("Non-fatal SystemLog DB write failure:", err);
  }
}
