import {
  serializeStudentProjects,
  serializeStudentExperience,
  serializeCodingProfiles,
  serializeSocialLinks,
  serializeOtherLinks,
} from "@/lib/utils/profile-serialization";

export interface StudentCareerProfileViewData {
  studentId: string;
  name: string;
  avatarUrl?: string;
  bannerUrl?: string;
  bio?: string;
  major?: string;
  graduationYear?: number;
  cgpa?: number;
  totalPoints: number;
  skills: string[];
  projects: Array<{
    title: string;
    description?: string;
    liveLink?: string;
    githubLink?: string;
    techStack: string[];
  }>;
  experience: Array<{
    role: string;
    company: string;
    startDate?: string | Date;
    endDate?: string | Date;
    current?: boolean;
    description?: string;
  }>;
  targetIndustries?: string[];
  skillsToDevelop?: string[];
  codingProfiles?: Array<{
    platform: string;
    username?: string;
    url?: string;
    synced?: boolean;
  }>;
  socialLinks?: Array<{
    platform: string;
    url: string;
  }>;
  otherLinks?: Array<{
    title: string;
    url: string;
  }>;
}

export interface MentorPublicProfileViewData {
  mentorId: string;
  name: string;
  avatarUrl?: string;
  bannerUrl?: string;
  headline?: string;
  company: string;
  jobTitle: string;
  industry: string;
  department?: string;
  graduationYear?: number;
  bio?: string;
  availability: "open" | "waitlist";
  expertiseTags: string[];
  skills: Array<{ name: string; endorsements: number }>;
  mentorshipAreas: Array<{ title: string; description?: string; icon?: string }>;
  experience: Array<{
    role: string;
    company: string;
    type?: string;
    location?: string;
    startDate?: string | Date;
    endDate?: string | Date;
    bullets?: string[];
    skills?: string[];
  }>;
  featuredWork: Array<{
    title: string;
    description?: string;
    thumbnailUrl?: string;
    tags?: string[];
    link?: string;
  }>;
  capacity?: {
    maxMentees: number;
    activeMentees: number;
    remainingSpots: number;
    status: string;
    acceptingRequests: boolean;
  };
  totalMentees?: number;
  sessionsCompleted?: number;
}

export function mapStudentProfileViewData({
  studentId,
  name,
  standalone,
  embedded,
}: {
  studentId: string;
  name?: string | null;
  standalone?: Record<string, unknown> | null;
  embedded?: Record<string, unknown> | null;
}): StudentCareerProfileViewData {
  const emb = embedded || {};
  const st = standalone || {};

  return {
    studentId,
    name: name || "Student Mentee",
    avatarUrl: (st.avatarUrl as string) || (emb.avatarUrl as string | undefined),
    bannerUrl: (st.bannerUrl as string) || (emb.bannerUrl as string | undefined),
    bio: (st.bio as string) ?? (emb.bio as string) ?? "",
    major: (st.major as string) ?? (emb.major as string) ?? "Computer Science",
    graduationYear:
      (st.graduationYear as number) ??
      (emb.graduationYear as number) ??
      new Date().getFullYear() + 2,
    cgpa: (st.cgpa as number) ?? (emb.cgpa as number) ?? undefined,
    totalPoints: (st.totalPoints as number) ?? (emb.totalPoints as number) ?? 0,
    skills: (st.skills as string[]) || (emb.skills as string[]) || [],
    projects: serializeStudentProjects(
      (st.projects as unknown[]) || (emb.projects as unknown[]) || []
    ),
    experience: serializeStudentExperience(
      (st.experience as unknown[]) || (emb.experience as unknown[]) || []
    ),
    targetIndustries:
      (st.targetIndustries as string[]) || (emb.targetIndustries as string[]) || [],
    skillsToDevelop:
      (st.skillsToDevelop as string[]) || (emb.skillsToDevelop as string[]) || [],
    codingProfiles: serializeCodingProfiles(
      (st.codingProfiles as unknown[]) || (emb.codingProfiles as unknown[]) || []
    ),
    socialLinks: serializeSocialLinks(
      (st.socialLinks as unknown[]) || (emb.socialLinks as unknown[]) || []
    ),
    otherLinks: serializeOtherLinks(
      (st.otherLinks as unknown[]) || (emb.otherLinks as unknown[]) || []
    ),
  };
}

