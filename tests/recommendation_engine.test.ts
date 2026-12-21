/**
 * Automated Test Suite & Performance Benchmark
 * Upgraded Alumni–Mentee Recommendation Engine (BGE-ready TypeScript Funnel)
 */

import {
  normalizeSkill,
  normalizeSkills,
  canonicalSkillOverlap,
  calculateSkillCoverage,
  calculateJaccardSimilarity,
} from "../src/lib/recommendation/taxonomy";
import {
  computeCosineSimilarity,
  validateAndNormalizeEmbedding,
  EMBEDDING_DIMENSION,
} from "../src/lib/recommendation/embedding";
import { applyHardEligibilityFilters } from "../src/lib/recommendation/filters";
import {
  calculateSeniorityCompatibility,
  calculateReliabilityScore,
  calculateBayesianRating,
  calculateAvailabilityCompatibility,
  RankedCandidate,
} from "../src/lib/recommendation/ranking";
import { applyMMRDiversity } from "../src/lib/recommendation/diversity";
import {
  recommendMentors,
  MenteeGoalInput,
  MentorCandidate,
  DEFAULT_ENGINE_CONFIG,
  EmbeddingProvider,
} from "../src/lib/recommendation/index";
import { matchMentors } from "../src/lib/utils/matching";

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, detail: string = "") {
  if (condition) {
    passed++;
    console.log(`  ✔ [PASS] ${testName}`);
  } else {
    failed++;
    console.error(`  ✖ [FAIL] ${testName} - ${detail}`);
  }
}

/**
 * Deterministic test double for fast TypeScript unit tests without requiring
 * the live Python FastAPI process to be running. Real BGE ONNX inference is
 * tested in backend/tests/test_integration_bge.py.
 */
const mockSemanticBasisProvider: EmbeddingProvider = (text: string) => {
  const vec = new Float32Array(EMBEDDING_DIMENSION);
  const t = text.toLowerCase();
  if (t.includes("backend") || t.includes("distributed") || t.includes("kubernetes") || t.includes("go")) {
    vec[0] += 1.0;
  }
  if (t.includes("figma") || t.includes("ui/ux") || t.includes("design")) {
    vec[1] += 1.0;
  }
  if (t.includes("product") || t.includes("roadmap")) {
    vec[2] += 1.0;
  }
  if (vec[0] === 0 && vec[1] === 0 && vec[2] === 0) {
    vec[3] = 1.0;
  }
  return validateAndNormalizeEmbedding(vec);
};

