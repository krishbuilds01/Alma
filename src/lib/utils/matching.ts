import { MAX_MENTEES_PER_MENTOR } from "@/lib/config";
import {
  recommendMentors,
  MenteeGoalInput,
  MentorCandidate,
  ScoreBreakdown,
  canonicalSkillOverlap,
} from "@/lib/recommendation";

export interface StudentProfileMatchInput {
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
  interests?: string[];
  rawQuery?: string;
  preferredLanguage?: string;
  meetingPreference?: "remote" | "in_person" | "hybrid";
}

export interface MentorProfileMatchInput {
  mentorId: string;
  name: string;
  institutionId?: string;
  isVerified?: boolean;
  verificationStatus?: string;
  avatarUrl?: string;
  headline?: string;
  bio?: string;
  company?: string;
  jobTitle?: string;
  industry?: string;
  department?: string;
  graduationYear?: number;
  expertiseTags?: string[];
  skills?: Array<{ name: string; endorsements?: number } | string>;
  activeMentees: number;
  maxMentees?: number;
  pendingReservations?: number;
  availability?: "open" | "waitlist" | "stopped";
  yearsOfExperience?: number;
  skillsCanTeach?: string[];
  topicsCanMentor?: string[];
  interests?: string[];
  careerGoals?: string;
  preferredMentoringStyle?: string;
  languages?: string[];
  meetingPreference?: "remote" | "in_person" | "hybrid";
  availabilitySchedule?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
  reliabilityStats?: {
    requestsReceived?: number;
    requestsAnswered?: number;
    requestsAccepted?: number;
    avgResponseTimeHours?: number;
    sessionsScheduled?: number;
    sessionsCompleted?: number;
    sessionsCancelled?: number;
  };
  averageRating?: number;
  reviewCount?: number;
}

export interface ScoredMentorMatch {
  mentorId: string;
  name: string;
  avatarUrl?: string;
  headline?: string;
  company?: string;
  jobTitle?: string;
  industry?: string;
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
  scoreBreakdown?: ScoreBreakdown;
  reasons?: string[];
  canTeachSkills?: string[];
  compatibleTimes?: string[];
  yearsOfExperience?: number;
}

function normalizeList(items?: string[]): string[] {
  if (!items || !Array.isArray(items)) return [];
  return items
    .filter((i): i is string => typeof i === "string")
    .map((i) => i.trim().toLowerCase())
    .filter(Boolean);
}

function extractMentorSkills(
  skills?: Array<{ name: string; endorsements?: number } | string>
): string[] {
  if (!skills || !Array.isArray(skills)) return [];
  return skills
    .map((s) => (typeof s === "string" ? s : s?.name))
    .filter(Boolean) as string[];
}

/**
 * Deterministic single-pair metadata match evaluator normalized to [0.0, 1.0].
 * Does not claim accuracy or percentage probabilities.
 */
