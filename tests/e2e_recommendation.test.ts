/**
 * End-to-End Recommendation Engine Lifecycle Verification
 */

import {
  recommendMentors,
  MenteeGoalInput,
  MentorCandidate,
  EmbeddingProvider,
  EMBEDDING_DIMENSION,
  validateAndNormalizeEmbedding,
} from "../src/lib/recommendation/index";
import { matchMentors, calculateMatchScore } from "../src/lib/utils/matching";

const testEmbeddingProvider: EmbeddingProvider = (text: string) => {
  const vec = new Float32Array(EMBEDDING_DIMENSION);
  const t = text.toLowerCase();
  if (t.includes("distributed") || t.includes("kubernetes") || t.includes("go")) vec[0] = 1.0;
  else if (t.includes("figma") || t.includes("design")) vec[1] = 1.0;
  else vec[2] = 1.0;
  return validateAndNormalizeEmbedding(vec);
};

async function runE2EVerification() {
  console.log("===============================================================================");
  console.log("STARTING END-TO-END RECOMMENDATION ENGINE VERIFICATION");
  console.log("===============================================================================\n");

  const studentGoal: MenteeGoalInput = {
    studentId: "student_e2e_001",
    institutionId: "INST-001",
    department: "Computer Science",
    graduationYear: 2026,
    targetRole: "Distributed Systems Engineer",
    targetIndustry: "Technology",
    careerGoal: "Pass technical interviews for cloud infrastructure and distributed storage",
    currentSkills: ["C++", "SQL", "Linux"],
    skillsToLearn: ["Go", "Kubernetes", "Distributed Systems", "Raft"],
    knowledgeGaps: ["System Design", "Consensus Algorithms"],
    problemDescription: "Need advice on preparing for backend architecture interviews and designing fault-tolerant systems",
    preferredMentoringStyle: "hands_on",
    preferredLanguage: "English",
    meetingPreference: "remote",
    availabilitySchedule: [
      { dayOfWeek: 6, startTime: "10:00", endTime: "12:00" },
    ],
  };

  const candidates: MentorCandidate[] = [
    {
      mentorId: "mentor_prime_fit",
      name: "Dr. Arvind Raghavan",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Google Cloud",
      jobTitle: "Staff Distributed Systems Architect",
      industry: "Technology",
      yearsOfExperience: 7,
      skills: ["Go", "Kubernetes", "Distributed Systems", "C++", "gRPC"],
      skillsCanTeach: ["Go", "Kubernetes", "Distributed Systems", "System Design"],
      topicsCanMentor: ["System Design", "Architecture Reviews", "Interview Preparation"],
      preferredMentoringStyle: "hands_on",
      meetingPreference: "remote",
      maxMentees: 4,
      activeMentees: 1,
      pendingReservations: 0,
      availability: "open",
      availabilitySchedule: [{ dayOfWeek: 6, startTime: "10:30", endTime: "12:30" }],
      reliabilityStats: {
        requestsReceived: 12,
        requestsAnswered: 12,
        sessionsScheduled: 10,
        sessionsCompleted: 10,
      },
      averageRating: 4.95,
      reviewCount: 18,
    },
    {
      mentorId: "mentor_stripe_sde",
      name: "Meera Patel",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Stripe",
      jobTitle: "Senior Infrastructure Engineer",
      industry: "Financial Technology",
      yearsOfExperience: 5,
      skills: ["Go", "Kubernetes", "Kafka", "Docker", "AWS"],
      skillsCanTeach: ["Go", "Kubernetes", "Kafka"],
      topicsCanMentor: ["Backend Engineering", "Interview Preparation"],
      preferredMentoringStyle: "hands_on",
      meetingPreference: "remote",
      maxMentees: 3,
      activeMentees: 1,
      pendingReservations: 0,
      availability: "open",
      availabilitySchedule: [{ dayOfWeek: 6, startTime: "09:00", endTime: "11:00" }],
      reliabilityStats: {
        requestsReceived: 8,
        requestsAnswered: 8,
        sessionsScheduled: 6,
        sessionsCompleted: 6,
      },
      averageRating: 4.8,
      reviewCount: 9,
    },
    {
      mentorId: "mentor_designer",
      name: "Kabir Mehta",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Figma",
      jobTitle: "Senior Product Designer",
      industry: "Design",
      yearsOfExperience: 6,
      skills: ["UI/UX", "Figma", "Design Systems"],
      skillsCanTeach: ["UI/UX", "Portfolio Review"],
      topicsCanMentor: ["Design Career"],
      maxMentees: 3,
      activeMentees: 0,
      availability: "open",
    },
    {
      mentorId: "mentor_full_capacity",
      name: "Siddharth Rao",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Netflix",
      jobTitle: "Principal Distributed Engineer",
      industry: "Technology",
      yearsOfExperience: 10,
      skills: ["Go", "Kubernetes", "Distributed Systems"],
      skillsCanTeach: ["Go", "Distributed Systems"],
      topicsCanMentor: ["System Design"],
      maxMentees: 2,
      activeMentees: 2,
      availability: "open",
    },
    {
      mentorId: "mentor_unverified",
      name: "Unverified Candidate",
      institutionId: "INST-001",
      isVerified: false,
      verificationStatus: "pending",
      company: "Startup X",
      jobTitle: "Backend Lead",
      industry: "Technology",
      yearsOfExperience: 4,
      skills: ["Go", "Kubernetes"],
      skillsCanTeach: ["Go", "Kubernetes"],
      topicsCanMentor: [],
      maxMentees: 3,
      activeMentees: 0,
      availability: "open",
    },
  ];

  const funnelResult = await recommendMentors(studentGoal, candidates, {
    limit: 5,
    applyDiversity: true,
    embeddingProvider: testEmbeddingProvider,
  });

  const recIds = funnelResult.recommendations.map((r) => r.mentorId);
  if (recIds.includes("mentor_full_capacity")) {
    throw new Error("INVARIANT VIOLATION: Full capacity mentor was not filtered!");
  }
  if (recIds.includes("mentor_unverified")) {
    throw new Error("INVARIANT VIOLATION: Unverified mentor was not filtered!");
  }

  const topMatch = funnelResult.recommendations[0];
  if (topMatch.mentorId !== "mentor_prime_fit") {
    throw new Error(`Expected 'mentor_prime_fit' to be ranked #1, got '${topMatch.mentorId}'`);
  }
  if (!topMatch.reasons || topMatch.reasons.length === 0) {
    throw new Error("No explanation reasons generated!");
  }
  console.log(`✔ Top Match: ${topMatch.name} | Score: ${topMatch.finalScore.toFixed(4)}`);

  const legacySingle = calculateMatchScore(
    { targetIndustries: ["Technology"], skillsToDevelop: ["Go", "Kubernetes"] },
    {
      mentorId: candidates[0].mentorId,
      name: candidates[0].name,
      company: candidates[0].company,
      jobTitle: candidates[0].jobTitle,
      industry: candidates[0].industry,
      expertiseTags: candidates[0].skills,
      activeMentees: candidates[0].activeMentees,
      maxMentees: candidates[0].maxMentees,
    }
  );
  console.log(`✔ calculateMatchScore() result: ${legacySingle.score.toFixed(4)} - "${legacySingle.rationale}"`);

  const legacyList = await matchMentors(
    { targetIndustries: ["Technology"], skillsToDevelop: ["Go", "Kubernetes"] },
    candidates.map((c) => ({
      mentorId: c.mentorId,
      name: c.name,
      institutionId: c.institutionId,
      isVerified: c.isVerified,
      verificationStatus: c.verificationStatus,
      company: c.company,
      jobTitle: c.jobTitle,
      industry: c.industry,
      expertiseTags: c.skills,
      activeMentees: c.activeMentees,
      maxMentees: c.maxMentees,
      availability: c.availability,
    }))
  );
  if (legacyList.some((m) => m.mentorId === "mentor_unverified" || m.mentorId === "mentor_full_capacity")) {
    throw new Error("INVARIANT VIOLATION: matchMentors() re-included an ineligible mentor!");
  }
  console.log(`✔ matchMentors() returned ${legacyList.length} candidates (Top: ${legacyList[0].name})`);
  console.log("ALL END-TO-END VERIFICATION CHECKS COMPLETED SUCCESSFULLY!");
}

runE2EVerification().catch((err) => {
  console.error("End-to-End verification failed:", err);
  process.exit(1);
});
