import { cache } from "react";
import { cookies } from "next/headers";
import mongoose from "mongoose";
import { connectDB, toPlainDatabaseError } from "@/lib/db";
import { verifyAccessToken } from "@/lib/token-verify";
import { db } from "@/lib/auth";
import { User, StudentProfile, MentorProfile, AlumniProfile, type IUser } from "@/lib/models/User";
import { MentorshipRequest, Mentorship, MentorCapacity } from "@/lib/models/Mentorship";
import { getCached, setCached, invalidateCache } from "@/lib/redis";
import { MAX_MENTEES_PER_MENTOR, REDIS_MENTORS_CACHE_TTL_SECONDS } from "@/lib/config";
import { purgeExpiredUserAccount } from "@/lib/utils/account-termination";


export const getCachedUser = cache(async (userId: string) => {
  if (!userId) return null;
  await connectDB();
  if (mongoose.Types.ObjectId.isValid(userId)) {
    return User.findById(userId)
      .select(
        "name email role institutionId avatarUrl isVerified verificationStatus isDeleted isSuspended mustChangePassword terminationStatus terminationReason terminationRequestedAt terminationScheduledFor terminationAppealSubmitted terminationAppealText terminationAppealAt studentProfile mentorProfile"
      )
      .lean();
  }
  const baUser = await db.collection("user").findOne({ _id: userId, isDeleted: { $ne: true } } as never);
  return baUser as (Omit<IUser, "_id" | "email"> & { _id: unknown; email?: string }) | null;
});

export interface VerifiedSessionUser {
  userId: string;
  role: string;
  institutionId: string;
  isVerified: boolean;
  verificationStatus: string;
  mustChangePassword: boolean;
  terminationStatus: "none" | "pending_termination";
  terminationReason?: string | null;
  terminationScheduledFor?: string | null;
  terminationAppealSubmitted?: boolean;
  name: string;
  email?: string;
  user: Record<string, unknown>;
}

const getVerifiedSessionCore = cache(async (): Promise<VerifiedSessionUser | null> => {
  let token: string | undefined;
  try {
    const cookieStore = await cookies();
    token = cookieStore.get("access_token")?.value;
  } catch {
    return null;
  }

  if (!token) return null;

  const payload = await verifyAccessToken(token);
  if (!payload || typeof payload.sub !== "string") {
    return null;
  }

  let user: Record<string, unknown> | null = null;
  try {
    user = (await getCachedUser(payload.sub)) as Record<string, unknown> | null;
  } catch (err) {
    throw toPlainDatabaseError(err);
  }

  if (!user || user.isDeleted === true || user.isSuspended === true) {
    return null;
  }

  const rawTerminationStatus =
    user.terminationStatus === "pending_termination"
      ? "pending_termination"
      : "none";
  const scheduledDate =
    user.terminationScheduledFor instanceof Date
      ? user.terminationScheduledFor
      : typeof user.terminationScheduledFor === "string"
      ? new Date(user.terminationScheduledFor)
      : null;

  if (
    rawTerminationStatus === "pending_termination" &&
    scheduledDate &&
    !Number.isNaN(scheduledDate.getTime()) &&
    scheduledDate.getTime() <= Date.now() &&
    mongoose.Types.ObjectId.isValid(String(user._id))
  ) {
    await purgeExpiredUserAccount({
      _id: String(user._id),
      email: typeof user.email === "string" ? user.email : undefined,
      role: typeof user.role === "string" ? user.role : undefined,
      institutionId:
        typeof user.institutionId === "string" ? user.institutionId : undefined,
      terminationReason:
        typeof user.terminationReason === "string"
          ? user.terminationReason
          : null,
    });
    return null;
  }

  const email = typeof user.email === "string" ? user.email : undefined;
  const name =
    typeof user.name === "string" && user.name.trim()
      ? user.name
      : email
      ? email.split("@")[0]
      : "User";

  return {
    userId: String(user._id),
    role: String(user.role || ""),
    institutionId: typeof user.institutionId === "string" ? user.institutionId : "",
    isVerified: Boolean(user.isVerified),
    verificationStatus: String(user.verificationStatus || "pending"),
    mustChangePassword: Boolean(user.mustChangePassword),
    terminationStatus: rawTerminationStatus,
    terminationReason:
      typeof user.terminationReason === "string" ? user.terminationReason : null,
    terminationScheduledFor:
      scheduledDate && !Number.isNaN(scheduledDate.getTime())
        ? scheduledDate.toISOString()
        : null,
    terminationAppealSubmitted: Boolean(user.terminationAppealSubmitted),
    name,
    email,
    user,
  };
});