async function runTestSuite() {
  console.log("===============================================================================");
  console.log("ALMA RECOMMENDATION ENGINE TEST SUITE & BENCHMARK");
  console.log("===============================================================================\n");

  // ---------------------------------------------------------------------------
  // 1. SKILL TAXONOMY & SYNONYM NORMALIZATION TESTS
  // ---------------------------------------------------------------------------
  console.log("Test Group 1: Skill Taxonomy & Synonym Normalization");
  assert(normalizeSkill("k8s") === "Kubernetes", "Normalizes 'k8s' to 'Kubernetes'");
  assert(normalizeSkill("Kube") === "Kubernetes", "Normalizes 'Kube' to 'Kubernetes'");
  assert(normalizeSkill("JS") === "JavaScript", "Normalizes 'JS' to 'JavaScript'");
  assert(normalizeSkill("TS") === "TypeScript", "Normalizes 'TS' to 'TypeScript'");
  assert(normalizeSkill("node.js") === "Node.js", "Normalizes 'node.js' to 'Node.js'");
  assert(normalizeSkill("Node") === "Node.js", "Normalizes 'Node' to 'Node.js'");
  assert(normalizeSkill("aws cloud") === "AWS", "Normalizes 'aws cloud' to 'AWS'");
  assert(normalizeSkill("DSA") === "Data Structures and Algorithms", "Normalizes 'DSA' to canonical name");
  assert(normalizeSkill("system design") === "System Design", "Normalizes 'system design'");
  assert(normalizeSkill("ML") === "Machine Learning", "Normalizes 'ML' to 'Machine Learning'");
  assert(normalizeSkill("Microservices") === "Microservices", "Normalizes 'Microservices'");

  const normArray = normalizeSkills(["k8s", "kubernetes", "AWS Cloud", "aws", "DSA", "dsa"]);
  assert(
    normArray.length === 3 &&
      normArray.includes("Kubernetes") &&
      normArray.includes("AWS") &&
      normArray.includes("Data Structures and Algorithms"),
    "Deduplicates synonym variations in array normalization"
  );

  const overlap = canonicalSkillOverlap(["k8s", "Python"], ["Kubernetes", "Go", "python"]);
  assert(
    overlap.length === 2 && overlap.includes("Kubernetes") && overlap.includes("Python"),
    "Canonical skill overlap correctly matches synonyms"
  );

  const coverage = calculateSkillCoverage(["k8s", "AWS", "Docker"], ["Kubernetes", "AWS"]);
  assert(Math.abs(coverage - 2 / 3) < 0.001, "Skill coverage calculates correctly (2 of 3 = 66.7%)");

  const jaccard = calculateJaccardSimilarity(["Python", "SQL"], ["Python", "SQL", "Go"]);
  assert(Math.abs(jaccard - 2 / 3) < 0.001, "Jaccard similarity calculates correctly (2/3 = 66.7%)");

  // ---------------------------------------------------------------------------
  // 2. VECTOR VALIDATION & RAW COSINE SIMILARITY [-1, 1] TESTS
  // ---------------------------------------------------------------------------
  console.log("\nTest Group 2: 384-Dimensional Vector Validation & Raw Cosine Similarity");

  const vec1 = await mockSemanticBasisProvider("Distributed systems microservices in Go and Kubernetes", false);
  const vec2 = await mockSemanticBasisProvider("Backend engineering with Go and Kubernetes clusters", false);
  const vec3 = await mockSemanticBasisProvider("Graphic design typography and brand identity", false);

  assert(vec1.length === EMBEDDING_DIMENSION, `Vector has exactly ${EMBEDDING_DIMENSION} dimensions`);
  assert(vec1 instanceof Float32Array, "Vector dtype is Float32Array");

  let norm1 = 0;
  for (let i = 0; i < vec1.length; i++) norm1 += vec1[i] * vec1[i];
  norm1 = Math.sqrt(norm1);
  assert(Math.abs(norm1 - 1.0) < 1e-4, "Embedding is strictly L2-normalized (||v|| = 1.0)");

  const simHigh = computeCosineSimilarity(vec1, vec2);
  const simLow = computeCosineSimilarity(vec1, vec3);
  assert(simHigh > simLow, `Semantic similarity discriminates domain concepts (${simHigh.toFixed(3)} > ${simLow.toFixed(3)})`);

  // Verify raw negative cosine similarity is NOT clamped to 0
  const negA = new Float32Array(EMBEDDING_DIMENSION);
  const negB = new Float32Array(EMBEDDING_DIMENSION);
  negA[0] = 1.0;
  negB[0] = -1.0;
  const simOpposite = computeCosineSimilarity(negA, negB);
  assert(Math.abs(simOpposite - -1.0) < 1e-4, "Raw cosine similarity preserves negative values (-1.0)");

  // Invalid vectors rejected
  let rejectedInvalid = false;
  try {
    validateAndNormalizeEmbedding(new Float32Array(128));
  } catch {
    rejectedInvalid = true;
  }
  assert(rejectedInvalid, "Rejects vector with invalid dimension != 384");

  // ---------------------------------------------------------------------------
  // 3. HARD ELIGIBILITY FILTERS TESTS
  // ---------------------------------------------------------------------------
  console.log("\nTest Group 3: Hard Eligibility Filters & Capacity Guard");

  const menteeBase: MenteeGoalInput = {
    studentId: "student-1",
    institutionId: "INST-001",
    department: "Computer Science",
    graduationYear: 2026,
    targetRole: "Backend Engineer",
    skillsToLearn: ["Kubernetes", "Go"],
  };

  const mentorsList: MentorCandidate[] = [
    {
      mentorId: "mentor-eligible",
      name: "Eligible Mentor",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      isDeleted: false,
      company: "Google",
      jobTitle: "Software Engineer",
      industry: "Technology",
      yearsOfExperience: 5,
      skills: ["Go", "Kubernetes"],
      skillsCanTeach: ["Go", "Kubernetes"],
      topicsCanMentor: ["System Design"],
      maxMentees: 3,
      activeMentees: 1,
      pendingReservations: 0,
      acceptingRequests: true,
      availability: "open",
    },
    {
      mentorId: "mentor-unverified",
      name: "Unverified Mentor",
      institutionId: "INST-001",
      isVerified: false,
      verificationStatus: "pending",
      company: "Meta",
      jobTitle: "Engineer",
      industry: "Technology",
      yearsOfExperience: 3,
      skills: ["Go"],
      skillsCanTeach: ["Go"],
      topicsCanMentor: [],
      maxMentees: 3,
      activeMentees: 0,
      availability: "open",
    },
    {
      mentorId: "mentor-at-capacity",
      name: "Full Mentor",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Apple",
      jobTitle: "Senior Engineer",
      industry: "Technology",
      yearsOfExperience: 6,
      skills: ["Go"],
      skillsCanTeach: ["Go"],
      topicsCanMentor: [],
      maxMentees: 2,
      activeMentees: 2,
      availability: "open",
    },
    {
      mentorId: "mentor-capacity-reserved",
      name: "Reserved Capacity Mentor",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Amazon",
      jobTitle: "SDE II",
      industry: "Technology",
      yearsOfExperience: 4,
      skills: ["Go"],
      skillsCanTeach: ["Go"],
      topicsCanMentor: [],
      maxMentees: 2,
      activeMentees: 1,
      pendingReservations: 1,
      availability: "open",
    },
    {
      mentorId: "mentor-paused",
      name: "Paused Mentor",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Netflix",
      jobTitle: "Staff Engineer",
      industry: "Technology",
      yearsOfExperience: 8,
      skills: ["Go"],
      skillsCanTeach: ["Go"],
      topicsCanMentor: [],
      maxMentees: 5,
      activeMentees: 0,
      availability: "stopped",
    },
    {
      mentorId: "mentor-diff-institution",
      name: "Cross-Tenant Mentor",
      institutionId: "INST-999",
      isVerified: true,
      verificationStatus: "verified",
      company: "Microsoft",
      jobTitle: "Engineer",
      industry: "Technology",
      yearsOfExperience: 4,
      skills: ["Go"],
      skillsCanTeach: ["Go"],
      topicsCanMentor: [],
      maxMentees: 3,
      activeMentees: 0,
      availability: "open",
    },
    {
      mentorId: "mentor-diff-department",
      name: "Electrical Eng Alumni",
      institutionId: "INST-001",
      department: "Electrical Engineering",
      graduationYear: 2018,
      isVerified: true,
      verificationStatus: "verified",
      company: "Stripe",
      jobTitle: "Backend Engineer",
      industry: "Technology",
      yearsOfExperience: 6,
      skills: ["Go", "Kubernetes"],
      skillsCanTeach: ["Go", "Kubernetes"],
      topicsCanMentor: ["System Design"],
      maxMentees: 3,
      activeMentees: 0,
      availability: "open",
    },
  ];

  const filterRes = applyHardEligibilityFilters(menteeBase, mentorsList, {
    activeMentorIds: new Set(["mentor-already-active"]),
    pendingMentorIds: new Set(["mentor-already-pending"]),
  });

  const eligibleIds = filterRes.eligibleMentors.map((m) => m.mentorId);

  assert(!eligibleIds.includes("mentor-unverified"), "Unverified mentors are excluded");
  assert(!eligibleIds.includes("mentor-at-capacity"), "Mentors with zero capacity are excluded");
  assert(!eligibleIds.includes("mentor-capacity-reserved"), "Mentors with capacity consumed by pending reservations are excluded");
  assert(!eligibleIds.includes("mentor-paused"), "Mentors with stopped availability are excluded");
  assert(!eligibleIds.includes("mentor-diff-institution"), "Cross-institution matching is prevented");
  assert(eligibleIds.includes("mentor-diff-department"), "Department difference does NOT cause mandatory exclusion");
  assert(eligibleIds.includes("mentor-eligible"), "Eligible mentor is included");

  // ---------------------------------------------------------------------------
  // 4. MULTI-FACTOR RANKING & MATHEMATICAL FORMULAS
  // ---------------------------------------------------------------------------
  console.log("\nTest Group 4: Multi-Factor Ranking & Formula Verification");

  const weights = DEFAULT_ENGINE_CONFIG.weights;
  const totalWeight =
    weights.semantic +
    weights.skillCoverage +
    weights.careerRelevance +
    weights.interestAlignment +
    weights.mentoringCapability +
    weights.seniority +
    weights.availability +
    weights.reliability +
    weights.rating;
  assert(Math.abs(totalWeight - 1.0) < 1e-6, "Composite weights sum strictly to 1.00");

  const senioritySweetSpot = calculateSeniorityCompatibility(menteeBase, {
    ...mentorsList[0],
    yearsOfExperience: 3.5,
  });
  const seniorityDistant = calculateSeniorityCompatibility(menteeBase, {
    ...mentorsList[0],
    yearsOfExperience: 10.0,
  });
  assert(senioritySweetSpot > 0.98, `Gaussian seniority peaks near mu=3.5 (${senioritySweetSpot.toFixed(3)})`);
  assert(senioritySweetSpot > seniorityDistant, "Gaussian seniority diminishes for large gap");

  const newMentorRating = calculateBayesianRating(5.0, 1, 4.0, 3.0);
  const veteranMentorRating = calculateBayesianRating(4.9, 50, 4.0, 3.0);
  assert(veteranMentorRating > newMentorRating, "Bayesian shrinkage prevents single 5-star review from dominating");

  const newMentorReliability = calculateReliabilityScore({
    ...mentorsList[0],
    reliabilityStats: { requestsReceived: 0, requestsAnswered: 0 },
  });
  const reliableMentor = calculateReliabilityScore({
    ...mentorsList[0],
    reliabilityStats: { requestsReceived: 10, requestsAnswered: 10, sessionsScheduled: 10, sessionsCompleted: 10 },
  });
  assert(newMentorReliability >= 0.8, "New mentors receive fair smoothed baseline");
  assert(reliableMentor > newMentorReliability, "Highly responsive mentor scores higher");

  const availComp = calculateAvailabilityCompatibility(
    {
      ...menteeBase,
      availabilitySchedule: [{ dayOfWeek: 6, startTime: "10:00", endTime: "12:00" }],
    },
    {
      ...mentorsList[0],
      availabilitySchedule: [{ dayOfWeek: 6, startTime: "10:30", endTime: "12:30" }],
    }
  );
  assert(availComp.score >= 0.9, "Availability compatibility detects mutual window");

  // ---------------------------------------------------------------------------
  // 5. MMR DIVERSITY RERANKING TESTS
  // ---------------------------------------------------------------------------
  console.log("\nTest Group 5: MMR Diversity Reranking");

  const defaultBreakdown = {
    semantic: 0,
    skillCoverage: 0,
    careerRelevance: 0,
    interestAlignment: 0,
    mentoringCapability: 0,
    seniority: 0,
    availability: 0,
    reliability: 0,
    rating: 0,
  };
  const candidatesToDiversify: RankedCandidate[] = [
    { mentor: { mentorId: "m1", name: "M1", jobTitle: "SWE", yearsOfExperience: 5, skillsCanTeach: [], topicsCanMentor: [], maxMentees: 3, activeMentees: 0, company: "Google", industry: "Technology", skills: ["Go", "Kubernetes"] }, finalScore: 0.95, scoreBreakdown: defaultBreakdown, sharedSkills: [], canTeachSkills: [], compatibleTimes: [], rationaleFacts: [] },
    { mentor: { mentorId: "m2", name: "M2", jobTitle: "SWE", yearsOfExperience: 5, skillsCanTeach: [], topicsCanMentor: [], maxMentees: 3, activeMentees: 0, company: "Google", industry: "Technology", skills: ["Go", "Kubernetes"] }, finalScore: 0.94, scoreBreakdown: defaultBreakdown, sharedSkills: [], canTeachSkills: [], compatibleTimes: [], rationaleFacts: [] },
    { mentor: { mentorId: "m3", name: "M3", jobTitle: "SWE", yearsOfExperience: 5, skillsCanTeach: [], topicsCanMentor: [], maxMentees: 3, activeMentees: 0, company: "Google", industry: "Technology", skills: ["Go", "Kubernetes"] }, finalScore: 0.93, scoreBreakdown: defaultBreakdown, sharedSkills: [], canTeachSkills: [], compatibleTimes: [], rationaleFacts: [] },
    { mentor: { mentorId: "m4", name: "M4", jobTitle: "SWE", yearsOfExperience: 5, skillsCanTeach: [], topicsCanMentor: [], maxMentees: 3, activeMentees: 0, company: "Stripe", industry: "FinTech", skills: ["Go", "Kafka"] }, finalScore: 0.92, scoreBreakdown: defaultBreakdown, sharedSkills: [], canTeachSkills: [], compatibleTimes: [], rationaleFacts: [] },
    { mentor: { mentorId: "m5", name: "M5", jobTitle: "SWE", yearsOfExperience: 5, skillsCanTeach: [], topicsCanMentor: [], maxMentees: 3, activeMentees: 0, company: "Databricks", industry: "Data", skills: ["Python", "Spark"] }, finalScore: 0.90, scoreBreakdown: defaultBreakdown, sharedSkills: [], canTeachSkills: [], compatibleTimes: [], rationaleFacts: [] },
  ];

  const diversified = applyMMRDiversity(candidatesToDiversify, 3, 0.75);
  const selectedCompanies = diversified.map((c) => c.mentor.company);
  assert(selectedCompanies.includes("Stripe") || selectedCompanies.includes("Databricks"), "MMR diversity introduces company variety");
  assert(diversified[0].mentor.mentorId === "m1", "Highest scoring candidate remains ranked #1");

  // ---------------------------------------------------------------------------
  // 6. END-TO-END 4-STAGE RECOMMENDATION ENGINE TEST
  // ---------------------------------------------------------------------------
  console.log("\nTest Group 6: End-to-End Recommendation Engine & Explanations");

  const diverseMentorCorpus: MentorCandidate[] = [
    {
      mentorId: "mentor-sde",
      name: "Aman Sharma",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Stripe",
      jobTitle: "Staff Software Engineer",
      industry: "Financial Technology",
      yearsOfExperience: 6,
      skills: ["Go", "Kubernetes", "Distributed Systems", "Kafka", "PostgreSQL"],
      skillsCanTeach: ["Go", "Kubernetes", "System Design", "Distributed Systems"],
      topicsCanMentor: ["System Design", "Interview Preparation"],
      maxMentees: 4,
      activeMentees: 1,
      availability: "open",
    },
    {
      mentorId: "mentor-pm",
      name: "Rohit Verma",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Microsoft",
      jobTitle: "Senior Product Manager",
      industry: "Technology",
      yearsOfExperience: 7,
      skills: ["Product Strategy", "Roadmapping", "Agile"],
      skillsCanTeach: ["Product Strategy", "Resume Review"],
      topicsCanMentor: ["Product Management"],
      maxMentees: 3,
      activeMentees: 0,
      availability: "open",
    },
    {
      mentorId: "mentor-designer",
      name: "Simran Kaur",
      institutionId: "INST-001",
      isVerified: true,
      verificationStatus: "verified",
      company: "Figma",
      jobTitle: "Senior Product Designer",
      industry: "Design",
      yearsOfExperience: 5,
      skills: ["UI/UX", "Figma", "User Research"],
      skillsCanTeach: ["Portfolio Review", "Figma"],
      topicsCanMentor: ["Design Systems"],
      maxMentees: 2,
      activeMentees: 0,
      availability: "open",
    },
  ];

  const requestA: MenteeGoalInput = {
    studentId: "student-alice",
    institutionId: "INST-001",
    targetRole: "Backend Software Engineer",
    targetIndustry: "Financial Technology",
    careerGoal: "Prepare for product-company SDE interviews and master distributed backend systems",
    skillsToLearn: ["Go", "Kubernetes", "Distributed Systems"],
    knowledgeGaps: ["System Design"],
  };

  const resultA = await recommendMentors(requestA, diverseMentorCorpus, {
    limit: 3,
    embeddingProvider: mockSemanticBasisProvider,
  });
  assert(resultA.recommendations.length > 0, "Produces recommendations for Request A");
  assert(resultA.recommendations[0].mentorId === "mentor-sde", "Ranks Staff SDE #1 for backend SDE goal");
  assert(resultA.recommendations[0].reasons.length > 0, "Generates evidence-based explanations");
  assert(resultA.recommendations[0].finalScore <= 1.0 && resultA.recommendations[0].finalScore >= -1.0, "Final score is non-percentage hybrid score");

  const topRec = resultA.recommendations[0];
  const bd = topRec.scoreBreakdown;
  const expectedComputed =
    weights.semantic * bd.semantic +
    weights.skillCoverage * bd.skillCoverage +
    weights.careerRelevance * bd.careerRelevance +
    weights.interestAlignment * bd.interestAlignment +
    weights.mentoringCapability * bd.mentoringCapability +
    weights.seniority * bd.seniority +
    weights.availability * bd.availability +
    weights.reliability * bd.reliability +
    weights.rating * bd.rating;
  assert(
    Math.abs(topRec.finalScore - expectedComputed) <= 1e-3,
    `Final score (${topRec.finalScore}) matches weighted breakdown (${expectedComputed.toFixed(4)})`
  );

  const requestB: MenteeGoalInput = {
    studentId: "student-bob",
    institutionId: "INST-001",
    targetRole: "Product Designer",
    targetIndustry: "Design",
    careerGoal: "Build a standout UI/UX portfolio and learn design systems",
    skillsToLearn: ["Figma", "UI/UX", "User Research"],
    knowledgeGaps: ["Portfolio Review"],
  };

  const resultB = await recommendMentors(requestB, diverseMentorCorpus, {
    limit: 3,
    embeddingProvider: mockSemanticBasisProvider,
  });
  assert(resultB.recommendations[0].mentorId === "mentor-designer", "Ranks Designer #1 for Design goal");

  // Backward compatibility test with async matchMentors (gracefully handles ML offline in unit run)
  const legacyMatches = await matchMentors(
    {
      major: "Computer Science",
      targetIndustries: ["Financial Technology"],
      skillsToDevelop: ["Go", "Kubernetes"],
    },
    diverseMentorCorpus.map((m) => ({
      mentorId: m.mentorId,
      name: m.name,
      institutionId: m.institutionId,
      isVerified: m.isVerified,
      verificationStatus: m.verificationStatus,
      company: m.company,
      jobTitle: m.jobTitle,
      industry: m.industry,
      expertiseTags: m.skills,
      activeMentees: m.activeMentees,
      maxMentees: m.maxMentees,
      availability: m.availability,
    }))
  );
  assert(legacyMatches.length > 0, "Existing matchMentors interface works seamlessly");
  assert(legacyMatches[0].mentorId === "mentor-sde", "Legacy interface returns top match");

  const noMatchResult = await recommendMentors(requestA, [], {
    limit: 5,
    embeddingProvider: mockSemanticBasisProvider,
  });
  assert(noMatchResult.recommendations.length === 0, "Clean empty array returned when no mentors available");

  console.log("\n===============================================================================");
  console.log(`TEST RUN COMPLETE: ${passed} PASSED, ${failed} FAILED`);
  console.log("===============================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error("Test execution failed with error:", err);
  process.exit(1);
});
