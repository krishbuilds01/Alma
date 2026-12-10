import { canonicalSkillOverlap } from "@/lib/recommendation/taxonomy";

export interface StudentMatchingInput {
  targetIndustries?: string[];
  skillsToDevelop?: string[];
  skills?: string[];
}

export interface AlumniMatchingInput {
  industry?: string;
  expertiseTags?: string[];
  jobTitle?: string;
  company?: string;
}

export interface MatchResult {
  score: number;
  rationale: string;
  matchedSkills?: string[];
  reasons?: string[];
}

/**
 * Lightweight synchronous fallback match helper normalized to [0.0, 1.0].
 * Primary mentor discovery & recommendations should use `matchMentors` / `recommendMentors`
 * backed by BAAI/bge-small-en-v1.5 embeddings.
 */
export function calculateMatchScore(
  student: StudentMatchingInput,
  alumni: AlumniMatchingInput
): MatchResult {
  const rawAlumniIndustry = (alumni.industry || "").trim();
  const targetIndustries = (student.targetIndustries || []).map((i) => i.trim()).filter(Boolean);
  const mentorIndLower = rawAlumniIndustry.toLowerCase();

  const isDirectIndustryMatch = Boolean(
    mentorIndLower &&
      targetIndustries.some((ind) => {
        const low = ind.toLowerCase();
        return low === mentorIndLower || low.includes(mentorIndLower) || mentorIndLower.includes(low);
      })
  );

  const studentSkills = [...(student.skillsToDevelop || []), ...(student.skills || [])];
  const mentorSkills = alumni.expertiseTags || [];
  const matchedSkills = canonicalSkillOverlap(studentSkills, mentorSkills);

  let score = 0.25;
  if (isDirectIndustryMatch) {
    score += 0.35;
  } else if (rawAlumniIndustry) {
    score += 0.15;
  }

  if (studentSkills.length > 0 && matchedSkills.length > 0) {
    score += Math.min(0.4, (matchedSkills.length / Math.max(1, studentSkills.length)) * 0.4);
  }

  const finalScore = Number(Math.min(1.0, Math.max(0.0, score)).toFixed(4));
  const reasons: string[] = [];

  if (matchedSkills.length > 0) {
    reasons.push(`Shared skills: ${matchedSkills.slice(0, 3).join(", ")}`);
  }
  if (isDirectIndustryMatch && rawAlumniIndustry) {
    reasons.push(`Industry alignment in ${rawAlumniIndustry}`);
  } else if (alumni.jobTitle) {
    reasons.push(`Experience as ${alumni.jobTitle}`);
  }

  const rationale = reasons[0] || "Verified alumni mentor";
  return {
    score: finalScore,
    rationale,
    matchedSkills,
    reasons,
  };
}
