import {
  MenteeGoalInput,
  MentorCandidate,
  ScoreBreakdown,
  EngineConfig,
  DEFAULT_ENGINE_CONFIG,
  IAvailabilitySlot,
} from "./types";
import { RetrievedCandidate } from "./retrieval";
import { canonicalSkillOverlap, normalizeSkills } from "./taxonomy";

export interface RankedCandidate {
  mentor: MentorCandidate;
  finalScore: number;
  scoreBreakdown: ScoreBreakdown;
  sharedSkills: string[];
  canTeachSkills: string[];
  compatibleTimes: string[];
  rationaleFacts: string[];
}

function parseTimeToMinutes(timeStr?: string): number {
  if (!timeStr) return 0;
  const parts = timeStr.trim().split(":");
  const hours = parseInt(parts[0], 10) || 0;
  const minutes = parseInt(parts[1], 10) || 0;
  return hours * 60 + minutes;
}

function slotsOverlap(slotA: IAvailabilitySlot, slotB: IAvailabilitySlot): boolean {
  if (slotA.dayOfWeek !== slotB.dayOfWeek) return false;
  const startA = parseTimeToMinutes(slotA.startTime);
  const endA = parseTimeToMinutes(slotA.endTime);
  const startB = parseTimeToMinutes(slotB.startTime);
  const endB = parseTimeToMinutes(slotB.endTime);

  const overlapStart = Math.max(startA, startB);
  const overlapEnd = Math.min(endA, endB);
  return overlapEnd - overlapStart >= 30;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function calculateAvailabilityCompatibility(
  mentee: MenteeGoalInput,
  mentor: MentorCandidate
): { score: number; compatibleTimes: string[] } {
  const studentSchedule = mentee.availabilitySchedule || [];
  const mentorSchedule = mentor.availabilitySchedule || [];

  const studentMode = mentee.meetingPreference || "remote";
  const mentorMode = mentor.meetingPreference || "remote";
  let modeCompatibility = 1.0;
  if (studentMode !== "hybrid" && mentorMode !== "hybrid" && studentMode !== mentorMode) {
    modeCompatibility = 0.5;
  }

  if (studentSchedule.length === 0 || mentorSchedule.length === 0) {
    return {
      score: 0.85 * modeCompatibility,
      compatibleTimes: ["Flexible online schedule"],
    };
  }

  const compatibleWindows: string[] = [];
  let matchedStudentSlots = 0;

  for (const sSlot of studentSchedule) {
    const matchingMentorSlot = mentorSchedule.find((mSlot) => slotsOverlap(sSlot, mSlot));
    if (matchingMentorSlot) {
      matchedStudentSlots++;
      const day = DAY_NAMES[sSlot.dayOfWeek] || "Day";
      const overlapStart = Math.max(
        parseTimeToMinutes(sSlot.startTime),
        parseTimeToMinutes(matchingMentorSlot.startTime)
      );
      const overlapEnd = Math.min(
        parseTimeToMinutes(sSlot.endTime),
        parseTimeToMinutes(matchingMentorSlot.endTime)
      );
      const hStart = `${Math.floor(overlapStart / 60).toString().padStart(2, "0")}:${(overlapStart % 60).toString().padStart(2, "0")}`;
      const hEnd = `${Math.floor(overlapEnd / 60).toString().padStart(2, "0")}:${(overlapEnd % 60).toString().padStart(2, "0")}`;
      compatibleWindows.push(`${day} ${hStart}–${hEnd}`);
    }
  }

  const overlapRatio = matchedStudentSlots / Math.max(1, studentSchedule.length);
  const finalAvailScore = Math.min(1.0, Math.max(0.2, overlapRatio * modeCompatibility));

  return {
    score: finalAvailScore,
    compatibleTimes:
      compatibleWindows.length > 0 ? compatibleWindows.slice(0, 3) : ["Mutually agreed online time"],
  };
}

export function calculateSeniorityCompatibility(
  mentee: MenteeGoalInput,
  mentor: MentorCandidate,
  mu: number = 3.5,
  sigma: number = 2.0
): number {
  let delta = 0;

  if (mentor.yearsOfExperience !== undefined && mentor.yearsOfExperience > 0) {
    delta = mentor.yearsOfExperience;
  } else if (mentor.graduationYear && mentee.graduationYear) {
    delta = Math.max(0, mentee.graduationYear - mentor.graduationYear);
  } else {
    delta = 4.0;
  }

  const safeSigma = Number.isFinite(sigma) && sigma > 0 ? sigma : 2.0;
  const safeMu = Number.isFinite(mu) ? mu : 3.5;
  const diff = delta - safeMu;
  const score = Math.exp(-(diff * diff) / (2.0 * safeSigma * safeSigma));
  return Number.isFinite(score) ? Math.max(0.1, Math.min(1.0, score)) : 0.5;
}

export function calculateCareerPathRelevance(
  mentee: MenteeGoalInput,
  mentor: MentorCandidate
): { score: number; facts: string[] } {
  let score = 0;
  const facts: string[] = [];

  const targetRole = (mentee.targetRole || mentee.careerGoal || "").toLowerCase();
  const mentorRole = (mentor.jobTitle || "").toLowerCase();
  const targetInd = (mentee.targetIndustry || "").toLowerCase();
  const mentorInd = (mentor.industry || "").toLowerCase();

  if (targetRole && mentorRole) {
    if (mentorRole.includes(targetRole) || targetRole.includes(mentorRole)) {
      score += 0.60;
      facts.push(`Direct role alignment in ${mentor.jobTitle}`);
    } else {
      const roleTokens = targetRole.split(/\s+/).filter((t) => t.length > 2);
      const matches = roleTokens.filter((t) => mentorRole.includes(t));
      if (matches.length > 0) {
        score += Math.min(0.50, matches.length * 0.25);
        facts.push(`Relevant engineering experience in ${mentor.jobTitle}`);
      }
    }
  } else if (mentorRole) {
    score += 0.35;
  }

  if (targetInd && mentorInd) {
    if (targetInd === mentorInd || mentorInd.includes(targetInd) || targetInd.includes(mentorInd)) {
      score += 0.40;
      facts.push(`Target industry match in ${mentor.industry}`);
    } else if (
      /tech|software|cloud|data|finance|fintech/i.test(targetInd) &&
      /tech|software|cloud|data|finance|fintech/i.test(mentorInd)
    ) {
      score += 0.30;
      facts.push(`Broader sector fit in ${mentor.industry}`);
    }
  } else {
    score += 0.20;
  }

  return {
    score: Math.min(1.0, Math.max(0.1, score)),
    facts,
  };
}

export function calculateInterestAlignment(
  mentee: MenteeGoalInput,
  mentor: MentorCandidate
): { score: number; matchedInterests: string[] } {
  const studentInterests = normalizeSkills([
    ...(mentee.interests || []),
    ...(mentee.skillsToLearn || []),
    ...(mentee.knowledgeGaps || []),
  ]);
  const mentorInterests = normalizeSkills([
    ...(mentor.interests || []),
    ...(mentor.topicsCanMentor || []),
    ...(mentor.expertiseTags || []),
  ]);

  if (studentInterests.length === 0 || mentorInterests.length === 0) {
    return { score: 0.0, matchedInterests: [] };
  }

  const matchedInterests = canonicalSkillOverlap(studentInterests, mentorInterests);
  const score = Math.min(1.0, matchedInterests.length / studentInterests.length);
  return { score, matchedInterests };
}

export function calculateMentoringCapability(
  mentee: MenteeGoalInput,
  mentor: MentorCandidate
): { score: number; facts: string[] } {
  let score = 0.30;
  const facts: string[] = [];

  const targetSkills = normalizeSkills([
    ...(mentee.skillsToLearn || []),
    ...(mentee.knowledgeGaps || []),
  ]);

  const canTeach = normalizeSkills(mentor.skillsCanTeach || []);
  const topics = normalizeSkills(mentor.topicsCanMentor || []);

  const canTeachOverlap = canonicalSkillOverlap(targetSkills, canTeach);
  if (canTeachOverlap.length > 0) {
    score += Math.min(0.40, canTeachOverlap.length * 0.20);
    facts.push(`Can explicitly teach ${canTeachOverlap.slice(0, 2).join(", ")}`);
  }

  if (topics.length > 0) {
    score += 0.15;
    facts.push(`Mentors topics in ${topics.slice(0, 2).join(", ")}`);
  }

  if (
    mentor.activeMentees > 0 ||
    (mentor.reliabilityStats?.sessionsCompleted && mentor.reliabilityStats.sessionsCompleted > 0)
  ) {
    score += 0.15;
    facts.push("Demonstrated active mentorship track record");
  }

  return {
    score: Math.min(1.0, score),
    facts,
  };
}

export function calculateReliabilityScore(mentor: MentorCandidate): number {
  const stats = mentor.reliabilityStats;
  if (!stats || (!stats.requestsReceived && !stats.sessionsScheduled)) {
    return 0.85;
  }

  const received = stats.requestsReceived || 0;
  const answered = stats.requestsAnswered || 0;
  const scheduled = stats.sessionsScheduled || 0;
  const completed = stats.sessionsCompleted || 0;

  const priorTrials = 3;
  const priorSuccess = 2.55;

  const responseRate = received > 0 ? (answered + priorSuccess) / (received + priorTrials) : 0.85;
  const completionRate = scheduled > 0 ? (completed + priorSuccess) / (scheduled + priorTrials) : 0.85;

  const composite = 0.5 * responseRate + 0.5 * completionRate;
  return Math.min(1.0, Math.max(0.1, composite));
}

export function calculateBayesianRating(
  avgRating?: number,
  reviewCount?: number,
  priorMean: number = 4.0,
  confidenceC: number = 3.0
): number {
  const N = typeof reviewCount === "number" && Number.isFinite(reviewCount) && reviewCount > 0 ? reviewCount : 0;
  const R = typeof avgRating === "number" && Number.isFinite(avgRating) ? avgRating : priorMean;
  const denom = confidenceC + N;
  if (denom <= 0) return Math.min(1.0, Math.max(0.0, priorMean / 5.0));

  const adjustedStars = (confidenceC * priorMean + N * R) / denom;
  return Number.isFinite(adjustedStars) ? Math.min(1.0, Math.max(0.0, adjustedStars / 5.0)) : 0.8;
}

/**
 * Stage 3: Multi-Factor Mentorship-Fit Ranking.
 * Preserves raw cosine similarity in [-1.0, 1.0] and computes a reproducible
 * weighted ranking score (never represented as a probability or percentage).
 */
export function rankCandidates(
  mentee: MenteeGoalInput,
  retrieved: RetrievedCandidate[],
  config: EngineConfig = DEFAULT_ENGINE_CONFIG
): RankedCandidate[] {
  const { weights, seniorityMu, senioritySigma, bayesianPriorMean, bayesianConfidenceC } = config;

  return retrieved.map((item) => {
    const { mentor, semanticSimilarity, skillCoverage, sharedSkills, canTeachSkills } = item;

    const career = calculateCareerPathRelevance(mentee, mentor);
    const interest = calculateInterestAlignment(mentee, mentor);
    const seniority = calculateSeniorityCompatibility(mentee, mentor, seniorityMu, senioritySigma);
    const mentoring = calculateMentoringCapability(mentee, mentor);
    const availability = calculateAvailabilityCompatibility(mentee, mentor);
    const reliability = calculateReliabilityScore(mentor);
    const rating = calculateBayesianRating(
      mentor.averageRating,
      mentor.reviewCount,
      bayesianPriorMean,
      bayesianConfidenceC
    );

    const safeSemantic = Number.isFinite(semanticSimilarity) ? semanticSimilarity : 0.0;
    const safeSkillCov = Number.isFinite(skillCoverage) ? skillCoverage : 0.0;
    const scoreBreakdown: ScoreBreakdown = {
      semantic: Number(safeSemantic.toFixed(4)),
      skillCoverage: Number(safeSkillCov.toFixed(4)),
      careerRelevance: Number(career.score.toFixed(4)),
      interestAlignment: Number(interest.score.toFixed(4)),
      mentoringCapability: Number(mentoring.score.toFixed(4)),
      seniority: Number(seniority.toFixed(4)),
      availability: Number(availability.score.toFixed(4)),
      reliability: Number(reliability.toFixed(4)),
      rating: Number(rating.toFixed(4)),
    };

    const finalScore =
      weights.semantic * scoreBreakdown.semantic +
      weights.skillCoverage * scoreBreakdown.skillCoverage +
      weights.careerRelevance * scoreBreakdown.careerRelevance +
      weights.interestAlignment * scoreBreakdown.interestAlignment +
      weights.mentoringCapability * scoreBreakdown.mentoringCapability +
      weights.seniority * scoreBreakdown.seniority +
      weights.availability * scoreBreakdown.availability +
      weights.reliability * scoreBreakdown.reliability +
      weights.rating * scoreBreakdown.rating;

    const rationaleFacts = [...career.facts, ...mentoring.facts];

    if (canTeachSkills.length > 0) {
      rationaleFacts.push(`Offers skills matching your goals: ${canTeachSkills.slice(0, 3).join(", ")}`);
    } else if (sharedSkills.length > 0) {
      rationaleFacts.push(`Shared tech stack in ${sharedSkills.slice(0, 3).join(", ")}`);
    }

    if (interest.matchedInterests.length > 0) {
      rationaleFacts.push(`Shared interests in ${interest.matchedInterests.slice(0, 2).join(", ")}`);
    }

    if (availability.compatibleTimes.length > 0 && availability.score >= 0.7) {
      rationaleFacts.push(`Compatible times: ${availability.compatibleTimes[0]}`);
    }

    return {
      mentor,
      finalScore: Number(finalScore.toFixed(4)),
      scoreBreakdown,
      sharedSkills,
      canTeachSkills,
      compatibleTimes: availability.compatibleTimes,
      rationaleFacts,
    };
  });
}
