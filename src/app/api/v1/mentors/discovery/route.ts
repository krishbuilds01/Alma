import { NextResponse } from "next/server";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { User, StudentProfile, MentorProfile, MentorCapacity } from "@/lib/models";
import { requireAuthenticatedDbUser } from "@/lib/app-tokens";
import { isStudentRole } from "@/lib/token-verify";
import { matchMentors, type MentorProfileMatchInput } from "@/lib/utils/matching";
import { MAX_MENTEES_PER_MENTOR } from "@/lib/config";
import { withRouteLatency } from "@/lib/latency";
import { logApiRequestException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

export const GET = withRouteLatency("/api/v1/mentors/discovery", "GET", async (request: Request) => {
  try {
    const dbAuth = await requireAuthenticatedDbUser(request);
    if (!dbAuth) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    if (!isStudentRole(dbAuth.role)) {
      return NextResponse.json({ error: "Forbidden: Student role required for mentor discovery" }, { status: 403 });
    }
    await connectDB();

    const studentUserId = dbAuth.userId;
    const institutionId = dbAuth.institutionId;
    const url = new URL(request.url);
    const searchQuery = (url.searchParams.get("q") || url.searchParams.get("query") || "").trim();

    const requesterUser = dbAuth.user as {
      institutionId?: string;
      studentProfile?: Record<string, unknown>;
    };

    const [studentUser, studentProfile, verifiedMentors] = await Promise.all([
      Promise.resolve(requesterUser),
      StudentProfile.findOne({ userId: studentUserId }).lean(),
      User.find({
        role: { $in: ["alumni", "alumni_mentor"] },
        isVerified: true,
        verificationStatus: "verified",
        isDeleted: { $ne: true },
        isSuspended: { $ne: true },
        institutionId,
        _id: { $ne: studentUserId },
      })
        .select("_id name institutionId mentorProfile")
        .lean(),
    ]);

    if (!studentProfile && !studentUser?.studentProfile) {
      return NextResponse.json(
        { error: "Student profile not found. Please complete your profile first." },
        { status: 404 }
      );
    }

    const sp = (studentProfile || studentUser?.studentProfile || {}) as Record<string, unknown>;
    const mentorIds = verifiedMentors.map((m) => m._id);

    const [standaloneProfiles, capacityRecords] = await Promise.all([
      MentorProfile.find({ userId: { $in: mentorIds }, isVerified: { $ne: false } }).lean(),
      MentorCapacity.find({ mentorId: { $in: mentorIds } }).lean(),
    ]);

    const profileMap = new Map(standaloneProfiles.map((p) => [String(p.userId), p]));
    const capacityMap = new Map(capacityRecords.map((c) => [String(c.mentorId), c]));

    const rawMentors: MentorProfileMatchInput[] = verifiedMentors.flatMap((u) => {
      const mentorId = String(u._id);
      const standalone = profileMap.get(mentorId) as Record<string, unknown> | undefined;
      const embedded = (u.mentorProfile || {}) as Record<string, unknown>;
      const capacity = capacityMap.get(mentorId);

      if (capacity?.acceptingRequests === false || capacity?.status === "paused") {
        return [];
      }

      const availability =
        (standalone?.availability as MentorProfileMatchInput["availability"]) ||
        (embedded.availability as MentorProfileMatchInput["availability"]) ||
        "open";
      if (
        availability === "stopped" ||
        availability === "waitlist" ||
        standalone?.availability === "stopped" ||
        standalone?.availability === "waitlist" ||
        embedded.availability === "stopped" ||
        embedded.availability === "waitlist"
      ) {
        return [];
      }

      const activeMentees = (capacity?.activeMentees as number) ?? 0;
      const pendingReservations = (capacity?.pendingReservations as number) ?? 0;
      const maxMentees = (capacity?.maxMentees as number) ?? MAX_MENTEES_PER_MENTOR;
      const effectiveCap = Math.min(maxMentees, MAX_MENTEES_PER_MENTOR);
      if (effectiveCap <= 0 || activeMentees + pendingReservations >= effectiveCap) {
        return [];
      }

      return [
        {
          mentorId,
          name: (u.name as string) || "Alumni Mentor",
          institutionId: (u.institutionId as string) || institutionId,
          isVerified: true,
          verificationStatus: "verified",
          avatarUrl: (standalone?.avatarUrl as string) || (embedded.avatarUrl as string | undefined),
          headline: (standalone?.headline as string) || (embedded.headline as string) || "",
          bio: (standalone?.bio as string) || (embedded.bio as string) || "",
          company: (standalone?.company as string) || (embedded.company as string) || "",
          jobTitle: (standalone?.jobTitle as string) || (embedded.jobTitle as string) || "",
          industry: (standalone?.industry as string) || (embedded.industry as string) || "",
          department: (standalone?.department as string) || (embedded.department as string) || "",
          graduationYear:
            (standalone?.graduationYear as number) || (embedded.graduationYear as number),
          expertiseTags:
            (standalone?.expertiseTags as string[]) || (embedded.expertiseTags as string[]) || [],
          skills:
            (standalone?.skills as MentorProfileMatchInput["skills"]) ||
            (embedded.skills as MentorProfileMatchInput["skills"]) ||
            [],
          skillsCanTeach:
            (standalone?.skillsCanTeach as string[]) || (embedded.skillsCanTeach as string[]),
          topicsCanMentor:
            (standalone?.topicsCanMentor as string[]) || (embedded.topicsCanMentor as string[]),
          yearsOfExperience:
            (standalone?.yearsOfExperience as number) || (embedded.yearsOfExperience as number) || 0,
          activeMentees,
          maxMentees,
          pendingReservations,
          availability,
          availabilitySchedule:
            (standalone?.availabilitySchedule as MentorProfileMatchInput["availabilitySchedule"]) ||
            (embedded.availabilitySchedule as MentorProfileMatchInput["availabilitySchedule"]),
          reliabilityStats:
            (standalone?.reliabilityStats as MentorProfileMatchInput["reliabilityStats"]) ||
            (embedded.reliabilityStats as MentorProfileMatchInput["reliabilityStats"]),
        },
      ];
    });

    const scoredMentors = await matchMentors(
      {
        studentId: studentUserId,
        institutionId,
        skills: (sp.skills as string[]) || [],
        skillsToDevelop: (sp.skillsToDevelop as string[]) || [],
        targetIndustries: (sp.targetIndustries as string[]) || [],
        major: (sp.major as string) || undefined,
        department: (sp.department as string) || undefined,
        graduationYear: (sp.graduationYear as number) || undefined,
        targetRole: (sp.targetJobRole as string) || undefined,
        careerGoals: (sp.careerGoals as string) || (sp.bio as string) || undefined,
        knowledgeGaps: (sp.knowledgeGaps as string[]) || [],
        rawQuery: searchQuery || undefined,
      },
      rawMentors
    );

    const responseMentors = scoredMentors.map((m) => ({
      id: m.mentorId,
      mentorId: m.mentorId,
      name: m.name,
      ...(m.avatarUrl ? { avatarUrl: m.avatarUrl } : {}),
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
      reasons: m.reasons || [m.rationale],
      sharedSkills: m.sharedSkills || [],
      scoreBreakdown: m.scoreBreakdown,
    }));

    return NextResponse.json({ mentors: responseMentors });
  } catch (error) {
    await logApiRequestException(error, request, "/api/v1/mentors/discovery", "GET", isDatabaseUnavailableError(error) ? 503 : 500);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Database service temporarily unavailable" },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error during mentor discovery" },
      { status: 500 }
    );
  }
});
