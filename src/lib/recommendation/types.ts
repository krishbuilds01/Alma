export interface IAvailabilitySlot {
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  startTime: string; // "09:00" (HH:MM 24h format)
  endTime: string;   // "11:00"
}

export interface MenteeGoalInput {
  studentId: string;
  institutionId?: string;
  department?: string;
  graduationYear?: number;
  targetRole?: string;
  targetIndustry?: string;
  careerGoal?: string;
  rawQuery?: string;
  interests?: string[];
  currentSkills?: string[];
  skillsToLearn?: string[];
  knowledgeGaps?: string[];
  problemDescription?: string;
  preferredMentoringStyle?: "hands_on" | "strategic" | "structured" | "casual" | "any";
  preferredLanguage?: string;
  meetingPreference?: "remote" | "in_person" | "hybrid";
  availabilitySchedule?: IAvailabilitySlot[];
}

export interface MentorReliabilityStats {
  requestsReceived?: number;
  requestsAnswered?: number;
  requestsAccepted?: number;
  avgResponseTimeHours?: number;
  sessionsScheduled?: number;
  sessionsCompleted?: number;
  sessionsCancelled?: number;
}

export interface MentorCandidate {
  mentorId: string;
  name: string;
  institutionId?: string;
  isVerified?: boolean;
  verificationStatus?: string;
  isDeleted?: boolean;
  department?: string;
  graduationYear?: number;
  company: string;
  jobTitle: string;
  industry: string;
  yearsOfExperience: number;
  skills: string[];
  skillsCanTeach: string[];
  topicsCanMentor: string[];
  interests?: string[];
  careerGoals?: string;
  bio?: string;
  mentoringExperience?: string;
  preferredMentoringStyle?: string;
  languages?: string[];
  meetingPreference?: "remote" | "in_person" | "hybrid";
  timezone?: string;
  maxMentees: number;
  activeMentees: number;
  pendingReservations?: number;
  acceptingRequests?: boolean;
  status?: string; // "available" | "near_capacity" | "at_capacity" | "paused"
  availability?: "open" | "waitlist" | "stopped";
  availabilitySchedule?: IAvailabilitySlot[];
  reliabilityStats?: MentorReliabilityStats;
  averageRating?: number;
  reviewCount?: number;
  avatarUrl?: string;
  headline?: string;
  expertiseTags?: string[];
  capabilityEmbedding?: number[];
}

export interface ScoreBreakdown {
  semantic: number;
  skillCoverage: number;
  careerRelevance: number;
  interestAlignment: number;
  mentoringCapability: number;
  seniority: number;
  availability: number;
  reliability: number;
  rating: number;
}

export interface ScoredRecommendation {
  mentorId: string;
  name: string;
  avatarUrl?: string;
  headline?: string;
  company: string;
  jobTitle: string;
  industry: string;
  expertiseTags: string[];
  yearsOfExperience: number;
  finalScore: number;
  scoreBreakdown: ScoreBreakdown;
  reasons: string[];
  sharedSkills: string[];
  canTeachSkills: string[];
  remainingSpots: number;
  maxMentees: number;
  activeMentees: number;
  isAtCapacity: boolean;
  hasPendingRequest: boolean;
  hasActiveMentorship: boolean;
  compatibleTimes: string[];
}

export interface EngineWeights {
  semantic: number;
  skillCoverage: number;
  careerRelevance: number;
  interestAlignment: number;
  mentoringCapability: number;
  seniority: number;
  availability: number;
  reliability: number;
  rating: number;
}

export interface EngineConfig {
  weights: EngineWeights;
  seniorityMu: number;
  senioritySigma: number;
  bayesianPriorMean: number;
  bayesianConfidenceC: number;
  diversityLambda: number;
  retrievalCandidatePoolSize: number;
}

export const EXPERIMENTAL_HYBRID_WEIGHTS: EngineWeights = {
  semantic: 0.65,
  skillCoverage: 0.20,
  careerRelevance: 0.10,
  interestAlignment: 0.05,
  mentoringCapability: 0.0,
  seniority: 0.0,
  availability: 0.0,
  reliability: 0.0,
  rating: 0.0,
};

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  weights: {
    semantic: 0.45,
    skillCoverage: 0.20,
    careerRelevance: 0.10,
    interestAlignment: 0.05,
    mentoringCapability: 0.05,
    seniority: 0.05,
    availability: 0.05,
    reliability: 0.025,
    rating: 0.025,
  },
  seniorityMu: 3.5,
  senioritySigma: 2.0,
  bayesianPriorMean: 4.0,
  bayesianConfidenceC: 3.0,
  diversityLambda: 0.75,
  retrievalCandidatePoolSize: 75,
};
