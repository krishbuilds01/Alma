import { MenteeGoalInput, MentorCandidate } from "./types";
import { normalizeSkills } from "./taxonomy";

const PLACEHOLDER_VALUES = new Set([
  "",
  "n/a",
  "na",
  "none",
  "null",
  "undefined",
  "-",
  "unknown",
  "independent",
]);

function cleanValue(value?: string | null): string {
  if (!value) return "";
  const cleaned = value.trim().replace(/\s+/g, " ");
  if (PLACEHOLDER_VALUES.has(cleaned.toLowerCase())) {
    return "";
  }
  return cleaned;
}

function cleanUniqueList(items?: string[]): string[] {
  if (!items || !Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const cleaned = cleanValue(item);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

/**
 * Generates a structured query representation from non-empty student fields.
 * Does not inject synthetic placeholder defaults when fields are absent.
 */
export function generateMenteePseudoDocument(goal: MenteeGoalInput): string {
  const blocks: string[] = [];

  if (goal.rawQuery && cleanValue(goal.rawQuery)) {
    blocks.push(cleanValue(goal.rawQuery));
  }

  const desiredSkills = normalizeSkills([
    ...(goal.skillsToLearn || []),
    ...(goal.knowledgeGaps || []),
  ]);
  if (desiredSkills.length > 0) {
    blocks.push(`Skills to learn:\n${desiredSkills.join(", ")}.`);
  }

  const currentSkills = normalizeSkills(goal.currentSkills);
  if (currentSkills.length > 0) {
    blocks.push(`Current skills:\n${currentSkills.join(", ")}.`);
  }

  const interests = cleanUniqueList(goal.interests);
  if (interests.length > 0) {
    blocks.push(`Interests:\n${interests.join(", ")}.`);
  }

  const careerParts = [
    cleanValue(goal.targetRole),
    cleanValue(goal.targetIndustry),
    cleanValue(goal.careerGoal),
    cleanValue(goal.problemDescription),
  ].filter(Boolean);
  if (careerParts.length > 0) {
    blocks.push(`Career goals and requirements:\n${careerParts.join(". ")}.`);
  }

  const dept = cleanValue(goal.department);
  if (dept) {
    blocks.push(`Department:\n${dept}.`);
  }

  if (goal.graduationYear) {
    blocks.push(`Graduation year:\n${goal.graduationYear}.`);
  }

  return blocks.join("\n\n").trim();
}

/**
 * Generates a consistent structured text representation of an alumni mentor profile.
 * Intentionally excludes mentor name and personal contact details, and omits empty fields.
 */
export function generateMentorPseudoDocument(mentor: MentorCandidate): string {
  const blocks: string[] = [];

  const skills = normalizeSkills([
    ...(mentor.skills || []),
    ...(mentor.skillsCanTeach || []),
    ...(mentor.expertiseTags || []),
  ]);
  if (skills.length > 0) {
    blocks.push(`Mentor skills:\n${skills.join(", ")}.`);
  }

  const interests = cleanUniqueList([
    ...(mentor.interests || []),
    ...(mentor.topicsCanMentor || []),
    ...(mentor.expertiseTags || []),
  ]);
  if (interests.length > 0) {
    blocks.push(`Interests:\n${interests.join(", ")}.`);
  }

  const careerParts: string[] = [];
  const jobTitle = cleanValue(mentor.jobTitle);
  const company = cleanValue(mentor.company);
  const industry = cleanValue(mentor.industry);
  const roleParts: string[] = [];
  if (jobTitle && jobTitle.toLowerCase() !== "mentor") {
    roleParts.push(jobTitle);
  }
  if (company) {
    roleParts.push(roleParts.length > 0 ? `at ${company}` : company);
  }
  if (industry) {
    roleParts.push(roleParts.length > 0 ? `in ${industry}` : industry);
  }
  if (roleParts.length > 0) {
    careerParts.push(roleParts.join(" "));
  }

  const careerGoals = cleanValue(mentor.careerGoals);
  if (careerGoals) careerParts.push(careerGoals);
  const headline = cleanValue(mentor.headline);
  if (headline && !careerParts.some((p) => p.toLowerCase() === headline.toLowerCase())) {
    careerParts.push(headline);
  }
  const bio = cleanValue(mentor.bio);
  if (bio && !careerParts.some((p) => p.toLowerCase() === bio.toLowerCase())) {
    careerParts.push(bio);
  }
  const mentoringExp = cleanValue(mentor.mentoringExperience);
  if (mentoringExp) {
    careerParts.push(mentoringExp);
  }

  if (careerParts.length > 0) {
    blocks.push(
      `Career experience and goals:\n${careerParts.map((p) => p.replace(/\.+$/, "")).join(". ")}.`
    );
  }

  const dept = cleanValue(mentor.department);
  if (dept) {
    blocks.push(`Department:\n${dept}.`);
  }

  if (mentor.graduationYear) {
    blocks.push(`Graduation year:\n${mentor.graduationYear}.`);
  }

  return blocks.join("\n\n").trim();
}
