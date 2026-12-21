"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { connectDB, startSafeTransaction } from "@/lib/db";
import { MentorshipRequest, MentorCapacity, Mentorship, User, MentorProfile } from "@/lib/models";
import { Session } from "@/lib/models/Mentorship";
import { SharedNote } from "@/lib/models/Communication";
import { MentorSession, MentorSessionSlot } from "@/lib/models/MentorSession";
import { Action } from "@/lib/models/Tasks";
import { AuditLog } from "@/lib/models/Analytics";
import { broadcastMessage } from "@/lib/pusher-server";
import { checkSessionOverlap, calculateSessionInterval } from "@/lib/utils/scheduling";
import { generate5MinSlots, roundToFiveMinutes } from "@/lib/session-service";
import { isMentorRole, isStudentRole } from "@/lib/token-verify";
import {
  MAX_MENTEES_PER_MENTOR,
  MAX_MENTORS_PER_STUDENT,
  MAX_PENDING_REQUESTS_PER_STUDENT,
} from "@/lib/config";
import { invalidateMentorDirectoryCache, verifySessionUser } from "@/lib/dal";
import { invalidateCache, acquireMentorLock, releaseMentorLock } from "@/lib/redis";
import { STANDARD_INDUSTRIES } from "@/lib/recommendation/taxonomy";
import { syncMentorProfileToMlService } from "@/lib/recommendation/sync";

export interface RequestMentorshipResult {
  success: boolean;
  message?: string;
  error?: string;
  requestId?: string;
}

/**
 * Server Action: Submit a new mentorship request.
 *
 * Enforces:
 * 1. Authentication check via JWT access token cookie
 * 2. Pending request throttling (max 3 pending requests per student)
 * 3. Prevention of duplicate requests or active mentorships
 * 4. Invariant: Mentor declared capacity must never be exceeded
 */
export async function requestMentorship(
  mentorId: string,
  message: string
): Promise<RequestMentorshipResult> {
  try {
    await connectDB();

    // 1. Authenticate student via live DB session
    const session = await verifySessionUser();
    if (!session) {
      return {
        success: false,
        error: "Please sign in to send a mentorship request.",
      };
    }

    const studentId = session.userId;
    if (!isStudentRole(session.role)) {
      return {
        success: false,
        error: "Only student accounts can submit mentorship requests.",
      };
    }

    // 2. Validate inputs
    const trimmedMessage = message ? message.trim() : "";
    if (!trimmedMessage) {
      return {
        success: false,
        error: "Please include a personalized note explaining what advice or mentorship you seek.",
      };
    }

    if (trimmedMessage.length > 1000) {
      return {
        success: false,
        error: "Your note is too long (maximum 1,000 characters).",
      };
    }

    if (!mentorId || !mongoose.Types.ObjectId.isValid(mentorId)) {
      return {
        success: false,
        error: "Invalid mentor identifier provided.",
      };
    }

    if (studentId === mentorId) {
      return {
        success: false,
        error: "You cannot request mentorship from yourself.",
      };
    }

    const lockToken = await acquireMentorLock(mentorId, studentId);
    if (!lockToken) {
      return {
        success: false,
        error:
          "This mentor is currently processing another mentorship request. Please try again in a moment.",
      };
    }

    try {
      // 3. Verify mentor exists, belongs to the same institution, is an alumni, and is officially verified
      const [mentorUser, studentUser] = await Promise.all([
        User.findById(mentorId),
        User.findById(studentId).select("institutionId").lean(),
      ]);
      if (!mentorUser) {
        return {
          success: false,
          error: "The selected mentor could not be found.",
        };
      }

      const studentInstitutionId =
        session.institutionId ||
        studentUser?.institutionId ||
        "INST-001";
      const mentorInstitutionId = mentorUser.institutionId || "INST-001";
      if (studentInstitutionId !== mentorInstitutionId) {
        return {
          success: false,
          error: "You can only request mentorship from verified alumni of your institution.",
        };
      }

      if (mentorUser.role !== "alumni" && mentorUser.role !== "alumni_mentor") {
        return {
          success: false,
          error: "The selected user is not registered as a mentor.",
        };
      }

      if (!mentorUser.isVerified || mentorUser.verificationStatus !== "verified") {
        return {
          success: false,
          error: "This alumni mentor has not been verified by an alumni relations officer yet.",
        };
      }

      // 4. Invariant: Mentor capacity must never be exceeded and requests must not be stopped
      const capacity = await MentorCapacity.findOne({ mentorId });
      const standaloneProfile = await MentorProfile.findOne({ userId: mentorId }).lean();

      const isStopped =
        capacity?.acceptingRequests === false ||
        capacity?.status === "paused" ||
        mentorUser.mentorProfile?.availability === "stopped" ||
        mentorUser.mentorProfile?.availability === "waitlist" ||
        (standaloneProfile as { availability?: string })?.availability === "stopped" ||
        (standaloneProfile as { availability?: string })?.availability === "waitlist";

      if (isStopped) {
        return {
          success: false,
          error: "This mentor has stopped accepting new mentorship requests.",
        };
      }

      const effectiveMentorLimit = Math.min(
        capacity?.maxMentees ?? MAX_MENTEES_PER_MENTOR,
        MAX_MENTEES_PER_MENTOR
      );
      const effectiveUsedSlots =
        (capacity?.activeMentees ?? 0) + (capacity?.pendingReservations ?? 0);
      if (effectiveMentorLimit <= 0 || effectiveUsedSlots >= effectiveMentorLimit) {
        return {
          success: false,
          error: "This mentor is currently at full capacity and cannot accept new mentees.",
        };
      }

      // 5. Throttling: Max active mentorships and pending requests per student
      const [pendingCount, activeStudentMentorships] = await Promise.all([
        MentorshipRequest.countDocuments({ studentId, status: "pending" }),
        Mentorship.countDocuments({ studentId, status: "active" }),
      ]);

      if (activeStudentMentorships >= MAX_MENTORS_PER_STUDENT) {
        return {
          success: false,
          error: `You have reached the maximum limit of ${MAX_MENTORS_PER_STUDENT} active mentors.`,
        };
      }

      if (pendingCount >= MAX_PENDING_REQUESTS_PER_STUDENT) {
        return {
          success: false,
          error: `You have reached the maximum limit of ${MAX_PENDING_REQUESTS_PER_STUDENT} active pending requests. Please wait for mentors to reply before requesting more.`,
        };
      }

      // 6. Check for duplicate pending request
      const existingRequest = await MentorshipRequest.findOne({
        studentId,
        mentorId,
        status: "pending",
      });

      if (existingRequest) {
        return {
          success: false,
          error: "You already have a pending mentorship request with this mentor.",
        };
      }

      // 7. Check for already active mentorship
      const existingMentorship = await Mentorship.findOne({
        studentId,
        mentorId,
        status: "active",
      });

      if (existingMentorship) {
        return {
          success: false,
          error: "You already have an active mentorship with this mentor.",
        };
      }

      // 8. Create new MentorshipRequest
      const newRequest = await MentorshipRequest.create({
        studentId,
        mentorId,
        status: "pending",
        message: trimmedMessage,
      });

      // Revalidate dashboard so request counts & buttons update immediately
      revalidatePath("/dashboard");
      revalidatePath("/student/mentors");
      revalidatePath("/student/dashboard");

      return {
        success: true,
        message: "Mentorship request sent successfully!",
        requestId: String(newRequest._id),
      };
    } finally {
      await releaseMentorLock(mentorId, lockToken);
    }
  } catch (error) {
    console.error("requestMentorship server action error:", error);
    return {
      success: false,
      error: "An unexpected error occurred while sending your request. Please try again.",
    };
  }
}