export function calculateMatchScore(
  student: StudentProfileMatchInput,
  mentor: MentorProfileMatchInput
): {
  score: number;
  rationale: string;
  sharedSkills: string[];
  hasIndustryFit: boolean;
  hasRoleFit: boolean;
  reasons?: string[];
} {
  let score = 0;

  const studentIndustries = normalizeList(student.targetIndustries);
  const studentMajor = (student.major || student.department || "").trim().toLowerCase();
  const mentorIndustry = (mentor.industry || "").trim().toLowerCase();
  const mentorJob = (mentor.jobTitle || "").trim().toLowerCase();

  const hasIndustryFit = Boolean(
    mentorIndustry &&
      (studentIndustries.includes(mentorIndustry) ||
        studentIndustries.some((ind) => mentorIndustry.includes(ind) || ind.includes(mentorIndustry)))
  );

  const hasRoleFit = Boolean(
    mentorJob &&
      (studentIndustries.some((ind) => mentorJob.includes(ind)) ||
        (studentMajor && (mentorJob.includes("software") || mentorJob.includes("engineer"))))
  );

  if (hasIndustryFit || hasRoleFit) {
    score += 0.55;
  }

  const studentSkills = [
    ...(student.skills || []),
    ...(student.skillsToDevelop || []),
    ...(student.knowledgeGaps || []),
  ];

  const mentorSkillList = [
    ...extractMentorSkills(mentor.skills),
    ...(mentor.expertiseTags || []),
    ...(mentor.skillsCanTeach || []),
  ];

  const matchedSkills = canonicalSkillOverlap(studentSkills, mentorSkillList);
  const skillScore = Math.min(0.45, matchedSkills.length * 0.12);
  score += skillScore;

  const finalScore = Number(Math.min(1.0, Math.max(0.0, score)).toFixed(4));

  const reasons: string[] = [];
  let rationale = "";
  const sharedCount = matchedSkills.length;

  if (hasIndustryFit && sharedCount > 0) {
    rationale = `Industry alignment in ${mentor.industry} and ${sharedCount} matching skill${sharedCount > 1 ? "s" : ""}`;
    reasons.push(`Industry experience in ${mentor.industry}`);
    reasons.push(`Offers skills matching your goals: ${matchedSkills.slice(0, 3).join(", ")}`);
  } else if (hasRoleFit && sharedCount > 0) {
    rationale = `Role alignment as ${mentor.jobTitle} and ${sharedCount} matching skill${sharedCount > 1 ? "s" : ""}`;
    reasons.push(`Career pathway alignment as ${mentor.jobTitle}`);
    reasons.push(`Overlapping technical skills: ${matchedSkills.slice(0, 3).join(", ")}`);
  } else if (hasIndustryFit) {
    rationale = `Industry experience in ${mentor.industry || "Technology"}`;
    reasons.push(`Industry experience in ${mentor.industry}`);
  } else if (hasRoleFit) {
    rationale = `Career pathway experience as ${mentor.jobTitle || "Mentor"}`;
    reasons.push(`Practical experience as ${mentor.jobTitle}`);
  } else if (sharedCount > 0) {
    rationale = `${sharedCount} shared technical skill${sharedCount > 1 ? "s" : ""}`;
    reasons.push(`Shared tech stack in ${matchedSkills.slice(0, 3).join(", ")}`);
  } else {
    rationale = "Verified alumni mentor with open availability";
    reasons.push("Verified alumni mentor with open mentorship capacity");
  }

  return {
    score: finalScore,
    rationale,
    sharedSkills: matchedSkills,
    hasIndustryFit,
    hasRoleFit,
    reasons,
  };
}

/**
 * Unified async Mentor Matching Utility powered by the 4-Stage BGE Recommendation Engine.
 */