/**
 * Request-scoped DB-backed session verifier for Server Components & Server Actions.
 * By default restricts accounts in their 7-day pending termination notice period
 * unless allowPendingTermination is explicitly true (for notice & auth layouts).
 */
export async function verifySessionUser(options?: {
  allowPendingTermination?: boolean;
}): Promise<VerifiedSessionUser | null> {
  const session = await getVerifiedSessionCore();
  if (!session) return null;
  if (
    session.terminationStatus === "pending_termination" &&
    !options?.allowPendingTermination
  ) {
    return null;
  }
  return session;
}

export const getCachedStudentProfile = cache(async (userId: string) => {
  if (!userId) return null;
  await connectDB();
  return StudentProfile.findOne({ userId }).lean();
});

export const getCachedMentorProfile = cache(async (userId: string) => {
  if (!userId) return null;
  await connectDB();
  return MentorProfile.findOne({ userId }).lean();
});

export const getCachedPendingRequestsCount = cache(async (mentorId: string) => {
  if (!mentorId) return 0;
  await connectDB();
  return MentorshipRequest.countDocuments({
    mentorId,
    status: "pending",
  });
});

export const getCachedActiveMentorships = cache(async (studentId: string) => {
  if (!studentId) return [];
  await connectDB();
  return Mentorship.find({
    studentId,
    status: "active",
    isDeleted: { $ne: true },
  })
    .select("mentorId")
    .lean();
});

// DISTRIBUTED MENTOR DIRECTORY CACHING (UPSTASH REDIS)

export interface CachedMentorSkill {
  name: string;
  endorsements?: number;
}