// ============================================================================
// STEP 2: DISCOVERY & SCORING SERVER ACTION (BATCH / INFINITE SCROLL)
// ============================================================================

export interface ScoredMentorCardItem {
  id: string;
  mentorId: string;
  name: string;
  avatarUrl?: string;
  headline?: string;
  company: string;
  jobTitle: string;
  industry: string;
  expertiseTags: string[];
  activeMentees: number;
  maxMentees: number;
  remainingSpots: number;
  score: number;
  rationale: string;
  sharedSkills: string[];
  hasIndustryFit: boolean;
  hasRoleFit: boolean;
  isAtCapacity: boolean;
  hasPendingRequest: boolean;
  hasActiveMentorship: boolean;
  scoreBreakdown?: {
    semantic: number;
    skillCoverage: number;
    careerRelevance: number;
    mentoringCapability: number;
    seniority: number;
    availability: number;
    reliability: number;
    rating: number;
  };
  reasons?: string[];
  canTeachSkills?: string[];
  compatibleTimes?: string[];
  yearsOfExperience?: number;
}

export interface FetchMentorsBatchResult {
  success: boolean;
  mentors: ScoredMentorCardItem[];
  total: number;
  page: number;
  hasMore: boolean;
  pendingRequestsCount: number;
  maxPendingAllowed: number;
  hasReachedPendingLimit: boolean;
  error?: string;
}

