import { canonicalSkillOverlap, normalizeSkills } from "@/lib/recommendation/taxonomy";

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
 * Profile fields come from user-edited documents, so at runtime they can
 * contain blanks, duplicates, or non-string values even though the types
 * say otherwise. Clean them once here instead of trusting every caller.
 */
function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function cleanStringList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];

  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const value of values) {
    const entry = cleanString(value);
    if (!entry) continue;
    const key = entry.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(entry);
  }
  return cleaned;
}

/**
 * Lowercases an industry name and reduces punctuation to single spaces,
 * so "Information-Technology", "information  technology" and
 * "Information Technology" all compare as the same phrase.
 */
function normalizeIndustry(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Whole-phrase containment only. The previous substring check treated
 * "IT" as a match for "Digital" and "Finance" as a match for any target
 * industry that merely contained those letters, which inflated scores
 * for unrelated mentors. Padding both sides with spaces keeps genuine
 * phrase matches ("Technology" inside "Information Technology") while
 * rejecting matches that start or end in the middle of a word.
 */
function industryMatches(targetIndustry: string, mentorIndustry: string): boolean {
  const target = normalizeIndustry(targetIndustry);
  const mentor = normalizeIndustry(mentorIndustry);
  if (!target || !mentor) return false;
  if (target === mentor) return true;
  return ` ${target} `.includes(` ${mentor} `) || ` ${mentor} `.includes(` ${target} `);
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
  const rawAlumniIndustry = cleanString(alumni?.industry).replace(/\s+/g, " ");
  const targetIndustries = cleanStringList(student?.targetIndustries);

  const isDirectIndustryMatch = targetIndustries.some((industry) =>
    industryMatches(industry, rawAlumniIndustry)
  );

  // Dedupe before scoring: listing the same skill under both "skills" and
  // "skillsToDevelop" (or twice in one list) used to grow the denominator
  // and silently shrink the skill part of the score.
  const studentSkills = cleanStringList([
    ...cleanStringList(student?.skillsToDevelop),
    ...cleanStringList(student?.skills),
  ]);
  const mentorSkills = cleanStringList(alumni?.expertiseTags);
  const matchedSkills = cleanStringList(canonicalSkillOverlap(studentSkills, mentorSkills));
  // Count distinct canonical skills, so synonyms such as "JS" and
  // "JavaScript" are one skill in the denominator, matching how
  // matchedSkills is counted in the numerator.
  const uniqueStudentSkillCount = normalizeSkills(studentSkills).length;

  let score = 0.25;
  if (isDirectIndustryMatch) {
    score += 0.35;
  } else if (rawAlumniIndustry) {
    score += 0.15;
  }

  if (uniqueStudentSkillCount > 0 && matchedSkills.length > 0) {
    score += Math.min(0.4, (matchedSkills.length / uniqueStudentSkillCount) * 0.4);
  }

  const finalScore = Number(Math.min(1.0, Math.max(0.0, score)).toFixed(4));
  const reasons: string[] = [];

  if (matchedSkills.length > 0) {
    reasons.push(`Shared skills: ${matchedSkills.slice(0, 3).join(", ")}`);
  }
  const jobTitle = cleanString(alumni?.jobTitle).replace(/\s+/g, " ");
  if (isDirectIndustryMatch && rawAlumniIndustry) {
    reasons.push(`Industry alignment in ${rawAlumniIndustry}`);
  } else if (jobTitle) {
    reasons.push(`Experience as ${jobTitle}`);
  }

  const rationale = reasons[0] || "Verified alumni mentor";
  return {
    score: finalScore,
    rationale,
    matchedSkills,
    reasons,
  };
}
