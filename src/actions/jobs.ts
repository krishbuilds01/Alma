"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { verifySessionUser } from "@/lib/dal";
import { isMentorRole, isStudentRole } from "@/lib/token-verify";
import {
  JobPost,
  JobReferralRequest,
  JOB_DOMAINS,
  JOB_TYPES,
  WORK_MODES,
  EXPERIENCE_LEVELS,
  type JobDomain,
  type JobType,
  type WorkMode,
  type ExperienceLevel,
} from "@/lib/models/JobPost";
import { User, AlumniProfile, StudentProfile } from "@/lib/models/User";

const optionalUrlSchema = z
  .string()
  .trim()
  .max(500, "URL is too long")
  .refine(
    (val) => val === "" || /^https?:\/\/.+/i.test(val),
    "Must be a valid http:// or https:// URL"
  )
  .optional()
  .default("");

const createJobSchema = z
  .object({
    title: z.string().trim().min(3, "Job title must be at least 3 characters").max(140),
    company: z.string().trim().min(2, "Company name is required").max(120),
    domain: z.enum(JOB_DOMAINS),
    jobType: z.enum(JOB_TYPES),
    workMode: z.enum(WORK_MODES),
    location: z.string().trim().min(2, "Location is required").max(120),
    experienceLevel: z.enum(EXPERIENCE_LEVELS).default("Entry / New Grad"),
    techStack: z
      .array(z.string().trim().min(1).max(40))
      .max(15, "Maximum 15 tech stack tags allowed")
      .default([]),
    salaryRange: z.string().trim().max(80).optional().default(""),
    description: z
      .string()
      .trim()
      .min(20, "Please provide a professional job description (at least 20 characters)")
      .max(5000),
    requirements: z.string().trim().max(3000).optional().default(""),
    applyUrl: optionalUrlSchema,
    offersReferral: z.boolean().default(false),
    referralNote: z.string().trim().max(600).optional().default(""),
    referralLimit: z.number().int().min(1).max(50).optional().nullable(),
  })
  .strict();

const referralRequestSchema = z
  .object({
    jobPostId: z.string().trim().min(1),
    note: z
      .string()
      .trim()
      .min(10, "Please write a brief note about why you are a strong fit (at least 10 characters)")
      .max(1200),
    resumeUrl: optionalUrlSchema,
    portfolioUrl: optionalUrlSchema,
  })
  .strict();

const referralResponseSchema = z
  .object({
    requestId: z.string().trim().min(1),
    status: z.enum(["referred", "declined"]),
    mentorResponseNote: z.string().trim().max(600).optional().default(""),
  })
  .strict();

export type CreateJobInput = z.infer<typeof createJobSchema>;

export interface SanitizedAlumniPoster {
  id: string;
  name: string;
  designation?: string;
  company?: string;
  avatarUrl?: string;
  graduationYear?: number;
  isVerified: boolean;
}

export interface StudentJobFeedItem {
  id: string;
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
  referralCount: number;
  myReferralStatus?: "pending" | "referred" | "declined" | null;
  myReferralNote?: string;
  postedBy: SanitizedAlumniPoster;
  createdAt: string;
}

export interface MentorReferralRequestItem {
  id: string;
  jobPostId: string;
  studentId: string;
  studentName: string;
  studentMajor?: string;
  studentGraduationYear?: number;
  studentAvatarUrl?: string;
  note: string;
  resumeUrl?: string;
  portfolioUrl?: string;
  status: "pending" | "referred" | "declined";
  mentorResponseNote?: string;
  createdAt: string;
}

export interface MentorJobPostItem {
  id: string;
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
  status: "active" | "closed";
  createdAt: string;
  referralRequests: MentorReferralRequestItem[];
}

function normalizeTechStack(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const clean = tag.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

export async function createJobPost(rawInput: CreateJobInput) {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    return { error: "Only verified alumni mentors can post jobs." };
  }

  const parsed = createJobSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Invalid job post details." };
  }

  const data = parsed.data;
  const institutionId = session.institutionId || "INST-001";

  await connectDB();

  const created = await JobPost.create({
    institutionId,
    postedById: new mongoose.Types.ObjectId(session.userId),
    title: data.title,
    company: data.company,
    domain: data.domain,
    jobType: data.jobType,
    workMode: data.workMode,
    location: data.location,
    experienceLevel: data.experienceLevel,
    techStack: normalizeTechStack(data.techStack),
    salaryRange: data.salaryRange || undefined,
    description: data.description,
    requirements: data.requirements || undefined,
    applyUrl: data.applyUrl || undefined,
    offersReferral: data.offersReferral,
    referralNote: data.offersReferral && data.referralNote ? data.referralNote : undefined,
    referralLimit: data.offersReferral && data.referralLimit ? data.referralLimit : undefined,
    status: "active",
  });

  revalidatePath("/mentor/jobs");
  revalidatePath("/student/jobs");

  return { success: true, id: String(created._id) };
}