export async function fetchScoredMentorsAction({
  page = 1,
  limit = 12,
  search = "",
  industry = "",
}: {
  page?: number;
  limit?: number;
  search?: string;
  industry?: string;
}): Promise<FetchMentorsBatchResult> {
  try {
    await connectDB();
    const { matchMentors } = await import("@/lib/utils/matching");
    const { StudentProfile, MentorProfile } = await import("@/lib/models/User");
    const { MAX_MENTEES_PER_MENTOR } = await import("@/lib/config");

    // 1. Require authenticated student session from DB (fail closed)
    const session = await verifySessionUser();
    if (!session) {
      return {
        success: false,
        mentors: [],
        total: 0,
        page: 1,
        hasMore: false,
        pendingRequestsCount: 0,
        maxPendingAllowed: MAX_PENDING_REQUESTS_PER_STUDENT,
        hasReachedPendingLimit: false,
        error: "Authentication required to browse mentors.",
      };
    }
    if (!isStudentRole(session.role)) {
      return {
        success: false,
        mentors: [],
        total: 0,
        page: 1,
        hasMore: false,
        pendingRequestsCount: 0,
        maxPendingAllowed: MAX_PENDING_REQUESTS_PER_STUDENT,
        hasReachedPendingLimit: false,
        error: "Forbidden: Only students can access mentor recommendations.",
      };
    }

    const studentId = session.userId;
    let studentProfileData: {
      studentId?: string;
      institutionId?: string;
      skills?: string[];
      skillsToDevelop?: string[];
      targetIndustries?: string[];
      major?: string;
      department?: string;
      graduationYear?: number;
      bio?: string;
      targetRole?: string;
      careerGoals?: string;
      knowledgeGaps?: string[];
      rawQuery?: string;
    } = {
      studentId,
      institutionId: session.institutionId || "INST-001",
      skills: ["TypeScript", "Next.js", "System Design", "Docker", "PostgreSQL"],
      targetIndustries: ["Technology", "Financial Technology", "Cloud Infrastructure"],
      major: "Computer Science",
    };

    const user = session.user as {
      institutionId?: string;
      studentProfile?: Record<string, unknown>;
    };
    const sp = await StudentProfile.findOne({ userId: studentId }).lean();
    const embeddedSp = user?.studentProfile as
      | {
          skills?: string[];
          skillsToDevelop?: string[];
          targetIndustries?: string[];
          major?: string;
          department?: string;
          graduationYear?: number;
          bio?: string;
          targetJobRole?: string;
          careerGoals?: string;
          knowledgeGaps?: string[];
        }
      | undefined;
    studentProfileData = {
      studentId,
      institutionId: session.institutionId || user?.institutionId || "INST-001",
      skills: (sp?.skills?.length ? sp.skills : embeddedSp?.skills) || studentProfileData.skills,
      skillsToDevelop:
        (sp?.skillsToDevelop?.length ? sp.skillsToDevelop : embeddedSp?.skillsToDevelop) || [],
      targetIndustries: sp?.targetIndustries?.length
        ? sp.targetIndustries
        : embeddedSp?.targetIndustries || studentProfileData.targetIndustries,
      major: sp?.major || embeddedSp?.major || "Computer Science",
      department: sp?.department || embeddedSp?.department,
      graduationYear: sp?.graduationYear || embeddedSp?.graduationYear,
      bio: sp?.bio || embeddedSp?.bio || "",
      targetRole: sp?.targetJobRole || embeddedSp?.targetJobRole,
      careerGoals: sp?.careerGoals || embeddedSp?.careerGoals,
      knowledgeGaps: sp?.knowledgeGaps || embeddedSp?.knowledgeGaps || [],
    };
    if (search.trim()) {
      studentProfileData.rawQuery = search.trim();
    }

    // 2. Fetch pending requests count for this student
    // 2 & 3. Fetch student requests and all eligible mentors in PARALLEL (Eliminates sequential waterfalls)
    const [pendingReqs, activeMentorships, mentorUsers] = await Promise.all([
      studentId
        ? MentorshipRequest.find({ studentId, status: "pending" }).select("mentorId").lean()
        : Promise.resolve([]),
      studentId
        ? Mentorship.find({ studentId, status: "active" }).select("mentorId").lean()
        : Promise.resolve([]),
      User.find({
        role: { $in: ["alumni", "alumni_mentor"] },
        isVerified: true,
        verificationStatus: "verified",
        isDeleted: { $ne: true },
        ...(studentId ? { _id: { $ne: studentId } } : {}),
      })
        .select("_id name institutionId mentorProfile")
        .lean(),
    ]);

    const pendingRequestsCount = pendingReqs.length;
    const pendingMentorIds = new Set(pendingReqs.map((r) => String(r.mentorId)));
    const activeMentorIds = new Set(activeMentorships.map((m) => String(m.mentorId)));
    const hasReachedPendingLimit = pendingRequestsCount >= MAX_PENDING_REQUESTS_PER_STUDENT;

    const mentorUserIds = mentorUsers.map((u) => u._id);

    // Fetch standalone profiles and capacity records in PARALLEL
    const [standaloneProfiles, capacityRecords] = await Promise.all([
      MentorProfile.find({
        userId: { $in: mentorUserIds },
        isVerified: { $ne: false },
      }).lean(),
      MentorCapacity.find({
        mentorId: { $in: mentorUserIds },
        acceptingRequests: { $ne: false },
        status: { $ne: "paused" },
      }).lean(),
    ]);

    const profileMap = new Map(standaloneProfiles.map((p) => [String(p.userId), p]));
    const capacityMap = new Map(capacityRecords.map((c) => [String(c.mentorId), c]));

    // Construct raw mentor list for scoring utility
    type RawMentorItem = Parameters<typeof matchMentors>[1][number];
    const rawMentorList: RawMentorItem[] = mentorUsers.flatMap((u) => {
      const userIdStr = String(u._id);
      const standalone = profileMap.get(userIdStr) as Record<string, unknown> | undefined;
      const embedded = (u.mentorProfile || {}) as Record<string, unknown>;
      const capacity = capacityMap.get(userIdStr);

      // Exclude mentor if capacity record explicitly has acceptingRequests false or status paused
      if (capacity?.acceptingRequests === false || capacity?.status === "paused") {
        return [];
      }

      // Exclude if availability is stopped or waitlist
      const isStopped =
        embedded?.availability === "stopped" ||
        embedded?.availability === "waitlist" ||
        standalone?.availability === "stopped" ||
        standalone?.availability === "waitlist";

      if (isStopped) {
        return [];
      }

      const activeMentees = (capacity?.activeMentees as number) ?? ((standalone?.totalMentees as number) ? Math.min(Number(standalone?.totalMentees), 2) : 0);
      const pendingReservations = (capacity?.pendingReservations as number) ?? 0;
      const maxMentees = (capacity?.maxMentees as number) ?? MAX_MENTEES_PER_MENTOR;
      const effectiveCap = Math.min(maxMentees, MAX_MENTEES_PER_MENTOR);
      if (effectiveCap <= 0 || activeMentees + pendingReservations >= effectiveCap) {
        return [];
      }

      return [{
        mentorId: userIdStr,
        name: u.name || "Alumni Mentor",
        institutionId: (u as { institutionId?: string }).institutionId || "INST-001",
        isVerified: true,
        verificationStatus: "verified",
        avatarUrl: (standalone?.avatarUrl as string) || (embedded.avatarUrl as string | undefined),
        headline: (standalone?.headline as string) || (embedded.headline as string) || "",
        bio: (standalone?.bio as string) || (embedded.bio as string) || "",
        company: (standalone?.company as string) || (embedded.company as string) || "",
        jobTitle: (standalone?.jobTitle as string) || (embedded.jobTitle as string) || "",
        industry: (standalone?.industry as string) || (embedded.industry as string) || "",
        department: (standalone?.department as string) || (embedded.department as string) || "",
        graduationYear: (standalone?.graduationYear as number) || (embedded.graduationYear as number),
        expertiseTags: ((standalone?.expertiseTags as string[])?.length ? (standalone?.expertiseTags as string[]) : (embedded.expertiseTags as string[])) || [],
        skills: ((standalone?.skills as RawMentorItem["skills"])?.length ? (standalone?.skills as RawMentorItem["skills"]) : (embedded.skills as RawMentorItem["skills"])) || [],
        activeMentees,
        maxMentees,
        pendingReservations,
        availability: "open" as const,
        yearsOfExperience: (standalone?.yearsOfExperience as number) || (embedded.yearsOfExperience as number) || 0,
        skillsCanTeach: (standalone?.skillsCanTeach as string[]) || (embedded.skillsCanTeach as string[]) || undefined,
        topicsCanMentor: (standalone?.topicsCanMentor as string[]) || (embedded.topicsCanMentor as string[]) || undefined,
        interests: (standalone?.topicsCanMentor as string[]) || (embedded.topicsCanMentor as string[]) || undefined,
        preferredMentoringStyle: (standalone?.preferredMentoringStyle as string) || (embedded.preferredMentoringStyle as string) || undefined,
        availabilitySchedule: (standalone?.availabilitySchedule as RawMentorItem["availabilitySchedule"]) || (embedded.availabilitySchedule as RawMentorItem["availabilitySchedule"]) || undefined,
        reliabilityStats: (standalone?.reliabilityStats as RawMentorItem["reliabilityStats"]) || (embedded.reliabilityStats as RawMentorItem["reliabilityStats"]) || undefined,
      }];
    });

    // Fallback seed mentors if database has none
    if (rawMentorList.length === 0) {
      rawMentorList.push(
        {
          mentorId: "seed-mentor-1",
          name: "Priya Nair",
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: undefined,
          headline: "Staff Distributed Systems Engineer @ Stripe | Ex-Google",
          company: "Stripe",
          jobTitle: "Staff Software Engineer",
          industry: "Financial Technology",
          expertiseTags: ["Distributed Systems", "Go", "Kafka", "PostgreSQL", "System Design"],
          skills: [{ name: "Distributed Systems", endorsements: 14 }, { name: "Go", endorsements: 11 }],
          activeMentees: 2,
          maxMentees: 5,
          availability: "open",
        },
        {
          mentorId: "seed-mentor-2",
          name: "Vikram Malhotra",
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: undefined,
          headline: "Senior Cloud Architect @ AWS | Kubernetes & Scalability",
          company: "Amazon Web Services",
          jobTitle: "Senior Cloud Architect",
          industry: "Cloud Infrastructure",
          expertiseTags: ["Cloud Infrastructure", "Kubernetes", "Docker", "DevOps", "AWS"],
          skills: [{ name: "Kubernetes", endorsements: 12 }, { name: "AWS", endorsements: 15 }],
          activeMentees: 3,
          maxMentees: 5,
          availability: "open",
        },
        {
          mentorId: "seed-mentor-3",
          name: "Ananya Roy",
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: undefined,
          headline: "Principal Engineer @ Uber | Microservices & Reliability",
          company: "Uber",
          jobTitle: "Principal Engineer",
          industry: "Technology",
          expertiseTags: ["Microservices", "Reliability", "TypeScript", "Next.js", "Go"],
          skills: [{ name: "TypeScript", endorsements: 18 }, { name: "System Design", endorsements: 16 }],
          activeMentees: 1,
          maxMentees: 4,
          availability: "open",
        },
        {
          mentorId: "seed-mentor-4",
          name: "Rohan Varma",
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: undefined,
          headline: "Engineering Lead @ Databricks | Large-Scale Analytics",
          company: "Databricks",
          jobTitle: "Engineering Lead",
          industry: "Technology",
          expertiseTags: ["Data Engineering", "Apache Spark", "Python", "Distributed Systems"],
          skills: [{ name: "Apache Spark", endorsements: 9 }, { name: "Python", endorsements: 14 }],
          activeMentees: 2,
          maxMentees: 5,
          availability: "open",
        },
        {
          mentorId: "seed-mentor-5",
          name: "Dr. Aris Thorne",
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: undefined,
          headline: "AI Research Scientist @ DeepMind | LLMs & PyTorch",
          company: "Google DeepMind",
          jobTitle: "Staff AI Scientist",
          industry: "Artificial Intelligence",
          expertiseTags: ["Artificial Intelligence", "Machine Learning", "PyTorch", "Generative AI", "NLP"],
          skills: [{ name: "Machine Learning", endorsements: 22 }, { name: "PyTorch", endorsements: 19 }],
          activeMentees: 1,
          maxMentees: 3,
          availability: "open",
          yearsOfExperience: 7,
        },
        {
          mentorId: "seed-mentor-6",
          name: "Sarah Chen",
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: undefined,
          headline: "Group Product Manager @ Figma | Product Strategy & Growth",
          company: "Figma",
          jobTitle: "Group Product Manager",
          industry: "Product Management",
          expertiseTags: ["Product Management", "Product Strategy", "User Research", "Agile Roadmap"],
          skills: [{ name: "Product Management", endorsements: 25 }, { name: "Product Strategy", endorsements: 20 }],
          activeMentees: 2,
          maxMentees: 4,
          availability: "open",
          yearsOfExperience: 8,
        },
        {
          mentorId: "seed-mentor-7",
          name: "Marcus Rivera",
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: undefined,
          headline: "Staff Product Designer @ Airbnb | Design Systems & UX",
          company: "Airbnb",
          jobTitle: "Staff Product Designer",
          industry: "Design",
          expertiseTags: ["UI/UX Design", "Design Systems", "Figma", "User Experience", "Interaction Design"],
          skills: [{ name: "UI/UX Design", endorsements: 21 }, { name: "Design Systems", endorsements: 17 }],
          activeMentees: 1,
          maxMentees: 4,
          availability: "open",
          yearsOfExperience: 6,
        },
        {
          mentorId: "seed-mentor-8",
          name: "Maya Patel",
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: undefined,
          headline: "Lead Security Architect @ CrowdStrike | Cloud & InfoSec",
          company: "CrowdStrike",
          jobTitle: "Lead Security Architect",
          industry: "Cybersecurity",
          expertiseTags: ["Cybersecurity", "Cloud Security", "Threat Modeling", "Zero Trust", "Penetration Testing"],
          skills: [{ name: "Cybersecurity", endorsements: 18 }, { name: "Cloud Security", endorsements: 15 }],
          activeMentees: 2,
          maxMentees: 5,
          availability: "open",
          yearsOfExperience: 9,
        },
        {
          mentorId: "seed-mentor-9",
          name: "Kabir Mehta",
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: undefined,
          headline: "Principal Data Scientist @ Netflix | Recommendation Systems",
          company: "Netflix",
          jobTitle: "Principal Data Scientist",
          industry: "Data Science",
          expertiseTags: ["Data Science", "Recommendation Systems", "Python", "SQL", "Big Data"],
          skills: [{ name: "Data Science", endorsements: 24 }, { name: "SQL", endorsements: 20 }],
          activeMentees: 2,
          maxMentees: 4,
          availability: "open",
          yearsOfExperience: 8,
        }
      );
    }

    // 4. Run Hybrid BGE Recommendation Utility
    const allScored = await matchMentors(studentProfileData, rawMentorList);

    // 5. Apply filters (Search & Industry)
    let filtered = allScored;

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          (m.company && m.company.toLowerCase().includes(q)) ||
          (m.jobTitle && m.jobTitle.toLowerCase().includes(q)) ||
          (m.headline && m.headline.toLowerCase().includes(q)) ||
          m.expertiseTags.some((t) => t.toLowerCase().includes(q))
      );
    }

    if (industry.trim() && industry !== "all") {
      const ind = industry.trim().toLowerCase();
      filtered = filtered.filter((m) => {
        if (!m.industry) return false;
        const mentorInd = m.industry.toLowerCase();
        if (mentorInd === ind || mentorInd.includes(ind) || ind.includes(mentorInd)) {
          return true;
        }
        const matchedCategory = STANDARD_INDUSTRIES.find(
          (c) => c.value.toLowerCase() === ind || c.label.toLowerCase() === ind
        );
        if (matchedCategory) {
          return (
            matchedCategory.aliases.some((a) => mentorInd.includes(a)) ||
            mentorInd.includes(matchedCategory.value.toLowerCase())
          );
        }
        return false;
      });
    }

    // 6. Pagination (Batch size e.g. 12 per page)
    const safeLimit = Math.max(1, Math.min(50, Number.isFinite(limit) ? limit : 12));
    const safePage = Math.max(1, Number.isFinite(page) ? page : 1);
    const total = filtered.length;
    const startIndex = (safePage - 1) * safeLimit;
    const paginatedSlice = filtered.slice(startIndex, startIndex + safeLimit);

    // 7. Map to client card items with pending/active status flags
    const cards: ScoredMentorCardItem[] = paginatedSlice.map((m) => ({
      id: m.mentorId,
      mentorId: m.mentorId,
      name: m.name,
      avatarUrl: m.avatarUrl,
      headline: m.headline,
      company: m.company || "Independent",
      jobTitle: m.jobTitle || "Mentor",
      industry: m.industry || "Technology",
      expertiseTags: m.expertiseTags,
      activeMentees: m.activeMentees,
      maxMentees: m.maxMentees,
      remainingSpots: m.remainingSpots,
      score: m.score,
      rationale: m.rationale,
      sharedSkills: m.sharedSkills,
      hasIndustryFit: m.hasIndustryFit,
      hasRoleFit: m.hasRoleFit,
      isAtCapacity: m.isAtCapacity,
      hasPendingRequest: pendingMentorIds.has(m.mentorId),
      hasActiveMentorship: activeMentorIds.has(m.mentorId),
      scoreBreakdown: m.scoreBreakdown,
      reasons: m.reasons,
      canTeachSkills: m.canTeachSkills,
      compatibleTimes: m.compatibleTimes,
      yearsOfExperience: m.yearsOfExperience,
    }));

    return {
      success: true,
      mentors: cards,
      total,
      page: safePage,
      hasMore: total > startIndex + safeLimit,
      pendingRequestsCount,
      maxPendingAllowed: MAX_PENDING_REQUESTS_PER_STUDENT,
      hasReachedPendingLimit,
    };
  } catch (error) {
    console.error("fetchScoredMentorsAction error:", error);
    return {
      success: false,
      mentors: [],
      total: 0,
      page: 1,
      hasMore: false,
      pendingRequestsCount: 0,
      maxPendingAllowed: MAX_PENDING_REQUESTS_PER_STUDENT,
      hasReachedPendingLimit: false,
      error: "Failed to load mentors.",
    };
  }
}