export interface CachedAvailabilitySlot {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface CachedReliabilityStats {
  requestsReceived?: number;
  requestsAnswered?: number;
  requestsAccepted?: number;
  avgResponseTimeHours?: number;
  sessionsScheduled?: number;
  sessionsCompleted?: number;
  sessionsCancelled?: number;
}

export interface CachedMentorBase {
  id: string;
  mentorId: string;
  name: string;
  avatarUrl?: string;
  company: string;
  jobTitle: string;
  industry: string;
  expertiseTags: string[];
  skills: Array<CachedMentorSkill | string>;
  skillsCanTeach?: string[];
  topicsCanMentor?: string[];
  bio?: string;
  headline?: string;
  department?: string;
  graduationYear?: number;
  yearsOfExperience?: number;
  availabilitySchedule?: CachedAvailabilitySlot[];
  reliabilityStats?: CachedReliabilityStats;
  maxMentees: number;
  activeMentees: number;
  pendingReservations?: number;
  institutionId?: string;
}

export const MENTORS_DIRECTORY_CACHE_KEY = "mentors:base_directory:v3";
const DIRECTORY_VERSION_CACHE_KEY = "mentors:base_directory:version";

const globalForDal = globalThis as typeof globalThis & {
  __almaMentorDirectoryVersion?: number;
  __almaDirectoryCacheKeys?: Set<string>;
  __almaDirectoryInflight?: Map<string, Promise<CachedMentorBase[]>>;
};

export function getMentorDirectoryVersion(): number {
  return globalForDal.__almaMentorDirectoryVersion ?? 1;
}

const INSTITUTION_ALIASES = ["INST-001", "Lovely Professional University"];

function normalizeInstitutionId(institutionId?: string): string {
  const id = institutionId?.trim() || "";
  return !id || INSTITUTION_ALIASES.includes(id) ? "INST-001" : id;
}

function getScopedDirectoryCacheKey(institutionId?: string): string {
  return `${MENTORS_DIRECTORY_CACHE_KEY}:${normalizeInstitutionId(institutionId)}`;
}

export async function getBaseMentorDirectory(institutionId?: string): Promise<CachedMentorBase[]> {
  const cacheKey = getScopedDirectoryCacheKey(institutionId);
  if (!globalForDal.__almaDirectoryCacheKeys) {
    globalForDal.__almaDirectoryCacheKeys = new Set([MENTORS_DIRECTORY_CACHE_KEY]);
  }
  globalForDal.__almaDirectoryCacheKeys.add(cacheKey);

  const cached = await getCached<CachedMentorBase[]>(cacheKey);
  if (cached && Array.isArray(cached)) {
    return cached;
  }

  if (!globalForDal.__almaDirectoryInflight) {
    globalForDal.__almaDirectoryInflight = new Map();
  }

  const inflight = globalForDal.__almaDirectoryInflight.get(cacheKey);
  if (inflight) {
    return inflight;
  }

  const loadPromise = (async (): Promise<CachedMentorBase[]> => {
    await connectDB();

    const userFilter: Record<string, unknown> = {
      role: { $in: ["alumni", "alumni_mentor"] },
      isVerified: true,
      verificationStatus: "verified",
      isDeleted: { $ne: true },
      isSuspended: { $ne: true },
      terminationStatus: { $ne: "pending_termination" },
    };
    const scope = normalizeInstitutionId(institutionId);
    if (scope === "INST-001") {
      userFilter.$or = [
        { institutionId: { $in: INSTITUTION_ALIASES } },
        { institutionId: { $exists: false } },
        { institutionId: null },
        { institutionId: "" },
      ];
    } else {
      userFilter.institutionId = scope;
    }

    // Strictly filter for alumni who are verified by an alumni officer
    const verifiedUsers = (await User.find(userFilter)
      .select("_id name avatarUrl institutionId mentorProfile")
      .lean()) as unknown as Array<{
        _id: unknown;
        name?: string;
        avatarUrl?: string;
        institutionId?: string;
        mentorProfile?: Record<string, unknown>;
      }>;

    if (verifiedUsers.length === 0) {
      await setCached(cacheKey, [], 30);
      return [];
    }

  const verifiedUserIds = verifiedUsers.map((u) => String(u._id));
  const verifiedUserMap = new Map(verifiedUsers.map((u) => [String(u._id), u]));

  interface CapacityRecord {
    _id: unknown;
    mentorId: string;
    maxMentees: number;
    activeMentees: number;
    pendingReservations?: number;
    acceptingRequests?: boolean;
  }

  const availableCapacities = (await MentorCapacity.find({
    mentorId: { $in: verifiedUserIds },
    acceptingRequests: { $ne: false },
    status: { $ne: "paused" },
    $expr: {
      $lt: [
        { $add: ["$activeMentees", { $ifNull: ["$pendingReservations", 0] }] },
        "$maxMentees",
      ],
    },
  }).lean()) as unknown as CapacityRecord[];

  if (availableCapacities.length === 0) {
    await setCached(cacheKey, [], 30);
    return [];
  }

  const availableMentorIds: string[] = availableCapacities.map((c) => String(c.mentorId));

  const combinedProfiles = (await AlumniProfile.find({
    userId: { $in: availableMentorIds },
    isVerified: { $ne: false },
  }).lean()) as unknown as Array<{
    _id: unknown;
    userId: unknown;
    avatarUrl?: string;
    company?: string;
    jobTitle?: string;
    industry?: string;
    expertiseTags?: string[];
    skills?: Array<{ name?: string; endorsements?: number } | string>;
    skillsCanTeach?: string[];
    topicsCanMentor?: string[];
    bio?: string;
    headline?: string;
    department?: string;
    graduationYear?: number;
    yearsOfExperience?: number;
    availabilitySchedule?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
    reliabilityStats?: CachedReliabilityStats;
    availability?: string;
  }>;

  const profileMap = new Map(
    combinedProfiles.map((p) => [String(p.userId), p])
  );

  const sanitizedDirectory: CachedMentorBase[] = availableCapacities
    .map((capacity): CachedMentorBase | null => {
      const mentorUserId = String(capacity.mentorId);
      const userDoc = verifiedUserMap.get(mentorUserId);
      if (!userDoc) return null;

      const standalone = profileMap.get(mentorUserId);
      const embedded = (userDoc.mentorProfile || {}) as Record<string, unknown>;

      // Strictly exclude mentors whose availability is stopped or waitlist
      const isStopped =
        embedded?.availability === "stopped" ||
        embedded?.availability === "waitlist" ||
        embedded?.availability === "paused" ||
        standalone?.availability === "stopped" ||
        standalone?.availability === "waitlist" ||
        standalone?.availability === "paused" ||
        capacity.acceptingRequests === false;

      if (isStopped) return null;

      const maxMentees = Math.min(capacity.maxMentees ?? 1, MAX_MENTEES_PER_MENTOR);
      const activeMentees = capacity.activeMentees ?? 0;
      const pendingReservations = capacity.pendingReservations ?? 0;
      if (maxMentees <= 0 || activeMentees + pendingReservations >= maxMentees) return null;

      const sanitizedSkills: Array<CachedMentorSkill | string> = Array.isArray(standalone?.skills)
        ? standalone.skills
            .filter((s) => typeof s === "string" || (s && typeof s.name === "string"))
            .map((s) =>
              typeof s === "string"
                ? s
                : {
                    name: String(s.name),
                    ...(typeof s.endorsements === "number"
                      ? { endorsements: s.endorsements }
                      : {}),
                  }
            )
        : [];

      const sanitizedSchedule: CachedAvailabilitySlot[] | undefined = Array.isArray(
        standalone?.availabilitySchedule
      )
        ? standalone.availabilitySchedule.map((slot) => ({
            dayOfWeek: Number(slot.dayOfWeek),
            startTime: String(slot.startTime),
            endTime: String(slot.endTime),
          }))
        : undefined;

      const rel = standalone?.reliabilityStats;
      const sanitizedReliability: CachedReliabilityStats | undefined = rel
        ? {
            ...(typeof rel.requestsReceived === "number"
              ? { requestsReceived: rel.requestsReceived }
              : {}),
            ...(typeof rel.requestsAnswered === "number"
              ? { requestsAnswered: rel.requestsAnswered }
              : {}),
            ...(typeof rel.requestsAccepted === "number"
              ? { requestsAccepted: rel.requestsAccepted }
              : {}),
            ...(typeof rel.avgResponseTimeHours === "number"
              ? { avgResponseTimeHours: rel.avgResponseTimeHours }
              : {}),
            ...(typeof rel.sessionsScheduled === "number"
              ? { sessionsScheduled: rel.sessionsScheduled }
              : {}),
            ...(typeof rel.sessionsCompleted === "number"
              ? { sessionsCompleted: rel.sessionsCompleted }
              : {}),
            ...(typeof rel.sessionsCancelled === "number"
              ? { sessionsCancelled: rel.sessionsCancelled }
              : {}),
          }
        : undefined;

      const resolvedAvatarUrl =
        (typeof standalone?.avatarUrl === "string" && standalone.avatarUrl.trim()
          ? standalone.avatarUrl.trim()
          : undefined) ||
        (typeof embedded?.avatarUrl === "string" && embedded.avatarUrl.trim()
          ? embedded.avatarUrl.trim()
          : undefined) ||
        (typeof userDoc.avatarUrl === "string" && userDoc.avatarUrl.trim()
          ? userDoc.avatarUrl.trim()
          : undefined);

      return {
        id: String(standalone?._id || userDoc._id),
        mentorId: mentorUserId,
        name: userDoc.name || "Alumni Mentor",
        ...(resolvedAvatarUrl ? { avatarUrl: resolvedAvatarUrl } : {}),
        company: (standalone?.company || embedded?.company || "Independent") as string,
        jobTitle: (standalone?.jobTitle || embedded?.jobTitle || "Mentor") as string,
        industry: (standalone?.industry || embedded?.industry || "Technology") as string,
        expertiseTags: (
          (standalone?.expertiseTags?.length ? standalone.expertiseTags : embedded?.expertiseTags) || []
        ) as string[],
        skills: sanitizedSkills,
        skillsCanTeach: Array.isArray(standalone?.skillsCanTeach)
          ? [...standalone.skillsCanTeach]
          : undefined,
        topicsCanMentor: Array.isArray(standalone?.topicsCanMentor)
          ? [...standalone.topicsCanMentor]
          : undefined,
        bio: typeof standalone?.bio === "string" ? standalone.bio : undefined,
        headline: typeof standalone?.headline === "string" ? standalone.headline : undefined,
        department: typeof standalone?.department === "string" ? standalone.department : undefined,
        graduationYear:
          typeof standalone?.graduationYear === "number" ? standalone.graduationYear : undefined,
        yearsOfExperience:
          typeof standalone?.yearsOfExperience === "number"
            ? standalone.yearsOfExperience
            : undefined,
        availabilitySchedule: sanitizedSchedule,
        reliabilityStats: sanitizedReliability,
        maxMentees,
        activeMentees,
        pendingReservations,
        institutionId: normalizeInstitutionId(userDoc.institutionId),
      };
    })
    .filter((m): m is CachedMentorBase => m !== null);

    await setCached(
      cacheKey,
      sanitizedDirectory,
      sanitizedDirectory.length > 0 ? REDIS_MENTORS_CACHE_TTL_SECONDS : 30
    );

    return sanitizedDirectory;
  })();

  globalForDal.__almaDirectoryInflight.set(cacheKey, loadPromise);
  try {
    return await loadPromise;
  } finally {
    globalForDal.__almaDirectoryInflight.delete(cacheKey);
  }
}

export async function invalidateMentorDirectoryCache(institutionId?: string): Promise<void> {
  globalForDal.__almaMentorDirectoryVersion = getMentorDirectoryVersion() + 1;
  const keys = new Set<string>([
    MENTORS_DIRECTORY_CACHE_KEY,
    getScopedDirectoryCacheKey("all"),
    getScopedDirectoryCacheKey("INST-001"),
    DIRECTORY_VERSION_CACHE_KEY,
  ]);
  if (institutionId && institutionId.trim()) {
    keys.add(getScopedDirectoryCacheKey(institutionId));
  }
  if (globalForDal.__almaDirectoryCacheKeys) {
    for (const k of globalForDal.__almaDirectoryCacheKeys) {
      keys.add(k);
    }
  }
  await invalidateCache(...Array.from(keys));
}
