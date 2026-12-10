import React from "react";
import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isMentorRole } from "@/lib/token-verify";
import { connectDB } from "@/lib/db";
import { User, MentorProfile } from "@/lib/models/User";
import { MentorCapacity } from "@/lib/models";
import { MAX_MENTEES_PER_MENTOR } from "@/lib/config";
import { getMentorImpactStats, getMentorRatingSummary } from "@/lib/utils/mentor-stats";
import { MentorProfileEditor, MentorProfileData } from "./_components/mentor-profile-editor";


export const metadata = {
  title: "Mentor Profile Manager | Alma",
  description: "Manage your alumni mentorship profile, timeline, capacity, and expertise.",
};

export default async function MentorProfilePage() {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fprofile");
  }

  await connectDB();

  let profileData: MentorProfileData | null = null;

  try {
    {
      {
        const user = await User.findById(session.userId).lean();
        if (user) {
          const [standalone, capacity, ratingSummary] = await Promise.all([
            MentorProfile.findOne({ userId: user._id }).lean() as Promise<Record<string, unknown> | null>,
            MentorCapacity.findOne({ mentorId: user._id }).lean(),
            getMentorRatingSummary(String(user._id)),
          ]);
          const impactStats = await getMentorImpactStats(
            String(user._id),
            capacity?.activeMentees ?? 0
          );
          const embedded = ((user.mentorProfile || {}) as Record<string, unknown>);

          const isStopped =
            capacity?.acceptingRequests === false ||
            capacity?.status === "paused" ||
            standalone?.availability === "stopped" ||
            embedded.availability === "stopped" ||
            standalone?.availability === "waitlist" ||
            embedded.availability === "waitlist";

          const isStoppedByOfficer = Boolean(
            isStopped && capacity?.pauseSource === "officer"
          );

          profileData = {
            name: user.name || user.email.split("@")[0] || "Mentor",
            email: user.email,
            avatarUrl: (standalone?.avatarUrl as string) || (embedded.avatarUrl as string | undefined),
            bannerUrl: (standalone?.bannerUrl as string) || (embedded.bannerUrl as string | undefined),
            jobTitle: (standalone?.jobTitle as string) || (embedded.jobTitle as string) || "Mentor",
            company: (standalone?.company as string) || (embedded.company as string) || "Independent",
            industry: (standalone?.industry as string) || (embedded.industry as string) || "Technology",
            headline: (standalone?.headline as string) ?? (embedded.headline as string) ?? "",
            bio: (standalone?.bio as string) ?? (embedded.bio as string) ?? "",
            availability: isStopped ? "stopped" : "open",
            intakeStoppedByOfficer: isStoppedByOfficer,
            intakeStopReason: isStoppedByOfficer ? (capacity?.pauseReason as string | undefined) : undefined,
            intakeStoppedAt:
              isStoppedByOfficer && capacity?.pausedAt
                ? new Date(capacity.pausedAt).toISOString()
                : undefined,
            intakeStoppedByName: isStoppedByOfficer
              ? (capacity?.pausedByName as string | undefined)
              : undefined,
            activeMentees: capacity?.activeMentees ?? 0,
            maxMentees: capacity?.maxMentees ?? MAX_MENTEES_PER_MENTOR,
            sessionsCompleted: impactStats.sessionsCompleted,
            totalMentees: impactStats.totalMentees,
            averageRating: ratingSummary.averageRating,
            reviewCount: ratingSummary.reviewCount,
            skills: ((standalone?.skills as MentorProfileData["skills"]) || (embedded.skills as MentorProfileData["skills"]) || []),
            mentorshipAreas: ((standalone?.mentorshipAreas as MentorProfileData["mentorshipAreas"]) || (embedded.mentorshipAreas as MentorProfileData["mentorshipAreas"]) || []),
            experience: ((standalone?.experience as MentorProfileData["experience"]) || (embedded.experience as MentorProfileData["experience"]) || []),
            featuredWork: ((standalone?.featuredWork as MentorProfileData["featuredWork"]) || (embedded.featuredWork as MentorProfileData["featuredWork"]) || []),
          };
        }
      }
    }
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) {
      throw err;
    }
    console.error("Error loading mentor profile:", err);
    throw err;
  }

  if (!profileData) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fprofile");
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-16">
      <MentorProfileEditor initialData={profileData} />
    </div>
  );
}