// ============================================================================
// STEP 3: MENTOR REQUESTS ACCEPT & DECLINE MUTATIONS (MONGOOSE TRANSACTION)
// ============================================================================

export async function acceptMentorshipRequest(requestId: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  let session: mongoose.ClientSession | null = null;

  try {
    await connectDB();
    const { MAX_MENTEES_PER_MENTOR } = await import("@/lib/config");

    // 1. Authenticate verified mentor
    const callerSession = await verifySessionUser();
    if (!callerSession) {
      return { success: false, error: "Authentication required to accept mentorship." };
    }
    if (!isMentorRole(callerSession.role)) {
      return { success: false, error: "Forbidden: Only mentors can accept mentorship requests." };
    }
    if (!callerSession.isVerified || callerSession.verificationStatus !== "verified") {
      return { success: false, error: "Forbidden: Mentor verification is required to accept requests." };
    }

    const mentorId = callerSession.userId;

    if (!requestId || !mongoose.Types.ObjectId.isValid(requestId)) {
      return { success: false, error: "Invalid request ID provided." };
    }

    const lockToken = await acquireMentorLock(mentorId, mentorId);
    if (!lockToken) {
      return {
        success: false,
        error: "Another operation is currently updating your capacity. Please try again shortly.",
      };
    }

    try {
      // 2. ATOMIC TRANSACTION: Invariant: Mentor capacity must NEVER be exceeded
      session = await startSafeTransaction();

      const requestDoc = session
        ? await MentorshipRequest.findById(requestId).session(session)
        : await MentorshipRequest.findById(requestId);
      if (!requestDoc) {
        if (session) { await session.abortTransaction(); session.endSession(); session = null; }
        return { success: false, error: "Mentorship request not found." };
      }

      if (String(requestDoc.mentorId) !== mentorId) {
        if (session) { await session.abortTransaction(); session.endSession(); session = null; }
        return { success: false, error: "Forbidden: You are not authorized to accept this request." };
      }

      if (requestDoc.status !== "pending") {
        if (session) { await session.abortTransaction(); session.endSession(); session = null; }
        return {
          success: false,
          error: `Request has already been ${requestDoc.status}.`,
        };
      }

      // 3. Verify mentor & student limits and check for duplicate active mentorship
      const [activeMentorshipsCount, studentActiveCount, existingActiveMentorship] = await Promise.all([
        session
          ? Mentorship.countDocuments({ mentorId, status: "active" }).session(session)
          : Mentorship.countDocuments({ mentorId, status: "active" }),
        session
          ? Mentorship.countDocuments({ studentId: requestDoc.studentId, status: "active" }).session(session)
          : Mentorship.countDocuments({ studentId: requestDoc.studentId, status: "active" }),
        session
          ? Mentorship.findOne({ studentId: requestDoc.studentId, mentorId: requestDoc.mentorId, status: "active" }).session(session)
          : Mentorship.findOne({ studentId: requestDoc.studentId, mentorId: requestDoc.mentorId, status: "active" }),
      ]);

      if (existingActiveMentorship) {
        if (session) { await session.abortTransaction(); session.endSession(); session = null; }
        return { success: false, error: "An active mentorship already exists with this student." };
      }

      if (studentActiveCount >= MAX_MENTORS_PER_STUDENT) {
        if (session) { await session.abortTransaction(); session.endSession(); session = null; }
        return {
          success: false,
          error: `This student has already reached the maximum of ${MAX_MENTORS_PER_STUDENT} active mentors.`,
        };
      }

      // 4. Find or initialize MentorCapacity and verify declared limit & intake state
      let capacity = session
        ? await MentorCapacity.findOne({ mentorId }).session(session)
        : await MentorCapacity.findOne({ mentorId });

      if (capacity && (capacity.acceptingRequests === false || capacity.status === "paused")) {
        if (session) { await session.abortTransaction(); session.endSession(); session = null; }
        return {
          success: false,
          error: "Mentorship intake is currently paused. Re-open intake in your profile first.",
        };
      }

      const declaredMax =
        capacity?.maxMentees !== undefined ? capacity.maxMentees : MAX_MENTEES_PER_MENTOR;
      const effectiveLimit = Math.min(declaredMax, MAX_MENTEES_PER_MENTOR);

      if (!capacity) {
        const [createdCap] = await MentorCapacity.create(
          [
            {
              mentorId,
              maxMentees: effectiveLimit,
              activeMentees: activeMentorshipsCount,
            },
          ],
          session ? { session } : {}
        );
        capacity = createdCap;
      }

      if (effectiveLimit <= 0 || activeMentorshipsCount >= effectiveLimit) {
        if (session) { await session.abortTransaction(); session.endSession(); session = null; }
        return {
          success: false,
          error: `Cannot accept: You have reached your active mentee capacity limit of ${effectiveLimit}.`,
        };
      }

      // 5. Atomic conditional capacity increment (prevents race over-allocation & honors global ceiling)
      const incrementedCapacity = await MentorCapacity.findOneAndUpdate(
        {
          mentorId,
          acceptingRequests: { $ne: false },
          status: { $ne: "paused" },
          $expr: {
            $and: [
              { $lt: ["$activeMentees", "$maxMentees"] },
              { $lt: ["$activeMentees", effectiveLimit] },
            ],
          },
        },
        { $inc: { activeMentees: 1 } },
        { new: true, ...(session ? { session } : {}) }
      );

      if (!incrementedCapacity) {
        if (session) { await session.abortTransaction(); session.endSession(); session = null; }
        return {
          success: false,
          error: `Cannot accept: You have reached your active mentee capacity limit of ${effectiveLimit}.`,
        };
      }

      const previousCapacityStatus = incrementedCapacity.status;
      if (
        incrementedCapacity.activeMentees >= incrementedCapacity.maxMentees &&
        incrementedCapacity.status !== "paused"
      ) {
        await MentorCapacity.updateOne(
          { _id: incrementedCapacity._id },
          { $set: { status: "at_capacity" } },
          session ? { session } : {}
        );
      }

      try {
        // 6. Atomically transition MentorshipRequest from 'pending' to 'accepted'
        const transitionedRequest = await MentorshipRequest.findOneAndUpdate(
          { _id: requestId, mentorId, status: "pending" },
          { $set: { status: "accepted" } },
          { new: true, ...(session ? { session } : {}) }
        );

        if (!transitionedRequest) {
          throw new Error("REQUEST_ALREADY_PROCESSED");
        }

        // 7. Create active Mentorship document
        await Mentorship.create(
          [
            {
              studentId: requestDoc.studentId,
              mentorId: requestDoc.mentorId,
              startDate: new Date(),
              status: "active",
            },
          ],
          session ? { session } : {}
        );
      } catch (downstreamErr) {
        // Complete compensation rollback when running on standalone MongoDB without replica transaction
        if (!session) {
          await MentorCapacity.updateOne(
            { mentorId, activeMentees: { $gt: 0 } },
            {
              $inc: { activeMentees: -1 },
              ...(previousCapacityStatus && previousCapacityStatus !== "at_capacity"
                ? { $set: { status: previousCapacityStatus } }
                : { $set: { status: "available" } }),
            }
          ).catch(() => {});
          await MentorshipRequest.updateOne(
            { _id: requestId, mentorId, status: "accepted" },
            { $set: { status: "pending" } }
          ).catch(() => {});
        }
        throw downstreamErr;
      }

      // 8. Commit atomic transaction
      if (session) {
        await session.commitTransaction();
        session.endSession();
        session = null;
      }

    // Invalidate distributed mentor directory cache & sync updated mentee slots (non-fatal post-commit)
    await invalidateMentorDirectoryCache().catch(() => {});
    void syncMentorProfileToMlService(mentorId).catch(() => {});

      // Trigger path revalidations
      revalidatePath("/mentor");
      revalidatePath("/mentor/dashboard");
      revalidatePath("/mentor/requests");
      revalidatePath("/mentor/mentees");
      revalidatePath("/mentor/profile");
      revalidatePath("/student/dashboard");
      revalidatePath("/student/mentorship");
      revalidatePath("/dashboard");

      return {
        success: true,
        message: "Mentorship request accepted! New active relationship created.",
      };
    } finally {
      await releaseMentorLock(mentorId, lockToken);
    }
  } catch (error) {
    if (session) {
      try {
        await session.abortTransaction();
        session.endSession();
      } catch {
        // Ignore abort cleanup
      }
    }
    console.error("acceptMentorshipRequest error:", error);
    return {
      success: false,
      error: "An unexpected error occurred while accepting the request.",
    };
  }
}

