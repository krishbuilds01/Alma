import mongoose, { Schema, Document, Model } from "mongoose";
import {
  JOB_DOMAINS,
  JOB_TYPES,
  WORK_MODES,
  EXPERIENCE_LEVELS,
  type JobDomain,
  type JobType,
  type WorkMode,
  type ExperienceLevel,
} from "@/lib/job-constants";

export {
  JOB_DOMAINS,
  JOB_TYPES,
  WORK_MODES,
  EXPERIENCE_LEVELS,
  type JobDomain,
  type JobType,
  type WorkMode,
  type ExperienceLevel,
};

export interface IJobPost extends Document {
  _id: mongoose.Types.ObjectId;
  institutionId: string;
  postedById: mongoose.Types.ObjectId;
  title: string;
  company: string;
  domain: JobDomain;
  jobType: JobType;
  workMode: WorkMode;
  location: string;
  experienceLevel: ExperienceLevel;
  techStack: string[];
  salaryRange?: string;
  description: string;
  requirements?: string;
  applyUrl?: string;
  offersReferral: boolean;
  referralNote?: string;
  referralLimit?: number;
  expiresAt: Date;
  status: "active" | "closed";
  createdAt: Date;
  updatedAt: Date;
}

const JobPostSchema = new Schema<IJobPost>(
  {
    institutionId: {
      type: String,
      required: true,
      default: "INST-001",
      trim: true,
      index: true,
    },
    postedById: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    company: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    domain: {
      type: String,
      enum: JOB_DOMAINS,
      required: true,
      index: true,
    },
    jobType: {
      type: String,
      enum: JOB_TYPES,
      required: true,
      index: true,
    },
    workMode: {
      type: String,
      enum: WORK_MODES,
      required: true,
      index: true,
    },
    location: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    experienceLevel: {
      type: String,
      enum: EXPERIENCE_LEVELS,
      default: "Entry / New Grad",
    },
    techStack: {
      type: [String],
      default: [],
      index: true,
    },
    salaryRange: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    requirements: {
      type: String,
      trim: true,
      maxlength: 3000,
    },
    applyUrl: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    offersReferral: {
      type: Boolean,
      default: false,
      index: true,
    },
    referralNote: {
      type: String,
      trim: true,
      maxlength: 600,
    },
    referralLimit: {
      type: Number,
      min: 1,
      max: 50,
    },
    status: {
      type: String,
      enum: ["active", "closed"],
      default: "active",
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: "jobposts",
  }
);

JobPostSchema.index({ institutionId: 1, status: 1, createdAt: -1 });
JobPostSchema.index({ institutionId: 1, domain: 1, jobType: 1, offersReferral: 1 });
// MongoDB removes expired listings asynchronously; feed queries also filter by expiresAt.
JobPostSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface IJobReferralRequest extends Document {
  _id: mongoose.Types.ObjectId;
  institutionId: string;
  jobPostId: mongoose.Types.ObjectId;
  mentorId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  note: string;
  resumeUrl?: string;
  portfolioUrl?: string;
  status: "pending" | "referred" | "declined";
  mentorResponseNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

const JobReferralRequestSchema = new Schema<IJobReferralRequest>(
  {
    institutionId: {
      type: String,
      required: true,
      default: "INST-001",
      trim: true,
      index: true,
    },
    jobPostId: {
      type: Schema.Types.ObjectId,
      ref: "JobPost",
      required: true,
      index: true,
    },
    mentorId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    note: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1200,
    },
    resumeUrl: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    portfolioUrl: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: ["pending", "referred", "declined"],
      default: "pending",
      index: true,
    },
    mentorResponseNote: {
      type: String,
      trim: true,
      maxlength: 600,
    },
  },
  {
    timestamps: true,
    collection: "jobreferralrequests",
  }
);

JobReferralRequestSchema.index({ jobPostId: 1, studentId: 1 }, { unique: true });

export const JobPost: Model<IJobPost> =
  mongoose.models.JobPost || mongoose.model<IJobPost>("JobPost", JobPostSchema);

export const JobReferralRequest: Model<IJobReferralRequest> =
  mongoose.models.JobReferralRequest ||
  mongoose.model<IJobReferralRequest>("JobReferralRequest", JobReferralRequestSchema);
