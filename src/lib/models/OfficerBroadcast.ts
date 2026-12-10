import mongoose, { Schema, Document, Model } from "mongoose";

export type OfficerBroadcastAudience = "alumni" | "mentees" | "both";
export type OfficerBroadcastPriority = "normal" | "important";

export interface IOfficerBroadcast extends Document {
  institutionId: string;
  authorId: mongoose.Types.ObjectId;
  authorName: string;
  targetAudience: OfficerBroadcastAudience;
  title: string;
  content: string;
  priority: OfficerBroadcastPriority;
  readBy?: string[];
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const OfficerBroadcastSchema = new Schema<IOfficerBroadcast>(
  {
    institutionId: {
      type: String,
      default: "INST-001",
      index: true,
    },
    authorId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    authorName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    targetAudience: {
      type: String,
      enum: ["alumni", "mentees", "both"],
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000,
    },
    priority: {
      type: String,
      enum: ["normal", "important"],
      default: "normal",
    },
    readBy: {
      type: [String],
      default: [],
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: "officer_broadcasts",
  }
);

OfficerBroadcastSchema.index({
  institutionId: 1,
  isDeleted: 1,
  targetAudience: 1,
  createdAt: -1,
});

if (
  mongoose.models.OfficerBroadcast &&
  !mongoose.models.OfficerBroadcast.schema.path("readBy")
) {
  delete (mongoose.models as Record<string, unknown>).OfficerBroadcast;
  if (typeof mongoose.deleteModel === "function") {
    try {
      mongoose.deleteModel("OfficerBroadcast");
    } catch {
      // Ignore if not registered on active connection
    }
  }
}

export const OfficerBroadcast: Model<IOfficerBroadcast> =
  mongoose.models.OfficerBroadcast ||
  mongoose.model<IOfficerBroadcast>("OfficerBroadcast", OfficerBroadcastSchema);