export async function declineMentorshipRequest(requestId: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    await connectDB();

    const callerSession = await verifySessionUser();
    if (!callerSession) {
      return { success: false, error: "Authentication required to decline request." };
    }
    if (!isMentorRole(callerSession.role)) {
      return { success: false, error: "Forbidden: Only mentors can decline mentorship requests." };
    }
    if (!callerSession.isVerified || callerSession.verificationStatus !== "verified") {
      return { success: false, error: "Forbidden: Mentor verification is required." };
    }

    const mentorId = callerSession.userId;

    if (!requestId || !mongoose.Types.ObjectId.isValid(requestId)) {
      return { success: false, error: "Invalid request ID." };
    }

    const requestDoc = await MentorshipRequest.findOneAndUpdate(
      { _id: requestId, mentorId, status: "pending" },
      { $set: { status: "declined" } },
      { new: true }
    );

    if (!requestDoc) {
      return { success: false, error: "Pending request not found or already decided." };
    }

    revalidatePath("/mentor");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/mentor/requests");
    revalidatePath("/student/dashboard");
    revalidatePath("/student/mentorship");

    return {
      success: true,
      message: "Mentorship request declined.",
    };
  } catch (error) {
    console.error("declineMentorshipRequest error:", error);
    return {
      success: false,
      error: "Failed to decline the mentorship request.",
    };
  }
}

export interface TerminateMentorshipResult {
  success: boolean;
  message?: string;
  error?: string;
}

/**
 * Bilateral Mentorship Termination & Disconnection Action.
 *
 * Allows either student or alumni mentor to terminate an active pairing.
 * 1. Authenticates caller & verifies participation in mentorship.
 * 2. Atomically sets Mentorship status to "terminated" and isDeleted = true.
 * 3. Archives previous requests so student can re-request freshly in the future.
 * 4. Safely decrements MentorCapacity activeMentees count (restores spot).
 * 5. Cancels future scheduled sessions in both Session and MentorSession.
 * 6. Archives incomplete Action sub-tasks for this mentorship.
 * 7. Broadcasts Pusher event to close/lock open chat windows.
 * 8. Records M10 compliance AuditLog entry.
 * 9. Invalidates mentor directory cache and revalidates relevant paths.
 */