export async function updateJobPost(jobId: string, rawInput: CreateJobInput) {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    return { error: "Unauthorized." };
  }
  if (!mongoose.isValidObjectId(jobId)) {
    return { error: "Invalid job post ID." };
  }

  const parsed = createJobSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Invalid job post details." };
  }

  const data = parsed.data;
  const institutionId = session.institutionId || "INST-001";

  await connectDB();

  const updated = await JobPost.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(jobId),
      postedById: new mongoose.Types.ObjectId(session.userId),
      institutionId,
    },
    {
      $set: {
        title: data.title,
        company: data.company,
        domain: data.domain,
        jobType: data.jobType,
        workMode: data.workMode,
        location: data.location,
        experienceLevel: data.experienceLevel,
        techStack: normalizeTechStack(data.techStack),
        salaryRange: data.salaryRange || undefined,
        description: data.description,
        requirements: data.requirements || undefined,
        applyUrl: data.applyUrl || undefined,
        offersReferral: data.offersReferral,
        referralNote: data.offersReferral && data.referralNote ? data.referralNote : undefined,
        referralLimit: data.offersReferral && data.referralLimit ? data.referralLimit : undefined,
      },
    },
    { new: true }
  );

  if (!updated) {
    return { error: "Job post not found or you do not have permission to edit it." };
  }

  revalidatePath("/mentor/jobs");
  revalidatePath("/student/jobs");
  return { success: true };
}

export async function toggleJobPostStatus(jobId: string, status: "active" | "closed") {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    return { error: "Unauthorized." };
  }
  if (!mongoose.isValidObjectId(jobId)) {
    return { error: "Invalid job post ID." };
  }

  await connectDB();

  const updated = await JobPost.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(jobId),
      postedById: new mongoose.Types.ObjectId(session.userId),
      institutionId: session.institutionId || "INST-001",
    },
    { $set: { status } },
    { new: true }
  );

  if (!updated) {
    return { error: "Job post not found." };
  }

  revalidatePath("/mentor/jobs");
  revalidatePath("/student/jobs");
  return { success: true };
}

export async function deleteJobPost(jobId: string) {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    return { error: "Unauthorized." };
  }
  if (!mongoose.isValidObjectId(jobId)) {
    return { error: "Invalid job post ID." };
  }

  await connectDB();

  const deleted = await JobPost.findOneAndDelete({
    _id: new mongoose.Types.ObjectId(jobId),
    postedById: new mongoose.Types.ObjectId(session.userId),
    institutionId: session.institutionId || "INST-001",
  });

  if (!deleted) {
    return { error: "Job post not found." };
  }

  await JobReferralRequest.deleteMany({ jobPostId: deleted._id });

  revalidatePath("/mentor/jobs");
  revalidatePath("/student/jobs");
  return { success: true };
}

export async function requestJobReferral(rawInput: {
  jobPostId: string;
  note: string;
  resumeUrl?: string;
  portfolioUrl?: string;
}) {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    return { error: "Only students can request job referrals." };
  }

  const parsed = referralRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Invalid referral request." };
  }

  const { jobPostId, note, resumeUrl, portfolioUrl } = parsed.data;
  if (!mongoose.isValidObjectId(jobPostId)) {
    return { error: "Invalid job post ID." };
  }

  const institutionId = session.institutionId || "INST-001";
  await connectDB();

  const job = await JobPost.findOne({
    _id: new mongoose.Types.ObjectId(jobPostId),
    institutionId,
    status: "active",
  }).lean();

  if (!job) {
    return { error: "This job post is no longer active." };
  }
  if (!job.offersReferral) {
    return { error: "The alumni poster is not offering referrals for this position." };
  }

  if (job.referralLimit && job.referralLimit > 0) {
    const usedSlots = await JobReferralRequest.countDocuments({
      jobPostId: job._id,
      institutionId,
      status: { $in: ["pending", "referred"] },
    });
    if (usedSlots >= job.referralLimit) {
      return { error: "All referral slots for this role have been filled." };
    }
  }

  const existing = await JobReferralRequest.findOne({
    jobPostId: job._id,
    studentId: new mongoose.Types.ObjectId(session.userId),
  }).lean();

  if (existing) {
    return { error: "You have already submitted a referral request for this job." };
  }

  await JobReferralRequest.create({
    institutionId,
    jobPostId: job._id,
    mentorId: job.postedById,
    studentId: new mongoose.Types.ObjectId(session.userId),
    note,
    resumeUrl: resumeUrl || undefined,
    portfolioUrl: portfolioUrl || undefined,
    status: "pending",
  });

  revalidatePath("/student/jobs");
  revalidatePath("/mentor/jobs");
  return { success: true };
}

