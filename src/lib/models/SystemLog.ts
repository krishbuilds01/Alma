import mongoose, { Schema, Document, Model } from "mongoose";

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
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await SystemLog.create({
      level: entry.level ?? "info",
      category: entry.category,
      action: entry.action,
      message: entry.message.slice(0, 1000),
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      actorEmail: entry.actorEmail,
      institutionId: entry.institutionId,
      metadata: entry.metadata,
      createdAt: new Date(),
    });
  } catch (err) {
    console.warn("Non-fatal SystemLog write failure:", err);
  }
}