export async function matchMentors(
  studentProfile: StudentProfileMatchInput,
  mentors: MentorProfileMatchInput[]
): Promise<ScoredMentorMatch[]> {
  if (!Array.isArray(mentors) || mentors.length === 0) return [];
  const effectiveMaxThreshold = MAX_MENTEES_PER_MENTOR;

  const availableMentors = mentors.filter((m) => {
    const declaredMax = m.maxMentees !== undefined ? m.maxMentees : effectiveMaxThreshold;
    const capacityLimit = Math.min(declaredMax, effectiveMaxThreshold);
    const pendingRes = Math.max(0, m.pendingReservations ?? 0);
    return (
      capacityLimit > 0 &&
      m.activeMentees + pendingRes < capacityLimit &&
      m.availability !== "waitlist" &&
      m.availability !== "stopped"
    );
  });

  if (availableMentors.length === 0) return [];

  const menteeGoal: MenteeGoalInput = {
    studentId: studentProfile.studentId || "student-current",
    institutionId: studentProfile.institutionId,
    department: studentProfile.department || studentProfile.major,
    graduationYear: studentProfile.graduationYear,
    targetRole: studentProfile.targetRole,
    targetIndustry: studentProfile.targetIndustries?.[0],
    careerGoal: studentProfile.careerGoals || studentProfile.bio,
    rawQuery: studentProfile.rawQuery,
    interests: studentProfile.interests,
    currentSkills: studentProfile.skills,
    skillsToLearn: studentProfile.skillsToDevelop,
    knowledgeGaps: studentProfile.knowledgeGaps,
    preferredLanguage: studentProfile.preferredLanguage,
    meetingPreference: studentProfile.meetingPreference,
  };

  const candidates: MentorCandidate[] = availableMentors.map((m) => {
    const declaredMax = m.maxMentees !== undefined ? m.maxMentees : effectiveMaxThreshold;
    const capacityLimit = Math.min(declaredMax, effectiveMaxThreshold);
    const extractedSkills = extractMentorSkills(m.skills);
    const rawSkills = Array.from(new Set([...extractedSkills, ...(m.expertiseTags || [])]));

    return {
      mentorId: m.mentorId,
      name: m.name,
      institutionId: m.institutionId,
      isVerified: m.isVerified ?? false,
      verificationStatus: m.verificationStatus || "verified",
      avatarUrl: m.avatarUrl,
      headline: m.headline,
      bio: m.bio,
      company: m.company || "",
      jobTitle: m.jobTitle || "",
      industry: m.industry || "",
      department: m.department,
      graduationYear: m.graduationYear,
      yearsOfExperience: m.yearsOfExperience || 0,
      skills: rawSkills,
      skillsCanTeach: m.skillsCanTeach || rawSkills,
      topicsCanMentor: m.topicsCanMentor || m.expertiseTags || [],
      interests: m.interests || m.topicsCanMentor || m.expertiseTags || [],
      careerGoals: m.careerGoals,
      preferredMentoringStyle: m.preferredMentoringStyle,
      languages: m.languages,
      meetingPreference: m.meetingPreference,
      maxMentees: capacityLimit,
      activeMentees: m.activeMentees,
      pendingReservations: Math.max(0, m.pendingReservations ?? 0),
      acceptingRequests: true,
      availability: m.availability || "open",
      availabilitySchedule: m.availabilitySchedule,
      reliabilityStats: m.reliabilityStats,
      averageRating: m.averageRating,
      reviewCount: m.reviewCount,
      expertiseTags: m.expertiseTags,
    };
  });

  const { recommendations } = await recommendMentors(menteeGoal, candidates, {
    limit: candidates.length,
    applyDiversity: true,
  });

  const recommendationMap = new Map(recommendations.map((r) => [r.mentorId, r]));

  const scoredMatches: ScoredMentorMatch[] = availableMentors.map((m) => {
    const declaredMax = m.maxMentees !== undefined ? m.maxMentees : effectiveMaxThreshold;
    const capacityLimit = Math.min(declaredMax, effectiveMaxThreshold);
    const pendingRes = Math.max(0, m.pendingReservations ?? 0);
    const remainingSpots = Math.max(0, capacityLimit - m.activeMentees - pendingRes);

    const rec = recommendationMap.get(m.mentorId);
    if (rec) {
      const studentIndustries = normalizeList(studentProfile.targetIndustries);
      const mentorInd = (m.industry || "").toLowerCase();
      const mentorRole = (m.jobTitle || "").toLowerCase();
      const hasIndustryFit = Boolean(
        mentorInd && studentIndustries.some((ind) => mentorInd.includes(ind) || ind.includes(mentorInd))
      );
      const hasRoleFit = Boolean(
        mentorRole && (mentorRole.includes("engineer") || mentorRole.includes("developer"))
      );

      return {
        mentorId: m.mentorId,
        name: m.name,
        avatarUrl: m.avatarUrl,
        headline: m.headline,
        company: m.company || "Independent",
        jobTitle: m.jobTitle || "Mentor",
        industry: m.industry || "Technology",
        expertiseTags: m.expertiseTags || [],
        activeMentees: m.activeMentees,
        maxMentees: capacityLimit,
        remainingSpots,
        score: rec.finalScore,
        rationale: rec.reasons[0] || "Aligned with your career goals and skills",
        sharedSkills: rec.sharedSkills,
        hasIndustryFit,
        hasRoleFit,
        isAtCapacity: remainingSpots <= 0,
        scoreBreakdown: rec.scoreBreakdown,
        reasons: rec.reasons,
        canTeachSkills: rec.canTeachSkills,
        compatibleTimes: rec.compatibleTimes,
        yearsOfExperience: rec.yearsOfExperience,
      };
    }

    const { score, rationale, sharedSkills, hasIndustryFit, hasRoleFit, reasons } =
      calculateMatchScore(studentProfile, m);

    return {
      mentorId: m.mentorId,
      name: m.name,
      avatarUrl: m.avatarUrl,
      headline: m.headline,
      company: m.company || "Independent",
      jobTitle: m.jobTitle || "Mentor",
      industry: m.industry || "Technology",
      expertiseTags: m.expertiseTags || [],
      activeMentees: m.activeMentees,
      maxMentees: capacityLimit,
      remainingSpots,
      score,
      rationale,
      sharedSkills,
      hasIndustryFit,
      hasRoleFit,
      isAtCapacity: remainingSpots <= 0,
      reasons,
    };
  });

  return scoredMatches.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return b.remainingSpots - a.remainingSpots;
  });
}