export function mapMentorProfileViewData({
  mentorId,
  name,
  standalone,
  embedded,
  capacityDoc,
  impactStats,
}: {
  mentorId: string;
  name?: string | null;
  standalone?: Record<string, unknown> | null;
  embedded?: Record<string, unknown> | null;
  capacityDoc?: {
    maxMentees?: number;
    activeMentees?: number;
    status?: string;
    acceptingRequests?: boolean;
  } | null;
  impactStats: {
    totalMentees: number;
    sessionsCompleted: number;
  };
}): MentorPublicProfileViewData {
  const st = standalone || {};
  const emb = embedded || {};

  const maxMentees = capacityDoc?.maxMentees ?? (st.totalMentees as number) ?? 3;
  const activeMentees = capacityDoc?.activeMentees ?? 0;
  const remainingSpots = Math.max(0, maxMentees - activeMentees);

  const expertiseTags = (st.expertiseTags as string[]) ||
    (emb.expertiseTags as string[]) || ["Software Engineering", "Career Strategy"];

  interface RawSkill {
    name?: string;
    endorsements?: number;
  }
  const rawSkills = (st.skills as RawSkill[]) || (emb.skills as RawSkill[]) || [];
  const skills =
    rawSkills.length > 0
      ? rawSkills.map((s) => ({
          name: String(s.name || ""),
          endorsements: Number(s.endorsements || 1),
        }))
      : expertiseTags.map((tag) => ({ name: tag, endorsements: 5 }));

  interface RawMentorshipArea {
    title?: string;
    description?: string;
    icon?: string;
  }
  const rawAreas =
    (st.mentorshipAreas as RawMentorshipArea[]) ||
    (emb.mentorshipAreas as RawMentorshipArea[]) ||
    [];
  const mentorshipAreas =
    rawAreas.length > 0
      ? rawAreas.map((a) => ({
          title: String(a.title || ""),
          description: a.description ? String(a.description) : undefined,
          icon: a.icon ? String(a.icon) : undefined,
        }))
      : [
          {
            title: "Career Navigation & Industry Transitions",
            description:
              "Guidance on resumes, interview preparation, and negotiating entry-level and junior roles.",
          },
          {
            title: "Technical Mentorship & Code Quality",
            description:
              "Architectural advice, code reviews, and scaling applications to production grade.",
          },
        ];

  interface RawExperience {
    role?: string;
    company?: string;
    type?: string;
    location?: string;
    startDate?: Date | string;
    endDate?: Date | string;
    bullets?: string[];
    skills?: string[];
  }
  const rawExp =
    (st.experience as RawExperience[]) || (emb.experience as RawExperience[]) || [];
  const experience = rawExp.map((exp) => ({
    role: String(exp.role || ""),
    company: String(exp.company || ""),
    type: exp.type ? String(exp.type) : undefined,
    location: exp.location ? String(exp.location) : undefined,
    startDate:
      exp.startDate instanceof Date
        ? exp.startDate.toISOString()
        : exp.startDate
        ? String(exp.startDate)
        : undefined,
    endDate:
      exp.endDate instanceof Date
        ? exp.endDate.toISOString()
        : exp.endDate
        ? String(exp.endDate)
        : undefined,
    bullets: Array.isArray(exp.bullets) ? exp.bullets.map(String) : [],
    skills: Array.isArray(exp.skills) ? exp.skills.map(String) : [],
  }));

  interface RawFeaturedWork {
    title?: string;
    description?: string;
    thumbnailUrl?: string;
    tags?: string[];
    link?: string;
  }
  const rawWork =
    (st.featuredWork as RawFeaturedWork[]) || (emb.featuredWork as RawFeaturedWork[]) || [];
  const featuredWork = rawWork.map((w) => ({
    title: String(w.title || ""),
    description: w.description ? String(w.description) : undefined,
    thumbnailUrl: w.thumbnailUrl ? String(w.thumbnailUrl) : undefined,
    tags: Array.isArray(w.tags) ? w.tags.map(String) : [],
    link: w.link ? String(w.link) : undefined,
  }));

  const jobTitle =
    (st.jobTitle as string) || (emb.jobTitle as string) || "Senior Engineer";
  const company =
    (st.company as string) || (emb.company as string) || "Alumni Organization";
  const industry = (st.industry as string) || (emb.industry as string) || "Technology";

  return {
    mentorId,
    name: name || "Alumni Mentor",
    avatarUrl: (st.avatarUrl as string) || (emb.avatarUrl as string | undefined),
    bannerUrl: (st.bannerUrl as string) || (emb.bannerUrl as string | undefined),
    headline:
      (st.headline as string) || (emb.headline as string) || `${jobTitle} at ${company}`,
    company,
    jobTitle,
    industry,
    department: (st.department as string) || "Computer Science",
    graduationYear: (st.graduationYear as number) || 2020,
    bio:
      (st.bio as string) ||
      (emb.bio as string) ||
      "Dedicated alumni mentor passionate about helping students navigate technical careers, system architecture, and professional growth.",
    availability:
      (st.availability as "open" | "waitlist") ||
      (emb.availability as "open" | "waitlist") ||
      "open",
    expertiseTags,
    skills,
    mentorshipAreas,
    experience,
    featuredWork,
    capacity: {
      maxMentees,
      activeMentees,
      remainingSpots,
      status: capacityDoc?.status || (remainingSpots > 0 ? "available" : "at_capacity"),
      acceptingRequests: capacityDoc?.acceptingRequests ?? remainingSpots > 0,
    },
    totalMentees: impactStats.totalMentees,
    sessionsCompleted: impactStats.sessionsCompleted,
  };
}