export async function respondToReferralRequest(rawInput: {
  requestId: string;
  status: "referred" | "declined";
  mentorResponseNote?: string;
}) {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    return { error: "Unauthorized." };
  }

  const parsed = referralResponseSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Invalid response." };
  }

  const { requestId, status, mentorResponseNote } = parsed.data;
  if (!mongoose.isValidObjectId(requestId)) {
    return { error: "Invalid request ID." };
  }

  await connectDB();

  const updated = await JobReferralRequest.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(requestId),
      mentorId: new mongoose.Types.ObjectId(session.userId),
      institutionId: session.institutionId || "INST-001",
    },
    {
      $set: {
        status,
        mentorResponseNote: mentorResponseNote || undefined,
      },
    },
    { new: true }
  );

  if (!updated) {
    return { error: "Referral request not found." };
  }

  revalidatePath("/mentor/jobs");
  revalidatePath("/student/jobs");
  return { success: true };
}

export async function getStudentJobFeedData(
  studentId: string,
  institutionId: string
): Promise<{
  jobs: StudentJobFeedItem[];
  studentDefaults: { resumeUrl?: string; portfolioUrl?: string };
}> {
  await connectDB();

  const [jobDocs, studentProfileDoc, myRequests, referralCounts] = await Promise.all([
    JobPost.find({ institutionId, status: "active" })
      .sort({ createdAt: -1 })
      .limit(150)
      .lean(),
    StudentProfile.findOne({ userId: new mongoose.Types.ObjectId(studentId) })
      .select("socialLinks otherLinks")
      .lean(),
    JobReferralRequest.find({
      studentId: new mongoose.Types.ObjectId(studentId),
      institutionId,
    })
      .select("jobPostId status mentorResponseNote")
      .lean(),
    JobReferralRequest.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { institutionId, status: { $in: ["pending", "referred"] } } },
      { $group: { _id: "$jobPostId", count: { $sum: 1 } } },
    ]),
  ]);

  const posterIds = Array.from(new Set(jobDocs.map((j) => String(j.postedById))));
  const posterObjectIds = posterIds
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const [posterUsers, posterProfiles] =
    posterObjectIds.length > 0
      ? await Promise.all([
          User.find({ _id: { $in: posterObjectIds } })
            .select("_id name designation avatarUrl isVerified mentorProfile")
            .lean(),
          AlumniProfile.find({ userId: { $in: posterObjectIds } })
            .select("userId company jobTitle graduationYear avatarUrl")
            .lean(),
        ])
      : [[], []];

  // Never include email, phone, or physical address in student-facing poster payloads
  const userMap = new Map(posterUsers.map((u) => [String(u._id), u]));
  const profileMap = new Map(posterProfiles.map((p) => [String(p.userId), p]));
  const myRequestMap = new Map(myRequests.map((r) => [String(r.jobPostId), r]));
  const countMap = new Map(referralCounts.map((c) => [String(c._id), c.count]));

  const jobs: StudentJobFeedItem[] = jobDocs.map((job) => {
    const posterId = String(job.postedById);
    const u = userMap.get(posterId);
    const p = profileMap.get(posterId);
    const embedded = u?.mentorProfile as
      | {
          currentRole?: string;
          company?: string;
          jobTitle?: string;
          graduationYear?: number;
          avatarUrl?: string;
        }
      | undefined;

    const myReq = myRequestMap.get(String(job._id));

    return {
      id: String(job._id),
      title: job.title,
      company: job.company,
      domain: job.domain,
      jobType: job.jobType,
      workMode: job.workMode,
      location: job.location,
      experienceLevel: job.experienceLevel,
      techStack: job.techStack || [],
      salaryRange: job.salaryRange,
      description: job.description,
      requirements: job.requirements,
      applyUrl: job.applyUrl,
      offersReferral: Boolean(job.offersReferral),
      referralNote: job.referralNote,
      referralLimit: job.referralLimit,
      referralCount: countMap.get(String(job._id)) ?? 0,
      myReferralStatus: myReq ? myReq.status : null,
      myReferralNote: myReq?.mentorResponseNote,
      postedBy: {
        id: posterId,
        name: u?.name || "Alma Alumnus",
        designation:
          p?.jobTitle ||
          embedded?.jobTitle ||
          embedded?.currentRole ||
          u?.designation,
        company: p?.company || embedded?.company,
        avatarUrl: p?.avatarUrl || embedded?.avatarUrl || u?.avatarUrl,
        graduationYear: p?.graduationYear || embedded?.graduationYear,
        isVerified: Boolean(u?.isVerified),
      },
      createdAt: job.createdAt ? new Date(job.createdAt).toISOString() : new Date().toISOString(),
    };
  });

  const portfolioCandidate =
    studentProfileDoc?.otherLinks?.find((l) => /resume|cv/i.test(l.title))?.url ||
    studentProfileDoc?.socialLinks?.find((l) => /github|linkedin|portfolio/i.test(l.platform))?.url;

  return {
    jobs,
    studentDefaults: {
      resumeUrl: studentProfileDoc?.otherLinks?.find((l) => /resume|cv/i.test(l.title))?.url,
      portfolioUrl: portfolioCandidate,
    },
  };
}

