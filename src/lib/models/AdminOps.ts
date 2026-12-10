import mongoose, { Schema, type Document, type Model } from "mongoose";

export type SupportTicketCategory =
  | "bug"
  | "access"
  | "performance"
  | "billing"
  | "other";

export type SupportTicketPriority = "normal" | "high" | "critical";
export type SupportTicketStatus = "open" | "in_progress" | "resolved";
export type SupportSenderRole = "officer" | "admin";

export interface ISupportTicket extends Document {
  institutionId: string;
  officerId: mongoose.Types.ObjectId;
  officerName: string;
  officerEmail: string;
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  assignedAdminId?: string;
  assignedAdminEmail?: string;
  lastMessagePreview: string;
  lastMessageAt: Date;
  lastMessageSenderRole: SupportSenderRole;
  unreadByAdmin: number;
  unreadByOfficer: number;
  resolvedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const SupportTicketSchema = new Schema<ISupportTicket>(
  {
    institutionId: { type: String, required: true, default: "INST-001", index: true },
    officerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    officerName: { type: String, required: true },
    officerEmail: { type: String, required: true, lowercase: true, trim: true },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    category: {
      type: String,
      enum: ["bug", "access", "performance", "billing", "other"],
      default: "other",
    },
    priority: {
      type: String,
      enum: ["normal", "high", "critical"],
      default: "normal",
      index: true,
    },
    status: {
      type: String,
      enum: ["open", "in_progress", "resolved"],
      default: "open",
      index: true,
    },
    assignedAdminId: { type: String },
    assignedAdminEmail: { type: String },
    lastMessagePreview: { type: String, default: "" },
    lastMessageAt: { type: Date, default: Date.now, index: true },
    lastMessageSenderRole: {
      type: String,
      enum: ["officer", "admin"],
      default: "officer",
    },
    unreadByAdmin: { type: Number, default: 1, min: 0 },
    unreadByOfficer: { type: Number, default: 0, min: 0 },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "support_tickets" }
);

SupportTicketSchema.index({ status: 1, lastMessageAt: -1 });
SupportTicketSchema.index({ officerId: 1, lastMessageAt: -1 });

export interface ISupportMessage extends Document {
  ticketId: mongoose.Types.ObjectId;
  senderId: string;
  senderName: string;
  senderRole: SupportSenderRole;
  body: string;
  createdAt: Date;
  updatedAt: Date;
}

const SupportMessageSchema = new Schema<ISupportMessage>(
  {
    ticketId: {
      type: Schema.Types.ObjectId,
      ref: "SupportTicket",
      required: true,
      index: true,
    },
    senderId: { type: String, required: true },
    senderName: { type: String, required: true },
    senderRole: {
      type: String,
      enum: ["officer", "admin"],
      required: true,
    },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
  },
  { timestamps: true, collection: "support_messages" }
);

SupportMessageSchema.index({ ticketId: 1, createdAt: 1 });

export type SystemAlertSeverity = "info" | "warning" | "critical";
export type SystemAlertCategory =
  | "database"
  | "ml_service"
  | "quota"
  | "support"
  | "security";
export type SystemAlertStatus = "open" | "acknowledged" | "resolved";

export interface ISystemAlert extends Document {
  fingerprint: string;
  severity: SystemAlertSeverity;
  category: SystemAlertCategory;
  title: string;
  message: string;
  status: SystemAlertStatus;
  lastEmailSentAt?: Date | null;
  acknowledgedBy?: string | null;
  acknowledgedAt?: Date | null;
  resolvedAt?: Date | null;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const SystemAlertSchema = new Schema<ISystemAlert>(
  {
    fingerprint: { type: String, required: true, index: true },
    severity: {
      type: String,
      enum: ["info", "warning", "critical"],
      default: "warning",
      index: true,
    },
    category: {
      type: String,
      enum: ["database", "ml_service", "quota", "support", "security"],
      default: "support",
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    message: { type: String, required: true, trim: true, maxlength: 1500 },
    status: {
      type: String,
      enum: ["open", "acknowledged", "resolved"],
      default: "open",
      index: true,
    },
    lastEmailSentAt: { type: Date, default: null },
    acknowledgedBy: { type: String, default: null },
    acknowledgedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: true, collection: "system_alerts" }
);

SystemAlertSchema.index({ status: 1, createdAt: -1 });
SystemAlertSchema.index({ fingerprint: 1, status: 1 });

export interface IPlatformSetting extends Document {
  key: string;
  maintenanceNotice: {
    enabled: boolean;
    message: string;
    severity: "info" | "warning";
    updatedByEmail?: string;
    updatedAt?: Date;
  };
  alertEmailEnabled: boolean;
  quotaConfig?: {
    mongoLimitMb: number;
    emailDailyLimit: number;
    cloudinaryLimitMb: number;
    monthlyBudgetUsd: number;
    mongoPlanCostUsd: number;
    renderPlanCostUsd: number;
    resendPlanCostUsd: number;
    cloudinaryPlanCostUsd: number;
    upstashPlanCostUsd: number;
    renderServiceId?: string;
    atlasProjectId?: string;
    customNotes?: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

const PlatformSettingSchema = new Schema<IPlatformSetting>(
  {
    key: { type: String, required: true, unique: true, default: "global_ops" },
    maintenanceNotice: {
      enabled: { type: Boolean, default: false },
      message: {
        type: String,
        default:
          "Scheduled platform maintenance is underway. Some background exports may be delayed.",
      },
      severity: { type: String, enum: ["info", "warning"], default: "info" },
      updatedByEmail: { type: String },
      updatedAt: { type: Date },
    },
    alertEmailEnabled: { type: Boolean, default: true },
    quotaConfig: {
      mongoLimitMb: { type: Number, default: 512 },
      emailDailyLimit: { type: Number, default: 100 },
      cloudinaryLimitMb: { type: Number, default: 1024 },
      monthlyBudgetUsd: { type: Number, default: 50 },
      mongoPlanCostUsd: { type: Number, default: 0 },
      renderPlanCostUsd: { type: Number, default: 0 },
      resendPlanCostUsd: { type: Number, default: 0 },
      cloudinaryPlanCostUsd: { type: Number, default: 0 },
      upstashPlanCostUsd: { type: Number, default: 0 },
      renderServiceId: { type: String, default: "" },
      atlasProjectId: { type: String, default: "" },
      customNotes: { type: String, default: "" },
    },
  },
  { timestamps: true, collection: "platform_settings" }
);

export interface IEmailDispatchLog extends Document {
  recipientDomain: string;
  subject: string;
  providerId?: string;
  createdAt: Date;
}

const EMAIL_LOG_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 days retention

const EmailDispatchLogSchema = new Schema<IEmailDispatchLog>(
  {
    recipientDomain: { type: String, required: true, trim: true, lowercase: true },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    providerId: { type: String, trim: true },
    createdAt: {
      type: Date,
      default: Date.now,
      index: { expires: EMAIL_LOG_TTL_SECONDS },
    },
  },
  { timestamps: false, collection: "email_dispatch_logs" }
);

EmailDispatchLogSchema.index({ createdAt: -1 });

export interface IApiLatencyMetric extends Document {
  route: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  statusCode: number;
  durationMs: number;
  source: "passive" | "ui_probe" | "cli_loadtest";
  createdAt: Date;
}

const LATENCY_METRIC_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days rolling window

const ApiLatencyMetricSchema = new Schema<IApiLatencyMetric>(
  {
    route: { type: String, required: true, trim: true, index: true },
    method: {
      type: String,
      enum: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      default: "GET",
    },
    statusCode: { type: Number, required: true },
    durationMs: { type: Number, required: true, min: 0 },
    source: {
      type: String,
      enum: ["passive", "ui_probe", "cli_loadtest"],
      default: "passive",
    },
    createdAt: {
      type: Date,
      default: Date.now,
      index: { expires: LATENCY_METRIC_TTL_SECONDS },
    },
  },
  { timestamps: false, collection: "api_latency_metrics" }
);

ApiLatencyMetricSchema.index({ route: 1, createdAt: -1 });
ApiLatencyMetricSchema.index({ createdAt: -1 });

export interface ILoadTestRouteBreakdown {
  route: string;
  requests: number;
  errorCount: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
}

export interface ILoadTestRun extends Document {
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
  createdAt: Date;
}

const LoadTestRunSchema = new Schema<ILoadTestRun>(
  {
    label: { type: String, required: true, trim: true, maxlength: 140 },
    source: {
      type: String,
      enum: ["ui_sanity", "cli_benchmark"],
      default: "cli_benchmark",
      index: true,
    },
    targetBaseUrl: { type: String, required: true, trim: true },
    routesTested: { type: [String], default: [] },
    totalRequests: { type: Number, required: true, min: 1 },
    concurrency: { type: Number, required: true, min: 1 },
    successCount: { type: Number, required: true, min: 0 },
    errorCount: { type: Number, required: true, min: 0 },
    errorRatePct: { type: Number, required: true, min: 0 },
    rps: { type: Number, required: true, min: 0 },
    minMs: { type: Number, required: true, min: 0 },
    avgMs: { type: Number, required: true, min: 0 },
    p50Ms: { type: Number, required: true, min: 0 },
    p95Ms: { type: Number, required: true, min: 0 },
    p99Ms: { type: Number, required: true, min: 0 },
    maxMs: { type: Number, required: true, min: 0 },
    durationTotalMs: { type: Number, required: true, min: 0 },
    perRouteBreakdown: {
      type: [
        {
          _id: false,
          route: { type: String, required: true },
          requests: { type: Number, required: true },
          errorCount: { type: Number, required: true },
          avgMs: { type: Number, required: true },
          p50Ms: { type: Number, required: true },
          p95Ms: { type: Number, required: true },
          p99Ms: { type: Number, required: true },
        },
      ],
      default: [],
    },
    triggeredByEmail: { type: String, trim: true },
    notes: { type: String, trim: true, maxlength: 400 },
    createdAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false, collection: "load_test_runs" }
);

LoadTestRunSchema.index({ createdAt: -1 });

export const SupportTicket: Model<ISupportTicket> =
  mongoose.models.SupportTicket ||
  mongoose.model<ISupportTicket>("SupportTicket", SupportTicketSchema);

export const SupportMessage: Model<ISupportMessage> =
  mongoose.models.SupportMessage ||
  mongoose.model<ISupportMessage>("SupportMessage", SupportMessageSchema);

export const SystemAlert: Model<ISystemAlert> =
  mongoose.models.SystemAlert ||
  mongoose.model<ISystemAlert>("SystemAlert", SystemAlertSchema);

export const PlatformSetting: Model<IPlatformSetting> =
  mongoose.models.PlatformSetting ||
  mongoose.model<IPlatformSetting>("PlatformSetting", PlatformSettingSchema);

export const EmailDispatchLog: Model<IEmailDispatchLog> =
  mongoose.models.EmailDispatchLog ||
  mongoose.model<IEmailDispatchLog>("EmailDispatchLog", EmailDispatchLogSchema);

export const ApiLatencyMetric: Model<IApiLatencyMetric> =
  mongoose.models.ApiLatencyMetric ||
  mongoose.model<IApiLatencyMetric>("ApiLatencyMetric", ApiLatencyMetricSchema);

export const LoadTestRun: Model<ILoadTestRun> =
  mongoose.models.LoadTestRun ||
  mongoose.model<ILoadTestRun>("LoadTestRun", LoadTestRunSchema);
