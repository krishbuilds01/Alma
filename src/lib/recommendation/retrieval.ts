import { MenteeGoalInput, MentorCandidate } from "./types";
import { generateMenteePseudoDocument, generateMentorPseudoDocument } from "./pseudo-doc";
import {
  clearMlSyncCache,
  computeCosineSimilarity,
  formatMlError,
  getMlServiceUrl,
  searchMentorsViaMlService,
  syncMentorsWithMlService,
  validateAndNormalizeEmbedding,
} from "./embedding";
import {
  canonicalSkillOverlap,
  calculateSkillCoverage,
  calculateJaccardSimilarity,
  normalizeSkills,
} from "./taxonomy";

export type EmbeddingProvider = (
  text: string,
  isQuery: boolean
) => Promise<Float32Array> | Float32Array;

export interface RetrievedCandidate {
  mentor: MentorCandidate;
  semanticSimilarity: number;
  skillCoverage: number;
  jaccardSimilarity: number;
  sharedSkills: string[];
  canTeachSkills: string[];
  retrievalScore: number;
}

export interface RetrievalOutput {
  candidates: RetrievedCandidate[];
  mlServiceAvailable: boolean;
}

/**
 * Stage 2: Hybrid Retrieval.
 *
 * Uses the Python FastAPI + BAAI/bge-small-en-v1.5 ONNX service (and SQLite
 * persistent mentor embeddings) to compute raw cosine similarities in [-1, 1]
 * alongside canonical skill overlap and Jaccard coverage.
 */
export async function retrieveCandidates(
  mentee: MenteeGoalInput,
  eligibleMentors: MentorCandidate[],
  poolSize: number = 75,
  options: {
    embeddingProvider?: EmbeddingProvider;
    excludeMentorIds?: string[];
  } = {}
): Promise<RetrievalOutput> {
  if (eligibleMentors.length === 0) {
    return { candidates: [], mlServiceAvailable: true };
  }

  const menteeDoc = generateMenteePseudoDocument(mentee);
  const studentTargetSkills = normalizeSkills([
    ...(mentee.skillsToLearn || []),
    ...(mentee.knowledgeGaps || []),
  ]);
  const studentAllSkills = normalizeSkills([
    ...studentTargetSkills,
    ...(mentee.currentSkills || []),
  ]);

  let mlServiceAvailable = true;
  const similarityByExternalId = new Map<string, number>();

  if (options.embeddingProvider) {
    const queryText = menteeDoc || mentee.careerGoal || mentee.targetRole || "mentorship";
    const menteeEmbedding = validateAndNormalizeEmbedding(
      await options.embeddingProvider(queryText, true)
    );

    for (const mentor of eligibleMentors) {
      let mentorEmbedding: Float32Array;
      if (mentor.capabilityEmbedding && mentor.capabilityEmbedding.length === 384) {
        mentorEmbedding = validateAndNormalizeEmbedding(mentor.capabilityEmbedding);
      } else {
        const mentorDoc = generateMentorPseudoDocument(mentor) || mentor.jobTitle || "mentor";
        mentorEmbedding = validateAndNormalizeEmbedding(
          await options.embeddingProvider(mentorDoc, false)
        );
      }
      similarityByExternalId.set(
        mentor.mentorId,
        computeCosineSimilarity(menteeEmbedding, mentorEmbedding)
      );
    }
  } else {
    try {
      await syncMentorsWithMlService(eligibleMentors);
      const searchParams = {
        query: menteeDoc,
        topK: Math.max(1, Math.min(500, Math.max(poolSize, eligibleMentors.length))),
        institutionId: mentee.institutionId,
        studentId: mentee.studentId,
        excludeMentorIds: options.excludeMentorIds,
        candidateExternalIds: eligibleMentors.map((m) => m.mentorId),
        currentSkills: mentee.currentSkills,
        desiredSkills: studentTargetSkills,
        careerGoals: mentee.careerGoal,
        interests: mentee.interests,
        targetRole: mentee.targetRole,
        targetIndustry: mentee.targetIndustry,
      };
      let searchRes = await searchMentorsViaMlService(searchParams);
      const recordScores = (res: typeof searchRes) => {
        if (!res || !Array.isArray(res.results)) return;
        for (const item of res.results) {
          if (
            item?.external_id &&
            typeof item.similarity_score === "number" &&
            Number.isFinite(item.similarity_score)
          ) {
            similarityByExternalId.set(item.external_id, item.similarity_score);
          }
        }
      };
      recordScores(searchRes);

      // Self-heal only genuinely embeddable mentors missed after a SQLite restart (skip >500 cap or excluded IDs)
      const excludedSet = new Set(options.excludeMentorIds || []);
      const missingMentors =
        eligibleMentors.length <= 500
          ? eligibleMentors.filter(
              (m) =>
                !similarityByExternalId.has(m.mentorId) &&
                m.mentorId !== mentee.studentId &&
                !excludedSet.has(m.mentorId) &&
                Boolean(generateMentorPseudoDocument(m).trim())
            )
          : [];
      if (missingMentors.length > 0) {
        clearMlSyncCache(missingMentors.map((m) => m.mentorId));
        await syncMentorsWithMlService(missingMentors, { force: true });
        searchRes = await searchMentorsViaMlService(searchParams);
        recordScores(searchRes);
      }
    } catch (err) {
      mlServiceAvailable = false;
      clearMlSyncCache();
      console.warn(
        `[Recommendation] FastAPI BGE service unavailable at ${getMlServiceUrl()} (start with 'pnpm dev' or 'pnpm dev:ml'); proceeding with structured skill/profile signals only: ${formatMlError(err)}`
      );
    }
  }

  const scoredCandidates: RetrievedCandidate[] = eligibleMentors.map((mentor) => {
    const semanticSimilarity = similarityByExternalId.get(mentor.mentorId) ?? 0.0;

    const mentorSkills = normalizeSkills([
      ...(mentor.skills || []),
      ...(mentor.expertiseTags || []),
    ]);
    const mentorCanTeach = normalizeSkills(
      mentor.skillsCanTeach && mentor.skillsCanTeach.length > 0
        ? mentor.skillsCanTeach
        : mentorSkills
    );

    const sharedSkills = canonicalSkillOverlap(studentAllSkills, mentorSkills);
    const canTeachSkills = canonicalSkillOverlap(studentTargetSkills, mentorCanTeach);

    const skillCoverage =
      studentTargetSkills.length > 0
        ? calculateSkillCoverage(studentTargetSkills, mentorCanTeach)
        : calculateSkillCoverage(studentAllSkills, mentorSkills);

    const jaccardSim = calculateJaccardSimilarity(studentAllSkills, mentorSkills);

    const retrievalScore =
      studentTargetSkills.length > 0
        ? 0.65 * semanticSimilarity + 0.35 * skillCoverage
        : 0.75 * semanticSimilarity + 0.25 * jaccardSim;

    return {
      mentor,
      semanticSimilarity,
      skillCoverage,
      jaccardSimilarity: jaccardSim,
      sharedSkills,
      canTeachSkills,
      retrievalScore,
    };
  });

  scoredCandidates.sort((a, b) => b.retrievalScore - a.retrievalScore);
  return {
    candidates: scoredCandidates.slice(0, poolSize),
    mlServiceAvailable,
  };
}