export async function getMentorJobsData(
  mentorId: string,
  institutionId: string
): Promise<MentorJobPostItem[]> {
  await connectDB();

  const mentorObjectId = new mongoose.Types.ObjectId(mentorId);

  const [jobDocs, referralDocs] = await Promise.all([
    JobPost.find({ postedById: mentorObjectId, institutionId })
      .sort({ createdAt: -1 })
      .lean(),
    JobReferralRequest.find({ mentorId: mentorObjectId, institutionId })
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const studentIds = Array.from(new Set(referralDocs.map((r) => String(r.studentId))));
  const studentObjectIds = studentIds
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const [studentUsers, studentProfiles] =
    studentObjectIds.length > 0
      ? await Promise.all([
          User.find({ _id: { $in: studentObjectIds } })
            .select("_id name avatarUrl studentProfile")
            .lean(),
          StudentProfile.find({ userId: { $in: studentObjectIds } })
            .select("userId major graduationYear avatarUrl")
            .lean(),
        ])
      : [[], []];

  const userMap = new Map(studentUsers.map((u) => [String(u._id), u]));
  const profileMap = new Map(studentProfiles.map((p) => [String(p.userId), p]));

  const requestsByJob = new Map<string, MentorReferralRequestItem[]>();
  for (const req of referralDocs) {
    const sid = String(req.studentId);
    const u = userMap.get(sid);
    const p = profileMap.get(sid);
    const embedded = u?.studentProfile as
      | { major?: string; graduationYear?: number; avatarUrl?: string }
      | undefined;

    const item: MentorReferralRequestItem = {
      id: String(req._id),
      jobPostId: String(req.jobPostId),
      studentId: sid,
      studentName: u?.name || "Student",
      studentMajor: p?.major || embedded?.major,
      studentGraduationYear: p?.graduationYear || embedded?.graduationYear,
      studentAvatarUrl: p?.avatarUrl || embedded?.avatarUrl || u?.avatarUrl,
      note: req.note,
      resumeUrl: req.resumeUrl,
      portfolioUrl: req.portfolioUrl,
      status: req.status,
      mentorResponseNote: req.mentorResponseNote,
      createdAt: req.createdAt ? new Date(req.createdAt).toISOString() : new Date().toISOString(),
    };

    const list = requestsByJob.get(item.jobPostId) || [];
    list.push(item);
    requestsByJob.set(item.jobPostId, list);
  }

  return jobDocs.map((job) => ({
    id: String(job._id),
    title: job.title,
    company: job.company,
    domain: job.domain,
    jobType: job.jobType,
    workMode: job.workMode,
    location: job.location,
    experienceLevel: job.experienceLevel,
    techStack: job.techStack || [],
    salaryRange: job.salaryRange,
    description: job.description,
    requirements: job.requirements,
    applyUrl: job.applyUrl,
    offersReferral: Boolean(job.offersReferral),
    referralNote: job.referralNote,
    referralLimit: job.referralLimit,
    status: job.status,
    createdAt: job.createdAt ? new Date(job.createdAt).toISOString() : new Date().toISOString(),
    referralRequests: requestsByJob.get(String(job._id)) || [],
  }));
}