export async function terminateMentorshipAction(
  mentorshipId: string,
  reason: string
): Promise<TerminateMentorshipResult> {
  try {
    await connectDB();

    // 0. Mandatory Reason Check
    const trimmedReason = typeof reason === "string" ? reason.trim() : "";
    if (!trimmedReason || trimmedReason.length < 5) {
      return {
        success: false,
        error: "A valid reason (minimum 5 characters) is required to end the mentorship.",
      };
    }

    // 1. Authenticate user from DB
    const callerSession = await verifySessionUser();
    if (!callerSession) {
      return { success: false, error: "Authentication required to end mentorship." };
    }

    const userId = callerSession.userId;

    if (!mentorshipId || !mongoose.Types.ObjectId.isValid(mentorshipId)) {
      return { success: false, error: "Invalid mentorship ID." };
    }

    // 2. Fetch mentorship & verify caller is an authorized participant with matching role
    const existingMentorship = await Mentorship.findById(mentorshipId);
    if (!existingMentorship) {
      return { success: false, error: "Mentorship record not found." };
    }

    const isStudent =
      String(existingMentorship.studentId) === userId && isStudentRole(callerSession.role);
    const isMentor =
      String(existingMentorship.mentorId) === userId &&
      isMentorRole(callerSession.role) &&
      callerSession.isVerified &&
      callerSession.verificationStatus === "verified";

    if (!isStudent && !isMentor) {
      return { success: false, error: "Forbidden: You are not a participant in this mentorship." };
    }

    if (existingMentorship.status !== "active") {
      return { success: false, error: "Mentorship is already inactive or ended." };
    }

    // 3. Atomic termination of Mentorship record (Guarantees Idempotency)
    const updatedMentorship = await Mentorship.findOneAndUpdate(
      { _id: mentorshipId, status: "active" },
      {
        $set: {
          status: "terminated",
          isDeleted: true,
          terminatedAt: new Date(),
          terminatedBy: userId,
          terminationReason: trimmedReason,
        },
      },
      { new: true }
    );

    if (!updatedMentorship) {
      return { success: false, error: "Mentorship was already ended." };
    }

    const studentId = updatedMentorship.studentId;
    const mentorId = updatedMentorship.mentorId;

    // 4. Archive previous requests so student can re-request freshly
    await MentorshipRequest.updateMany(
      { studentId, mentorId },
      { $set: { status: "declined" } }
    );

    // 5. Decrement MentorCapacity atomically
    const decrementedCapacity = await MentorCapacity.findOneAndUpdate(
      { mentorId, activeMentees: { $gt: 0 } },
      { $inc: { activeMentees: -1 } },
      { new: true }
    );
    if (
      decrementedCapacity &&
      decrementedCapacity.status === "at_capacity" &&
      decrementedCapacity.activeMentees < decrementedCapacity.maxMentees
    ) {
      await MentorCapacity.updateOne(
        { _id: decrementedCapacity._id, status: "at_capacity" },
        { $set: { status: "available" } }
      );
    }

    // 6. Cancel upcoming sessions in both Session and MentorSession collections
    const now = new Date();
    await Promise.all([
      Session.updateMany(
        {
          mentorId,
          menteeId: studentId,
          date: { $gte: now },
          status: "scheduled",
        },
        {
          $set: { status: "cancelled" },
        }
      ),
      MentorSession.updateMany(
        {
          mentorId,
          menteeIds: studentId,
          startTime: { $gte: now },
          status: "scheduled",
        },
        {
          $set: { status: "cancelled" },
        }
      ),
    ]);

    // 7. Archive incomplete sub-tasks for this mentorship
    await Action.updateMany(
      {
        mentorshipId,
        completed: false,
      },
      {
        $set: {
          status: "archived",
          isDeleted: true,
        },
      }
    );

    // 8. Broadcast Pusher event to close/lock open chat windows
    try {
      await broadcastMessage(mentorshipId, "mentorship-terminated", {
        terminatedBy: isStudent ? "student" : "mentor",
        reason: trimmedReason,
        timestamp: new Date().toISOString(),
      });
    } catch (pErr) {
      console.warn("Pusher broadcast error (non-fatal):", pErr);
    }

    // 9. Institutional Audit Log for Placement & Alumni Relations Officer (M10 Compliance)
    try {
      const [studentUser, mentorUser] = await Promise.all([
        User.findById(studentId).select("name email").lean(),
        User.findById(mentorId).select("name mentorProfile.company").lean(),
      ]);

      const studentName = studentUser?.name || "Student";
      const mentorName = mentorUser?.name || "Alumni Mentor";
      const mentorCompany =
        (mentorUser?.mentorProfile as { company?: string } | undefined)?.company || "Independent";

      const auditAction = isStudent
        ? "MENTORSHIP_TERMINATED_BY_STUDENT"
        : "MENTORSHIP_TERMINATED_BY_MENTOR";

      const institutionId = callerSession.institutionId || "INST-001";

      await AuditLog.create({
        institutionId,
        action: auditAction,
        actorId: new mongoose.Types.ObjectId(userId),
        actorRole: isStudent ? "student" : "alumni",
        resource: "Mentorship",
        resourceId: String(mentorshipId),
        details: {
          actionType: auditAction,
          terminatedBy: isStudent ? "student" : "mentor",
          studentName,
          studentId: String(studentId),
          mentorName,
          mentorCompany,
          mentorId: String(mentorId),
          reason: trimmedReason,
          timestamp: new Date().toISOString(),
        },
        timestamp: new Date(),
      });
    } catch (auditErr) {
      console.warn("AuditLog creation error (non-fatal):", auditErr);
    }

    // 10. Invalidate distributed mentor directory & officer dashboard caches (non-fatal post-commit)
    const instId = callerSession.institutionId || "INST-001";
    await Promise.all([
      invalidateMentorDirectoryCache(instId),
      invalidateCache(`officer:dashboard:${instId}`, "officer:dashboard:INST-001"),
    ]).catch(() => {});

    // 11. Revalidate Next.js paths for participants and officers
    revalidatePath("/student/mentorship");
    revalidatePath("/student/mentors");
    revalidatePath("/student/dashboard");
    revalidatePath("/mentor/mentees");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/mentor/requests");
    revalidatePath("/mentor/sessions");
    revalidatePath("/officer");
    revalidatePath("/officer/reports");
    revalidatePath("/officer/momentum");

    return {
      success: true,
      message: isStudent
        ? "You have left the mentorship. You can request mentorship again anytime."
        : "Mentee successfully removed. Your capacity spot has been restored.",
    };
  } catch (error) {
    console.error("terminateMentorshipAction error:", error);
    return {
      success: false,
      error: "An unexpected error occurred while ending the mentorship.",
    };
  }
}

/**
 * Step 1: Session Mechanics & Overlap Validation Action
 *
 * Schedules a new mentorship session, verifying that the calculated
 * time block does not overlap with any existing scheduled session.
 */
