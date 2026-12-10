import { redirect } from "next/navigation";
import { connectDB } from "@/lib/db";
import {
  User as UserModel,
  StudentProfile as StudentProfileModel,
  MentorshipRequest as MentorshipRequestModel,
} from "@/lib/models";
import { matchMentors, type MentorProfileMatchInput } from "@/lib/utils/matching";
import { isMlCircuitOpen } from "@/lib/recommendation/embedding";
import { type Mentor } from "./_components/mentor-card";
import { StudentMentorsDirectory } from "./_components/student-mentors-directory";
import {
  getBaseMentorDirectory,
  getMentorDirectoryVersion,
  verifySessionUser,
} from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";

const SCORED_DIRECTORY_CACHE_TTL_MS = 30_000;
const MAX_SCORED_DIRECTORY_CACHE_ENTRIES = 200;

interface ScoredDirectoryCacheEntry {
  mentors: Mentor[];
  expiresAt: number;
}

const globalForScoredMentors = globalThis as typeof globalThis & {
  __almaScoredMentorsCache?: Map<string, ScoredDirectoryCacheEntry>;
};

const scoredMentorsCache =
  globalForScoredMentors.__almaScoredMentorsCache ??
  (globalForScoredMentors.__almaScoredMentorsCache = new Map());

export const metadata = {
  title: "Mentor Discovery & Matching | Alma",
  description: "Discover verified alumni mentors recommended for your career goals.",
};

const DEMO_MENTORS: Mentor[] = [
  {
    id: "seed-mentor-1",
    mentorId: "seed-mentor-1",
    name: "Priya Nair",
    company: "Stripe",
    jobTitle: "Staff Software Engineer",
    industry: "Financial Technology",
    expertiseTags: ["Distributed Systems", "Go", "Kafka", "PostgreSQL", "System Design"],
    capacity: { maxMentees: 5, activeMentees: 2, remainingSpots: 3 },
    matchScore: 0.94,
    matchRationale: "Strong fit for Financial Technology and Distributed Systems goals",
  },
  {
    id: "seed-mentor-2",
    mentorId: "seed-mentor-2",
    name: "Vikram Malhotra",
    company: "Amazon Web Services",
    jobTitle: "Senior Cloud Architect",
    industry: "Cloud Infrastructure",
    expertiseTags: ["Cloud Infrastructure", "Kubernetes", "Docker", "DevOps", "AWS"],
    capacity: { maxMentees: 5, activeMentees: 3, remainingSpots: 2 },
    matchScore: 0.89,
    matchRationale: "Experienced with Kubernetes architecture & cloud transition",
  },
  {
    id: "seed-mentor-3",
    mentorId: "seed-mentor-3",
    name: "Ananya Roy",
    company: "Uber",
    jobTitle: "Principal Engineer",
    industry: "Technology",
    expertiseTags: ["Microservices", "Reliability", "TypeScript", "Next.js", "Go"],
    capacity: { maxMentees: 4, activeMentees: 1, remainingSpots: 3 },
    matchScore: 0.96,
    matchRationale: "Aligned with your Next.js, TypeScript & Microservices pathway",
  },
  {
    id: "seed-mentor-4",
    mentorId: "seed-mentor-4",
    name: "Dr. Aris Thorne",
    company: "Google DeepMind",
    jobTitle: "Staff AI Scientist",
    industry: "Artificial Intelligence",
    expertiseTags: ["Artificial Intelligence", "Machine Learning", "PyTorch", "Generative AI", "NLP"],
    capacity: { maxMentees: 3, activeMentees: 1, remainingSpots: 2 },
    matchScore: 0.92,
    matchRationale: "Research & applied guidance for Generative AI and ML engineering",
  },
  {
    id: "seed-mentor-5",
    mentorId: "seed-mentor-5",
    name: "Sarah Chen",
    company: "Figma",
    jobTitle: "Group Product Manager",
    industry: "Product Management",
    expertiseTags: ["Product Management", "Product Strategy", "User Research", "Agile Roadmap"],
    capacity: { maxMentees: 4, activeMentees: 2, remainingSpots: 2 },
    matchScore: 0.86,
    matchRationale: "Industry expertise in tech product discovery and roadmap execution",
  },
  {
    id: "seed-mentor-6",
    mentorId: "seed-mentor-6",
    name: "Marcus Rivera",
    company: "Airbnb",
    jobTitle: "Staff Product Designer",
    industry: "Design",
    expertiseTags: ["UI/UX Design", "Design Systems", "Figma", "User Experience", "Interaction Design"],
    capacity: { maxMentees: 4, activeMentees: 1, remainingSpots: 3 },
    matchScore: 0.88,
    matchRationale: "Portfolio reviews and design systems guidance from design leader",
  },
  {
    id: "seed-mentor-7",
    mentorId: "seed-mentor-7",
    name: "Maya Patel",
    company: "CrowdStrike",
    jobTitle: "Lead Security Architect",
    industry: "Cybersecurity",
    expertiseTags: ["Cybersecurity", "Cloud Security", "Threat Modeling", "Zero Trust", "Penetration Testing"],
    capacity: { maxMentees: 5, activeMentees: 2, remainingSpots: 3 },
    matchScore: 0.87,
    matchRationale: "Direct mentorship for Cloud Security & InfoSec career pathways",
  },
  {
    id: "seed-mentor-8",
    mentorId: "seed-mentor-8",
    name: "Kabir Mehta",
    company: "Netflix",
    jobTitle: "Principal Data Scientist",
    industry: "Data Science",
    expertiseTags: ["Data Science", "Recommendation Systems", "Python", "SQL", "Big Data"],
    capacity: { maxMentees: 4, activeMentees: 2, remainingSpots: 2 },
    matchScore: 0.91,
    matchRationale: "Strong technical alignment with Data Science and Big Data stacks",
  },
];

