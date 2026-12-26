import test from "node:test";
import assert from "node:assert/strict";
import { calculateMatchScore } from "../src/lib/matching";

/**
 * Regression tests for the synchronous fallback matcher.
 *
 * Scoring contract (unchanged): base 0.25, +0.35 for a direct industry
 * match (or +0.15 when the mentor simply has an industry listed), and
 * up to +0.40 scaled by the share of the student's skills the mentor
 * covers. The bugs fixed alongside these tests were in how matches
 * were detected, not in these weights.
 */

test("empty profiles keep the base score and fallback rationale", () => {
  const result = calculateMatchScore({}, {});
  assert.equal(result.score, 0.25);
  assert.equal(result.rationale, "Verified alumni mentor");
  assert.deepEqual(result.matchedSkills, []);
  assert.deepEqual(result.reasons, []);
});

test("exact industry match adds the direct-match bonus", () => {
  const result = calculateMatchScore(
    { targetIndustries: ["Finance"] },
    { industry: "finance" }
  );
  assert.equal(result.score, 0.6);
  assert.equal(result.rationale, "Industry alignment in finance");
});

test("unrelated listed industry adds only the smaller bonus", () => {
  const result = calculateMatchScore(
    { targetIndustries: ["Finance"] },
    { industry: "Healthcare", jobTitle: "Product Manager" }
  );
  assert.equal(result.score, 0.4);
  assert.equal(result.rationale, "Experience as Product Manager");
});

test("industry matching is whole-phrase, not substring", () => {
  // Regression: "IT" used to match inside "Digital", and "Finance"
  // inside any longer word containing those letters, inflating the
  // score of unrelated mentors to the direct-match level.
  const digital = calculateMatchScore(
    { targetIndustries: ["Digital Marketing"] },
    { industry: "IT" }
  );
  assert.equal(digital.score, 0.4);

  const financial = calculateMatchScore(
    { targetIndustries: ["Financial Services"] },
    { industry: "Finance" }
  );
  assert.equal(financial.score, 0.4);
});

test("genuine phrase containment still counts as a direct match", () => {
  const result = calculateMatchScore(
    { targetIndustries: ["Information Technology"] },
    { industry: "Technology" }
  );
  assert.equal(result.score, 0.6);
});

test("industry punctuation and spacing differences are ignored", () => {
  const result = calculateMatchScore(
    { targetIndustries: ["information-technology"] },
    { industry: "  Information   Technology " }
  );
  assert.equal(result.score, 0.6);
  assert.equal(result.rationale, "Industry alignment in Information Technology");
});

test("skill synonyms match through the canonical taxonomy", () => {
  const result = calculateMatchScore(
    { skills: ["React", "TypeScript"] },
    { expertiseTags: ["ReactJS", "TS"] }
  );
  assert.equal(result.score, 0.65);
  assert.deepEqual(result.matchedSkills, ["React", "TypeScript"]);
  assert.equal(result.rationale, "Shared skills: React, TypeScript");
});

test("duplicate and synonym skills do not dilute the skill score", () => {
  // Regression: "JS" and "JavaScript" were counted as two student
  // skills in the denominator but only one matched skill in the
  // numerator, shrinking the skill bonus for the same profile.
  const result = calculateMatchScore(
    { skillsToDevelop: ["JS", "JavaScript"], skills: ["React", "react"] },
    { expertiseTags: ["JavaScript"] }
  );
  // Two distinct skills wanted, one covered: 0.25 + 0.4 * 1/2.
  assert.equal(result.score, 0.45);
  assert.deepEqual(result.matchedSkills, ["JavaScript"]);
});

test("partial skill coverage scales the bonus", () => {
  const result = calculateMatchScore(
    {
      targetIndustries: ["Finance"],
      skills: ["React", "Python", "Java", "Rust"],
    },
    { industry: "Finance", expertiseTags: ["Python"] }
  );
  // 0.25 base + 0.35 industry + 0.4 * 1/4 skills.
  assert.equal(result.score, 0.7);
});

test("perfect industry and skill match caps at 1", () => {
  const result = calculateMatchScore(
    { targetIndustries: ["Finance"], skills: ["React", "Python"] },
    { industry: "Finance", expertiseTags: ["React", "Python", "Java"] }
  );
  assert.equal(result.score, 1);
});

test("shared-skills rationale lists at most three skills", () => {
  const skills = ["React", "TypeScript", "Python", "Java", "Rust"];
  const result = calculateMatchScore({ skills }, { expertiseTags: skills });
  assert.equal(result.matchedSkills?.length, 5);
  assert.equal(result.rationale, "Shared skills: React, TypeScript, Python");
});

test("whitespace-only fields are treated as missing", () => {
  const result = calculateMatchScore(
    { targetIndustries: ["   "], skills: ["", "  "] },
    { industry: " ", expertiseTags: [""], jobTitle: "   " }
  );
  assert.equal(result.score, 0.25);
  assert.equal(result.rationale, "Verified alumni mentor");
  assert.deepEqual(result.reasons, []);
});

test("job title is trimmed in the rationale", () => {
  const result = calculateMatchScore({}, { jobTitle: "  Senior Engineer  " });
  assert.equal(result.rationale, "Experience as Senior Engineer");
});

test("malformed runtime profile values do not throw", () => {
  // Profile documents are user-edited, so non-string entries and
  // non-array fields show up in practice despite the static types.
  const result = calculateMatchScore(
    {
      targetIndustries: [null, 42, " Finance "] as unknown as string[],
      skills: "React" as unknown as string[],
    },
    {
      industry: "finance",
      expertiseTags: [null, undefined] as unknown as string[],
    }
  );
  assert.equal(result.score, 0.6);
  assert.deepEqual(result.matchedSkills, []);
});

test("score always stays within [0, 1]", () => {
  const cases = [
    calculateMatchScore({}, {}),
    calculateMatchScore(
      { targetIndustries: ["Finance"], skills: ["React"] },
      { industry: "Finance", expertiseTags: ["React"] }
    ),
    calculateMatchScore(
      { skills: ["React", "Python", "Java"] },
      { expertiseTags: ["Rust", "Go", "Swift", "Kotlin", "PHP"] }
    ),
  ];
  for (const result of cases) {
    assert.ok(result.score >= 0 && result.score <= 1, `score ${result.score} out of range`);
  }
});