export async function scheduleMentorshipSession(data: {
  mentorId: string;
  menteeId?: string | null;
  title: string;
  date: string;
  time: string;
  durationMinutes?: number;
  location?: string;
  prerequisites?: string[];
  sharedNote?: {
    title?: string;
    content?: string;
    fileUrl?: string;
    fileName?: string;
    fileType?: string;
    fileSize?: number;
  };
}): Promise<{
  success: boolean;
  session?: {
    id: string;
    title: string;
    date: string;
    time: string;
    durationMinutes: number;
    location: string;
  };
  error?: string;
}> {
  try {
    await connectDB();

    const callerSession = await verifySessionUser();
    if (!callerSession) {
      return { success: false, error: "Please sign in to schedule a session." };
    }

    const userId = callerSession.userId;

    if (!data.mentorId || !mongoose.Types.ObjectId.isValid(data.mentorId)) {
      return { success: false, error: "Invalid mentor ID." };
    }

    if (!data.title?.trim()) {
      return { success: false, error: "Session title is required." };
    }

    if (!data.date) {
      return { success: false, error: "Session date is required." };
    }

    if (!data.time?.trim()) {
      return { success: false, error: "Session time is required." };
    }

    const durationMinutes = data.durationMinutes || 45;

    // Verify authorized participant with strict DB role
    const isAllMentees = data.menteeId === "all";
    const isMentor =
      userId === data.mentorId &&
      isMentorRole(callerSession.role) &&
      callerSession.isVerified &&
      callerSession.verificationStatus === "verified";
    const isMentee = Boolean(
      data.menteeId &&
        data.menteeId !== "all" &&
        userId === data.menteeId &&
        isStudentRole(callerSession.role)
    );

    if (isAllMentees && !isMentor) {
      return { success: false, error: "Only mentors can schedule a session for all mentees." };
    }

    if (!isMentor && !isMentee) {
      return { success: false, error: "Forbidden: You are not a participant in this mentorship." };
    }

    if (!mongoose.Types.ObjectId.isValid(data.mentorId)) {
      return { success: false, error: "Invalid mentor identifier." };
    }

    let targetMenteeId: mongoose.Types.ObjectId | null = null;
    let menteeIdsForMentorSession: mongoose.Types.ObjectId[] = [];

    if (isAllMentees) {
      const activeMentorships = await Mentorship.find({
        mentorId: new mongoose.Types.ObjectId(data.mentorId),
        status: "active",
        isDeleted: { $ne: true },
      }).lean();

      if (activeMentorships.length === 0) {
        return { success: false, error: "No active mentees found for group session." };
      }

      menteeIdsForMentorSession = activeMentorships
        .map((m) => m.studentId)
        .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
        .map((id) => new mongoose.Types.ObjectId(String(id)));
    } else if (data.menteeId && mongoose.Types.ObjectId.isValid(data.menteeId)) {
      targetMenteeId = new mongoose.Types.ObjectId(data.menteeId);
      const activeMentorship = await Mentorship.findOne({
        mentorId: new mongoose.Types.ObjectId(data.mentorId),
        studentId: targetMenteeId,
        status: "active",
        isDeleted: { $ne: true },
      }).lean();
      if (!activeMentorship) {
        return {
          success: false,
          error: "Forbidden: An active mentorship relationship is required to schedule a session.",
        };
      }
      menteeIdsForMentorSession = [targetMenteeId];
    } else {
      return { success: false, error: "Invalid mentee identifier." };
    }

    // Step 1: Overlap validation check (always check mentor's calendar; check mentee if 1-on-1)
    const overlapCheck = await checkSessionOverlap({
      mentorId: data.mentorId,
      menteeId: isAllMentees ? null : data.menteeId,
      date: data.date,
      time: data.time,
      durationMinutes,
    });

    if (overlapCheck.hasOverlap) {
      return {
        success: false,
        error: overlapCheck.reason || "The selected time block overlaps with an existing session.",
      };
    }

    const { start: slotStart, end: slotEnd } = calculateSessionInterval(
      data.date,
      data.time,
      durationMinutes
    );

    // Reserve discrete 5-minute MentorSessionSlot buckets to prevent race double-booking across all schedulers
    const roundedSlotStart = roundToFiveMinutes(slotStart);
    const mentorSessionId = new mongoose.Types.ObjectId();
    const slotDates = generate5MinSlots(roundedSlotStart, durationMinutes);
    const slotDocs = slotDates.map((slot) => ({
      mentorId: new mongoose.Types.ObjectId(data.mentorId),
      slot,
      sessionId: mentorSessionId,
    }));

    try {
      await MentorSessionSlot.insertMany(slotDocs, { ordered: true });
    } catch (slotErr: unknown) {
      await MentorSessionSlot.deleteMany({ sessionId: mentorSessionId });
      const isDuplicateKey =
        typeof slotErr === "object" &&
        slotErr !== null &&
        "code" in slotErr &&
        (slotErr as { code?: number }).code === 11000;
      if (isDuplicateKey) {
        return {
          success: false,
          error: "Another session was just booked during this time slot. Please pick a different time.",
        };
      }
      throw slotErr;
    }

    let newSession;
    try {
      newSession = await Session.create({
        mentorId: new mongoose.Types.ObjectId(data.mentorId),
        menteeId: targetMenteeId,
        isAllMentees,
        title: data.title.trim(),
        date: new Date(data.date),
        time: data.time.trim(),
        durationMinutes,
        location:
          data.location?.trim() ||
          `https://meet.alma.edu/session/${Math.random().toString(36).substring(2, 9)}`,
        status: "scheduled",
        isDeleted: false,
        prerequisites: data.prerequisites || [],
      });

      await MentorSession.create({
        _id: mentorSessionId,
        mentorId: new mongoose.Types.ObjectId(data.mentorId),
        menteeIds: menteeIdsForMentorSession,
        topic: data.title.trim(),
        startTime: slotStart,
        endTime: slotEnd,
        durationMinutes,
        meetingLink: newSession.location,
        status: "scheduled",
      });
    } catch (createErr) {
      await MentorSessionSlot.deleteMany({ sessionId: mentorSessionId }).catch(() => {});
      if (newSession?._id) {
        await Session.findByIdAndDelete(newSession._id).catch(() => {});
      }
      throw createErr;
    }

    // Step 2: If shared notes or file attachments were provided, create a scoped SharedNote
    if (
      data.sharedNote &&
      (data.sharedNote.title || data.sharedNote.content || data.sharedNote.fileUrl)
    ) {
      try {
        const noteTitle =
          data.sharedNote.title?.trim() || `${data.title.trim()} — Session Notes`;
        const noteContent =
          data.sharedNote.content?.trim() ||
          (data.sharedNote.fileName
            ? `Materials and notes for session: ${data.title.trim()}`
            : "");

        const newNote = await SharedNote.create({
          mentorId: new mongoose.Types.ObjectId(data.mentorId),
          menteeId: targetMenteeId,
          isAllMentees,
          sessionId: newSession._id,
          title: noteTitle,
          content: noteContent,
          fileUrl: data.sharedNote.fileUrl || null,
          fileName: data.sharedNote.fileName || null,
          fileType: data.sharedNote.fileType || null,
          fileSize: data.sharedNote.fileSize || null,
        });

        newSession.noteId = newNote._id;
        await newSession.save();
      } catch (noteErr) {
        console.warn("Could not create associated SharedNote for session:", noteErr);
      }
    }

    revalidatePath("/student/dashboard");
    revalidatePath("/student/mentorship");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/mentor/sessions");

    return {
      success: true,
      session: {
        id: String(newSession._id),
        title: newSession.title,
        date: newSession.date.toISOString(),
        time: newSession.time,
        durationMinutes: newSession.durationMinutes,
        location: newSession.location,
      },
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Failed to schedule session.";
    return { success: false, error: errMsg };
  }
}


/**
 * Updates status of a mentorship session (e.g. mark as completed or cancelled).
 */
export async function updateSessionStatusAction(
  sessionId: string,
  status: "scheduled" | "completed" | "cancelled"
): Promise<{ success: boolean; error?: string }> {
  try {
    await connectDB();
    const callerSession = await verifySessionUser();
    if (!callerSession) return { success: false, error: "Unauthorized" };

    if (!mongoose.Types.ObjectId.isValid(sessionId)) {
      return { success: false, error: "Invalid session ID." };
    }

    if (!["scheduled", "completed", "cancelled"].includes(status)) {
      return { success: false, error: "Invalid session status." };
    }

    const sessionDoc = await Session.findById(sessionId);
    if (!sessionDoc) return { success: false, error: "Session not found." };

    const isMentor =
      String(sessionDoc.mentorId) === callerSession.userId &&
      isMentorRole(callerSession.role) &&
      callerSession.isVerified &&
      callerSession.verificationStatus === "verified";
    const isMentee =
      String(sessionDoc.menteeId) === callerSession.userId &&
      isStudentRole(callerSession.role);
    if (!isMentor && !isMentee) {
      return { success: false, error: "Forbidden: Not a participant in this session." };
    }

    sessionDoc.status = status;
    await sessionDoc.save();

    // Keep mirrored MentorSession and 5-minute slot reservations synchronized
    if (status === "cancelled" || status === "completed") {
      const { start: docStart } = calculateSessionInterval(
        sessionDoc.date,
        sessionDoc.time,
        sessionDoc.durationMinutes || 45
      );
      const timeValid = !Number.isNaN(docStart.getTime());
      const mirroredSessions = await MentorSession.find({
        mentorId: sessionDoc.mentorId,
        meetingLink: sessionDoc.location,
        status: "scheduled",
        ...(timeValid
          ? {
              startTime: {
                $gte: new Date(docStart.getTime() - 60_000),
                $lte: new Date(docStart.getTime() + 60_000),
              },
            }
          : {}),
      });
      if (mirroredSessions.length > 0) {
        const mirroredIds = mirroredSessions.map((ms) => ms._id);
        await MentorSession.updateMany(
          { _id: { $in: mirroredIds } },
          { $set: { status } }
        );
        if (status === "cancelled") {
          await MentorSessionSlot.deleteMany({ sessionId: { $in: mirroredIds } });
        }
      }
    }

    revalidatePath("/mentor/sessions");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/student/dashboard");
    revalidatePath("/student/mentorship");

    return { success: true };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Failed to update session.";
    return { success: false, error: errMsg };
  }
}

export interface UpdateSessionMaterialsParams {
  sessionId: string;
  title?: string;
  content?: string;
  fileUrl?: string | null;
  fileName?: string | null;
  fileType?: string | null;
  fileSize?: number | null;
  removeFile?: boolean;
}

export interface UpdateSessionMaterialsResult {
  success: boolean;
  error?: string;
  note?: {
    id: string;
    title: string;
    content: string;
    fileUrl?: string | null;
    fileName?: string | null;
    fileType?: string | null;
    fileSize?: number | null;
    updatedAt: string;
  };
}

/**
 * Updates or attaches preparation materials / notes for an active session.
 * Business Rule: A mentor can edit / upload materials at any time before,
 * during, and up to exactly 1 hour after the session ends.
 */
export async function updateSessionMaterialsAction(
  params: UpdateSessionMaterialsParams
): Promise<UpdateSessionMaterialsResult> {
  try {
    await connectDB();
    const callerSession = await verifySessionUser();
    if (!callerSession) return { success: false, error: "Authentication required." };
    if (
      !isMentorRole(callerSession.role) ||
      !callerSession.isVerified ||
      callerSession.verificationStatus !== "verified"
    ) {
      return { success: false, error: "Forbidden: Only verified mentors can edit session materials." };
    }

    const mentorId = callerSession.userId;

    if (!params.sessionId || !mongoose.Types.ObjectId.isValid(params.sessionId)) {
      return { success: false, error: "Invalid session ID." };
    }

    const sessionDoc = await Session.findById(params.sessionId);
    if (!sessionDoc || sessionDoc.isDeleted) {
      return { success: false, error: "Session not found." };
    }

    // Only the mentor of this session is authorized to modify preparation materials
    if (String(sessionDoc.mentorId) !== mentorId) {
      return {
        success: false,
        error: "Forbidden: You are not authorized to edit materials for this session.",
      };
    }

    if (sessionDoc.status === "cancelled") {
      return {
        success: false,
        error: "Cannot update materials for a cancelled session.",
      };
    }

    // Strict 1-Hour Post-Session Window Enforcement
    const { end: sessionEnd } = calculateSessionInterval(
      sessionDoc.date,
      sessionDoc.time,
      sessionDoc.durationMinutes || 45
    );

    const ONE_HOUR_MS = 60 * 60 * 1000;
    const cutoffTime = sessionEnd.getTime() + ONE_HOUR_MS;
    const now = Date.now();

    if (Number.isNaN(cutoffTime) || now > cutoffTime) {
      return {
        success: false,
        error:
          "The editing window has closed. Session materials can only be updated up to 1 hour after the session ends.",
      };
    }

    // Locate existing note (either via noteId or direct sessionId lookup)
    let noteDoc = null;
    if (sessionDoc.noteId && mongoose.Types.ObjectId.isValid(String(sessionDoc.noteId))) {
      noteDoc = await SharedNote.findById(sessionDoc.noteId);
    }
    if (!noteDoc) {
      noteDoc = await SharedNote.findOne({
        sessionId: sessionDoc._id,
        mentorId: sessionDoc.mentorId,
      });
    }

    const noteTitle =
      params.title?.trim() ||
      noteDoc?.title ||
      `${sessionDoc.title.trim()} — Session Notes`;
    const noteContent =
      params.content !== undefined ? params.content.trim() : (noteDoc?.content || "");

    if (noteDoc) {
      noteDoc.title = noteTitle;
      noteDoc.content = noteContent;
      if (params.removeFile) {
        noteDoc.fileUrl = null;
        noteDoc.fileName = null;
        noteDoc.fileType = null;
        noteDoc.fileSize = null;
      } else if (params.fileUrl) {
        noteDoc.fileUrl = params.fileUrl;
        noteDoc.fileName = params.fileName || noteDoc.fileName || "Session_Materials";
        noteDoc.fileType = params.fileType || noteDoc.fileType || null;
        noteDoc.fileSize = params.fileSize !== undefined ? params.fileSize : noteDoc.fileSize;
      }
      await noteDoc.save();
    } else {
      // Determine mentee recipient
      const isAllMentees = Boolean(sessionDoc.isAllMentees || !sessionDoc.menteeId);
      const targetMenteeId = isAllMentees ? null : sessionDoc.menteeId;

      noteDoc = await SharedNote.create({
        mentorId: sessionDoc.mentorId,
        menteeId: targetMenteeId,
        isAllMentees,
        sessionId: sessionDoc._id,
        title: noteTitle,
        content: noteContent,
        fileUrl: params.removeFile ? null : (params.fileUrl || null),
        fileName: params.removeFile ? null : (params.fileName || null),
        fileType: params.removeFile ? null : (params.fileType || null),
        fileSize: params.removeFile ? null : (params.fileSize || null),
      });

      sessionDoc.noteId = noteDoc._id;
      await sessionDoc.save();
    }

    revalidatePath("/mentor/sessions");
    revalidatePath("/student/mentorship");
    revalidatePath("/student/dashboard");

    return {
      success: true,
      note: {
        id: String(noteDoc._id),
        title: noteDoc.title,
        content: noteDoc.content,
        fileUrl: noteDoc.fileUrl || null,
        fileName: noteDoc.fileName || null,
        fileType: noteDoc.fileType || null,
        fileSize: noteDoc.fileSize || null,
        updatedAt: noteDoc.updatedAt.toISOString(),
      },
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Failed to update session materials.";
    return { success: false, error: errMsg };
  }
}