interface StudentUserDoc {
  name?: string;
  institutionId?: string;
  studentProfile?: {
    targetIndustries?: string[];
    skillsToDevelop?: string[];
    skills?: string[];
    major?: string;
    department?: string;
    graduationYear?: number;
    targetJobRole?: string;
    careerGoals?: string;
    bio?: string;
    knowledgeGaps?: string[];
  };
}

export default async function StudentMentorsPage() {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fmentors");
  }

  await connectDB();

  const studentUserId = session.userId;
  const studentInstitutionId = session.institutionId || "INST-001";
  let studentUser: StudentUserDoc | null = null;
  let studentProfile: {
    targetIndustries?: string[];
    skillsToDevelop?: string[];
    skills?: string[];
    major?: string;
    department?: string;
    graduationYear?: number;
    targetJobRole?: string;
    careerGoals?: string;
    bio?: string;
    knowledgeGaps?: string[];
  } | null = null;

  const [fetchedUser, fetchedProfile, pendingRequests, baseMentors] = await Promise.all([
    studentUserId
      ? (UserModel.findById(studentUserId)
          .select("name institutionId studentProfile")
          .lean() as Promise<StudentUserDoc | null>)
      : Promise.resolve(null),
    studentUserId
      ? (StudentProfileModel.findOne({ userId: studentUserId }).lean() as Promise<{
          targetIndustries?: string[];
          skillsToDevelop?: string[];
          skills?: string[];
          major?: string;
          department?: string;
          graduationYear?: number;
          targetJobRole?: string;
          careerGoals?: string;
          bio?: string;
          knowledgeGaps?: string[];
        } | null>)
      : Promise.resolve(null),
    studentUserId
      ? MentorshipRequestModel.find({ studentId: studentUserId, status: "pending" })
          .select("mentorId")
          .lean()
      : Promise.resolve([]),
    getBaseMentorDirectory(studentInstitutionId),
  ]);

  studentUser = fetchedUser;
  studentProfile = fetchedProfile;
  const resolvedInstitutionId =
    studentUser?.institutionId || studentInstitutionId || "INST-001";

  const embeddedProfile = (studentUser?.studentProfile || {}) as Record<string, unknown>;

  const studentTargets: string[] =
    studentProfile?.targetIndustries && studentProfile.targetIndustries.length > 0
      ? studentProfile.targetIndustries
      : (embeddedProfile.targetIndustries as string[])?.length
      ? (embeddedProfile.targetIndustries as string[])
      : ["Technology", "FinTech", "Design"];

  const studentSkills: string[] =
    studentProfile?.skillsToDevelop && studentProfile.skillsToDevelop.length > 0
      ? studentProfile.skillsToDevelop
      : studentProfile?.skills && studentProfile.skills.length > 0
      ? studentProfile.skills
      : (embeddedProfile.skillsToDevelop as string[])?.length
      ? (embeddedProfile.skillsToDevelop as string[])
      : (embeddedProfile.skills as string[])?.length
      ? (embeddedProfile.skills as string[])
      : ["TypeScript", "Next.js", "System Design", "Product Strategy"];

  const studentAllSkills: string[] = [
    ...(studentProfile?.skillsToDevelop || []),
    ...(studentProfile?.skills || []),
    ...((embeddedProfile.skillsToDevelop as string[]) || []),
    ...((embeddedProfile.skills as string[]) || []),
  ];

  const pendingMentorIds = new Set(pendingRequests.map((r) => String(r.mentorId)));

  const eligibleBaseMentors = studentUserId
    ? baseMentors.filter((m) => m.mentorId !== studentUserId)
    : baseMentors;

  const studentMatchInput = {
    studentId: studentUserId || "student-discovery",
    institutionId: resolvedInstitutionId,
    skills: studentAllSkills,
    skillsToDevelop: studentSkills,
    targetIndustries: studentTargets,
    major: studentProfile?.major || (embeddedProfile.major as string) || undefined,
    department: studentProfile?.department || (embeddedProfile.department as string) || undefined,
    graduationYear:
      studentProfile?.graduationYear || (embeddedProfile.graduationYear as number) || undefined,
    targetRole:
      studentProfile?.targetJobRole || (embeddedProfile.targetJobRole as string) || undefined,
    careerGoals:
      studentProfile?.careerGoals || (embeddedProfile.careerGoals as string) || undefined,
    bio: studentProfile?.bio || (embeddedProfile.bio as string) || undefined,
    knowledgeGaps:
      studentProfile?.knowledgeGaps || (embeddedProfile.knowledgeGaps as string[]) || [],
  };

  let mentors: Mentor[] = [];

  if (eligibleBaseMentors.length > 0) {
    const dirVersion = getMentorDirectoryVersion();
    const rosterSig = eligibleBaseMentors
      .map((m) => `${m.mentorId}:${m.activeMentees}/${m.maxMentees}:${m.pendingReservations ?? 0}`)
      .join(",");
    const buildCacheKey = (mlHealthy: boolean) =>
      JSON.stringify([
        dirVersion,
        mlHealthy,
        studentMatchInput.studentId,
        studentMatchInput.institutionId,
        studentMatchInput.department || "",
        studentMatchInput.targetRole || "",
        studentMatchInput.careerGoals || "",
        studentSkills.join("|"),
        studentAllSkills.join("|"),
        studentTargets.join("|"),
        rosterSig,
      ]);
    const scoredCacheKey = buildCacheKey(!isMlCircuitOpen());

    const cachedScored = scoredMentorsCache.get(scoredCacheKey);
    let baseScoredMentors: Mentor[];
    if (cachedScored && cachedScored.expiresAt > Date.now()) {
      baseScoredMentors = cachedScored.mentors;
    } else {
      const matchInputs: MentorProfileMatchInput[] = eligibleBaseMentors.map((alumni) => ({
        mentorId: alumni.mentorId,
        name: alumni.name || "Alumni Mentor",
        institutionId: alumni.institutionId || resolvedInstitutionId,
        isVerified: true,
        verificationStatus: "verified",
        company: alumni.company,
        jobTitle: alumni.jobTitle,
        industry: alumni.industry,
        expertiseTags: alumni.expertiseTags || [],
        skills: (alumni.skills as MentorProfileMatchInput["skills"]) || [],
        skillsCanTeach: alumni.skillsCanTeach,
        topicsCanMentor: alumni.topicsCanMentor,
        bio: alumni.bio,
        headline: alumni.headline,
        department: alumni.department,
        graduationYear: alumni.graduationYear,
        yearsOfExperience: alumni.yearsOfExperience,
        availabilitySchedule: alumni.availabilitySchedule,
        reliabilityStats: alumni.reliabilityStats,
        maxMentees: alumni.maxMentees ?? 1,
        activeMentees: alumni.activeMentees ?? 0,
        pendingReservations: alumni.pendingReservations ?? 0,
        availability: "open",
      }));

      const scored = await matchMentors(studentMatchInput, matchInputs);
      const avatarByMentorId = new Map(
        eligibleBaseMentors.map((a) => [a.mentorId, a.avatarUrl])
      );
      baseScoredMentors = scored.map((m) => ({
        id: m.mentorId,
        mentorId: m.mentorId,
        name: m.name || "Alumni Mentor",
        avatarUrl: avatarByMentorId.get(m.mentorId),
        company: m.company || "Independent",
        jobTitle: m.jobTitle || "Mentor",
        industry: m.industry || "Technology",
        expertiseTags: m.expertiseTags || [],
        capacity: {
          maxMentees: m.maxMentees,
          activeMentees: m.activeMentees,
          remainingSpots: m.remainingSpots,
        },
        matchScore: m.score,
        matchRationale: m.rationale,
      }));

      if (scoredMentorsCache.size >= MAX_SCORED_DIRECTORY_CACHE_ENTRIES) {
        const oldestKey = scoredMentorsCache.keys().next().value;
        if (oldestKey) scoredMentorsCache.delete(oldestKey);
      }
      const postCallCacheKey = buildCacheKey(!isMlCircuitOpen());
      scoredMentorsCache.set(postCallCacheKey, {
        mentors: baseScoredMentors,
        expiresAt: Date.now() + SCORED_DIRECTORY_CACHE_TTL_MS,
      });
    }

    mentors = baseScoredMentors.map((m) => ({
      ...m,
      hasPendingRequest: pendingMentorIds.has(m.mentorId),
    }));
  }

  if (mentors.length === 0) {
    const demoInputs: MentorProfileMatchInput[] = DEMO_MENTORS.map((m) => ({
      mentorId: m.mentorId,
      name: m.name,
      institutionId: resolvedInstitutionId,
      company: m.company,
      jobTitle: m.jobTitle,
      industry: m.industry,
      expertiseTags: m.expertiseTags,
      maxMentees: m.capacity?.maxMentees ?? 5,
      activeMentees: m.capacity?.activeMentees ?? 0,
      availability: "open",
    }));
    const scoredDemos = await matchMentors(studentMatchInput, demoInputs);
    const scoredDemoMap = new Map(scoredDemos.map((s) => [s.mentorId, s]));

    mentors = DEMO_MENTORS.map((m) => {
      const scored = scoredDemoMap.get(m.mentorId);
      return {
        ...m,
        matchScore: scored ? scored.score : m.matchScore,
        matchRationale: scored?.rationale || m.matchRationale,
        hasPendingRequest: pendingMentorIds.has(m.mentorId),
      };
    });
  }

  mentors.sort((a, b) => b.matchScore - a.matchScore);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="uppercase tracking-widest text-[10px] font-semibold text-primary-600 font-mono">
            VERIFIED ALUMNI DIRECTORY
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold font-serif text-stone-900 mt-1">
            Discover Mentors
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 mt-1">
            Find trusted alumni who align with your goals, interests, and career trajectory. Every recommendation is explainable with visible capacity limits.
          </p>
        </div>
      </div>

      {/* Interactive Directory with Search, Filter & Modals */}
      <StudentMentorsDirectory
        initialMentors={mentors}
        studentFocusIndustry={studentTargets[0]}
        studentSkills={studentSkills}
      />
    </div>
  );
}
