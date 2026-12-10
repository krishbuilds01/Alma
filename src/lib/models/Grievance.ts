import mongoose, { Schema, Document, Model } from "mongoose";

export interface IGrievanceMessage {
  senderId: mongoose.Types.ObjectId;
  senderRole: "student" | "mentor" | "officer";
  senderName: string;
  body: string;
  createdAt: Date;
}

export interface IGrievance extends Document {
  institutionId: string;
  reporterId: mongoose.Types.ObjectId;
  reporterName: string;
  reporterRole: "student" | "mentor";
  category: "account_termination" | "mentorship_conduct" | "technical" | "other";
  subject: string;
  status: "open" | "under_review" | "resolved";
  /**
   * Counts formal submissions by the reporter on this ticket:
   * 1 initial submission + up to 2 follow-up replies (max 3 total).
   */
  userMessagesCount: number;
  messages: IGrievanceMessage[];
  resolvedBy?: mongoose.Types.ObjectId | null;
  resolvedByName?: string | null;
  resolvedAt?: Date | null;
  resolutionNote?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const GrievanceMessageSchema = new Schema<IGrievanceMessage>(
  {
    senderId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    senderRole: {
      type: String,
      enum: ["student", "mentor", "officer"],
      required: true,
    },
    senderName: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

export const GrievanceSchema = new Schema<IGrievance>(
  {
    institutionId: {
      type: String,
      default: "INST-001",
      index: true,
    },
    reporterId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    reporterName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    reporterRole: {
      type: String,
      enum: ["student", "mentor"],
      required: true,
    },
    category: {
      type: String,
      enum: ["account_termination", "mentorship_conduct", "technical", "other"],
      default: "other",
      required: true,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },
    status: {
      type: String,
      enum: ["open", "under_review", "resolved"],
      default: "open",
      index: true,
    },
    userMessagesCount: {
      type: Number,
      default: 1,
      min: 1,
      max: 3,
    },
    messages: {
      type: [GrievanceMessageSchema],
      default: [],
    },
    resolvedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    resolvedByName: {
      type: String,
      default: null,
      trim: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    resolutionNote: {
      type: String,
      default: null,
      trim: true,
      maxlength: 1000,
    },
  },
  {
    timestamps: true,
    collection: "grievances",
  }
);

GrievanceSchema.index({ reporterId: 1, status: 1, createdAt: -1 });
GrievanceSchema.index({ institutionId: 1, status: 1, updatedAt: -1 });

export const Grievance: Model<IGrievance> =
  mongoose.models.Grievance ||
  mongoose.model<IGrievance>("Grievance", GrievanceSchema);
