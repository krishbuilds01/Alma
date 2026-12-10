import React from "react";
import { redirect } from "next/navigation";
import { connectDB } from "@/lib/db";
import { getCachedUser, getCachedStudentProfile, verifySessionUser } from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";
import { Session, Mentorship } from "@/lib/models/Mentorship";
import {
  serializeStudentProjects,
  serializeStudentExperience,
  serializeCodingProfiles,
  serializeSocialLinks,
  serializeOtherLinks,
} from "@/lib/utils/profile-serialization";
import {
  StudentProfileEditor,
  StudentProfileData,
  StudentProfileUpcomingSession,
} from "./_components/student-profile-editor";


export const metadata = {
  title: "My Student Profile | Alma",
  description: "View and update your academic details, skills, experience, and projects.",
};

export default async function StudentProfilePage() {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fprofile");
  }

  await connectDB();

  let profileData: StudentProfileData | null = null;
  let upcomingSessions: StudentProfileUpcomingSession[] = [];

  try {
    {
      const payload = { sub: session.userId };
      {
        const [user, standaloneProfile] = await Promise.all([
          getCachedUser(payload.sub),
          getCachedStudentProfile(payload.sub),
        ]);
        if (user) {
          const standalone = standaloneProfile as Record<string, unknown> | null;
          const embedded = ((user.studentProfile || {}) as Record<string, unknown>);

          const rawCodingProfiles =
            (standalone?.codingProfiles as unknown[] | undefined) ||
            (embedded.codingProfiles as unknown[] | undefined);

          profileData = {
            name: user.name || (user.email ? user.email.split("@")[0] : "") || "Student",
            email: user.email || "",
            avatarUrl: (standalone?.avatarUrl as string) || (embedded.avatarUrl as string | undefined),
            bannerUrl: (standalone?.bannerUrl as string) || (embedded.bannerUrl as string | undefined),
            bio: (standalone?.bio as string) ?? (embedded.bio as string) ?? "",
            major: (standalone?.major as string) ?? (embedded.major as string) ?? "",
            graduationYear: (standalone?.graduationYear as number) ?? (embedded.graduationYear as number) ?? (new Date().getFullYear() + 2),
            cgpa: (standalone?.cgpa as number) ?? (embedded.cgpa as number) ?? undefined,
            totalPoints: (standalone?.totalPoints as number) ?? (embedded.totalPoints as number) ?? 0,
            skills: ((standalone?.skills as string[]) || (embedded.skills as string[]) || []),
            projects: serializeStudentProjects(
              (standalone?.projects as unknown[]) || (embedded.projects as unknown[]) || []
            ),
            experience: serializeStudentExperience(
              (standalone?.experience as unknown[]) || (embedded.experience as unknown[]) || []
            ),
            codingProfiles: rawCodingProfiles
              ? serializeCodingProfiles(rawCodingProfiles)
              : [{ platform: "LeetCode", username: "alex_chen", synced: true }],
            socialLinks: serializeSocialLinks(
              (standalone?.socialLinks as unknown[]) || (embedded.socialLinks as unknown[]) || []
            ),
            otherLinks: serializeOtherLinks(
              (standalone?.otherLinks as unknown[]) || (embedded.otherLinks as unknown[]) || []
            ),
          };

          // Fetch student's upcoming sessions
          const now = new Date();
          const studentMentorships = await Mentorship.find({
            studentId: payload.sub,
            status: "active",
            isDeleted: { $ne: true },
          }).select("mentorId").lean();

          const activeMentorIds = studentMentorships.map((m) => m.mentorId);

          const rawSessions = await Session.find({
            $or: [
              { menteeId: payload.sub },
              {
                mentorId: { $in: activeMentorIds },
                $or: [{ isAllMentees: true }, { menteeId: null }],
              },
            ],
            date: { $gte: now },
            status: "scheduled",
            isDeleted: { $ne: true },
          })
            .sort({ date: 1 })
            .limit(5)
            .populate("mentorId", "name studentProfile mentorProfile")
            .lean();

          upcomingSessions = rawSessions.map((s) => {
            const mentorObj = s.mentorId as unknown as Record<string, unknown> | null;
            return {
              id: String(s._id),
              title: s.title,
              date: s.date.toISOString(),
              time: s.time,
              durationMinutes: s.durationMinutes || 45,
              mentorName: (mentorObj?.name as string) || "Alumni Mentor",
              isCohort: Boolean(s.isAllMentees || !s.menteeId),
              location: s.location,
            };
          });
        }
      }
    }
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) {
      throw err;
    }
    console.error("Error loading student profile:", err);
    throw err;
  }

  if (!profileData) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fprofile");
  }

  return (
    <div className="min-h-screen bg-background pb-16">
      <StudentProfileEditor initialData={profileData} upcomingSessions={upcomingSessions} />
    </div>
  );
}
