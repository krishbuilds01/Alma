import React from "react";
import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isMentorRole } from "@/lib/token-verify";
import { connectDB } from "@/lib/db";
import { MentorshipRequest, MentorCapacity, Mentorship } from "@/lib/models";
import { StudentProfile } from "@/lib/models/User";
import { MAX_MENTEES_PER_MENTOR } from "@/lib/config";
import { MentorRequestsList, PendingRequestItem } from "./_components/mentor-requests-list";
import { StudentCareerProfileViewData } from "@/actions/profile";
import {
  serializeStudentProjects,
  serializeStudentExperience,
  serializeCodingProfiles,
  serializeSocialLinks,
  serializeOtherLinks,
} from "@/lib/utils/profile-serialization";


export const metadata = {
  title: "Mentorship Requests Inbox | Alma",
  description: "Review incoming student mentorship introductions and accept or decline requests.",
};

export default async function MentorRequestsPage() {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Frequests");
  }

  await connectDB();

  const pendingRequests: PendingRequestItem[] = [];
  let activeMenteesCount = 0;
  let maxMenteesLimit = MAX_MENTEES_PER_MENTOR;
  let isIntakePaused = false;
  let intakeLock:
    | {
        stoppedByOfficer: boolean;
        reason?: string;
        stoppedByName?: string;
        stoppedAt?: string;
      }
    | undefined;

  try {
    {
      {
        const mentorId = session.userId;

        // 1. Fetch active capacity stats
        activeMenteesCount = await Mentorship.countDocuments({
          mentorId,
          status: "active",
        });

        const capacity = await MentorCapacity.findOne({ mentorId }).lean();
        if (capacity?.maxMentees && capacity.maxMentees > 0) {
          maxMenteesLimit = Math.min(capacity.maxMentees, MAX_MENTEES_PER_MENTOR);
        }
        isIntakePaused = Boolean(
          capacity && (capacity.acceptingRequests === false || capacity.status === "paused")
        );
        if (isIntakePaused && capacity?.pauseSource === "officer") {
          intakeLock = {
            stoppedByOfficer: true,
            reason: capacity.pauseReason || undefined,
            stoppedByName: capacity.pausedByName || undefined,
            stoppedAt: capacity.pausedAt ? new Date(capacity.pausedAt).toISOString() : undefined,
          };
        }

        // 2. Query pending requests for this mentor
        const rawRequests = await MentorshipRequest.find({
          mentorId,
          status: "pending",
        })
          .sort({ createdAt: -1 })
          .populate({
            path: "studentId",
            select: "name _id studentProfile",
          })
          .lean();

        // 3. Batch query student profile details in 1 roundtrip (Eradicating N+1 loop)
        const requestStudentIds = rawRequests
          .map((req) => {
            const studentObj = req.studentId as unknown as Record<string, unknown> | null;
            return studentObj?._id ? String(studentObj._id) : null;
          })
          .filter(Boolean) as string[];

        const requestProfiles =
          requestStudentIds.length > 0
            ? await StudentProfile.find({ userId: { $in: requestStudentIds } }).lean()
            : [];
        const requestProfileMap = new Map<string, Record<string, unknown>>(
          requestProfiles.map((p) => [String(p.userId), p as unknown as Record<string, unknown>])
        );

        for (const req of rawRequests) {
          const studentObj = req.studentId as unknown as Record<string, unknown> | null;
          const studentUserId = studentObj?._id ? String(studentObj._id) : "";
          let avatarUrl: string | undefined;
          let bannerUrl: string | undefined;
          let major = "Computer Science & Engineering";
          let bio: string | undefined;
          let graduationYear = new Date().getFullYear() + 2;
          let cgpa: number | undefined;
          let totalPoints = 0;
          let skills: string[] = [];
          let projects: StudentCareerProfileViewData["projects"] = [];
          let experience: StudentCareerProfileViewData["experience"] = [];

          let targetIndustries: string[] = [];
          let skillsToDevelop: string[] = [];
          let codingProfiles: StudentCareerProfileViewData["codingProfiles"] = [];
          let socialLinks: StudentCareerProfileViewData["socialLinks"] = [];
          let otherLinks: StudentCareerProfileViewData["otherLinks"] = [];

          if (studentUserId) {
            const sp = requestProfileMap.get(studentUserId) || null;
            const embedded = (studentObj?.studentProfile || {}) as Record<string, unknown>;
            avatarUrl = (sp?.avatarUrl as string) || (embedded.avatarUrl as string | undefined);
            bannerUrl = (sp?.bannerUrl as string) || (embedded.bannerUrl as string | undefined);
            major = (sp?.major as string) || (embedded.major as string) || major;
            bio = (sp?.bio as string) || (embedded.bio as string | undefined);
            graduationYear = (sp?.graduationYear as number) ?? (embedded.graduationYear as number) ?? graduationYear;
            cgpa = (sp?.cgpa as number) ?? (embedded.cgpa as number) ?? undefined;
            totalPoints = (sp?.totalPoints as number) ?? (embedded.totalPoints as number) ?? 0;
            skills = ((sp?.skills as string[]) || (embedded.skills as string[]) || []);
            projects = serializeStudentProjects(
              (sp?.projects as unknown[]) || (embedded.projects as unknown[]) || []
            );
            experience = serializeStudentExperience(
              (sp?.experience as unknown[]) || (embedded.experience as unknown[]) || []
            );
            targetIndustries = ((sp?.targetIndustries as string[]) || (embedded.targetIndustries as string[]) || []);
            skillsToDevelop = ((sp?.skillsToDevelop as string[]) || (embedded.skillsToDevelop as string[]) || []);
            codingProfiles = serializeCodingProfiles(
              (sp?.codingProfiles as unknown[]) || (embedded.codingProfiles as unknown[]) || []
            );
            socialLinks = serializeSocialLinks(
              (sp?.socialLinks as unknown[]) || (embedded.socialLinks as unknown[]) || []
            );
            otherLinks = serializeOtherLinks(
              (sp?.otherLinks as unknown[]) || (embedded.otherLinks as unknown[]) || []
            );
          }

          const studentName = (studentObj?.name as string) || "Student Mentee";

          pendingRequests.push({
            id: String(req._id),
            studentId: studentUserId,
            studentName,
            studentAvatarUrl: avatarUrl,
            studentMajor: major,
            studentBio: bio,
            message: req.message || "Hello! I would value your guidance on systems engineering.",
            createdAt: new Date(req.createdAt).toISOString(),
            careerProfile: {
              studentId: studentUserId,
              name: studentName,
              avatarUrl,
              bannerUrl,
              bio,
              major,
              graduationYear,
              cgpa,
              totalPoints,
              skills,
              projects,
              experience,
              targetIndustries,
              skillsToDevelop,
              codingProfiles,
              socialLinks,
              otherLinks,
            },
          });
        }
      }
    }
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) {
      throw err;
    }
    console.error("Error loading mentor requests:", err);
  }



  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div>
        <span className="uppercase tracking-widest text-[10px] font-semibold text-primary-600 font-mono">
          INCOMING INTRODUCTIONS
        </span>
        <h1 className="text-2xl sm:text-3xl font-bold font-serif text-stone-900 mt-1">
          Mentorship Requests ({pendingRequests.length})
        </h1>
        <p className="text-xs sm:text-sm text-stone-500 mt-1">
          Review personalized requests from students seeking your career advice and guidance.
        </p>
      </div>

      <MentorRequestsList
        initialRequests={pendingRequests}
        activeMenteesCount={activeMenteesCount}
        maxMenteesLimit={maxMenteesLimit}
        isIntakePaused={isIntakePaused}
        intakeLock={intakeLock}
      />
    </div>
  );
}
