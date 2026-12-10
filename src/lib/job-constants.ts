export const JOB_DOMAINS = [
  "Full Stack",
  "AI / ML",
  "Cloud & DevOps",
  "Backend",
  "Frontend",
  "Data Science",
  "Mobile",
  "Cybersecurity",
  "Product & Design",
  "Other",
] as const;

export const JOB_TYPES = [
  "Full-time",
  "Internship",
  "Part-time",
  "Contract",
] as const;

export const WORK_MODES = ["Remote", "Hybrid", "On-site"] as const;

export const EXPERIENCE_LEVELS = [
  "Entry / New Grad",
  "Intern / Student",
  "Mid-Level (1–3 yrs)",
  "Senior (3+ yrs)",
] as const;

export type JobDomain = (typeof JOB_DOMAINS)[number];
export type JobType = (typeof JOB_TYPES)[number];
export type WorkMode = (typeof WORK_MODES)[number];
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];
