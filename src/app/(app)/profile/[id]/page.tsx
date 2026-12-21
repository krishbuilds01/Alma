import React from "react";
import { notFound, redirect } from "next/navigation";
import mongoose from "mongoose";
import { verifySessionUser } from "@/lib/dal";
import { isMentorRole, isStudentRole } from "@/lib/token-verify";
import { connectDB } from "@/lib/db";
import { User, MentorProfile } from "@/lib/models/User";
import { MentorCapacity } from "@/lib/models";
import { Goal } from "@/lib/models/Tasks";
import { MAX_MENTEES_PER_MENTOR } from "@/lib/config";
import { getMentorImpactStats, getMentorRatingSummary } from "@/lib/utils/mentor-stats";
import { PublicMentorView, PublicMentorData } from "./_components/public-mentor-view";

interface PublicProfilePageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata() {
  return {
    title: `Alumni Mentor Profile | Alma`,
    description: "Connect with verified alumni mentors for structured career guidance.",
  };
}

export default async function PublicMentorProfilePage({ params }: PublicProfilePageProps) {
  const { id } = await params;

  // Strictly student-only DB-verified access (no non-student or deleted-user access)
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect(`/api/v1/auth/clear-session?next=${encodeURIComponent(`/profile/${id}`)}`);
  }

  await connectDB();

  const userGoals = await Goal.find({ studentId: session.userId }).lean();
  const studentGoals = userGoals.map((g) => ({
    id: String(g._id),
    title: g.title,
  }));
  const isLoggedInStudent = true;

  // 2. Fetch mentor from DB (strict target mentor role, verification, tenant isolation & contact sanitization)
  let mentorData: PublicMentorData | null = null;

  if (mongoose.Types.ObjectId.isValid(id)) {
    const [mentorUser, standaloneProfile, capacity, ratingSummary] = await Promise.all([
      User.findById(id).select("-password -email").lean(),
      MentorProfile.findOne({ userId: id }).lean(),
      MentorCapacity.findOne({ mentorId: id }).lean(),
      getMentorRatingSummary(id),
    ]);
    const impactStats = await getMentorImpactStats(id, capacity?.activeMentees ?? 0);

    const isTargetMentor = Boolean(mentorUser && isMentorRole(mentorUser.role));
    const isVerifiedMentor =
      mentorUser?.isVerified === true && mentorUser?.verificationStatus === "verified";
    const isActiveAccount =
      mentorUser?.isSuspended !== true &&
      mentorUser?.terminationStatus !== "pending_termination";
    const viewerInstitution = session.institutionId || "INST-001";
    const targetInstitution = mentorUser?.institutionId || "INST-001";
    const sameInstitution = viewerInstitution === targetInstitution;

    if (mentorUser && isTargetMentor && isVerifiedMentor && isActiveAccount && sameInstitution) {
      const standalone = standaloneProfile as Record<string, unknown> | null;
      const embedded = ((mentorUser.mentorProfile || {}) as Record<string, unknown>);

      const isStopped =
        capacity?.acceptingRequests === false ||
        capacity?.status === "paused" ||
        standalone?.availability === "stopped" ||
        embedded.availability === "stopped" ||
        standalone?.availability === "waitlist" ||
        embedded.availability === "waitlist";

      mentorData = {
        id: String(mentorUser._id),
        name: mentorUser.name || "Alumni Mentor",
        avatarUrl: (standalone?.avatarUrl as string) || (embedded.avatarUrl as string | undefined),
        bannerUrl: (standalone?.bannerUrl as string) || (embedded.bannerUrl as string | undefined),
        jobTitle: (standalone?.jobTitle as string) || (embedded.jobTitle as string) || "Mentor",
        company: (standalone?.company as string) || (embedded.company as string) || "Independent",
        industry: (standalone?.industry as string) || (embedded.industry as string) || "Technology",
        headline: (standalone?.headline as string) ?? (embedded.headline as string) ?? "Alma Verified Mentor",
        bio: (standalone?.bio as string) ?? (embedded.bio as string) ?? "",
        availability: isStopped ? "stopped" : "open",
        activeMentees: capacity?.activeMentees ?? 0,
        maxMentees: capacity?.maxMentees ?? MAX_MENTEES_PER_MENTOR,
        sessionsCompleted: impactStats.sessionsCompleted,
        averageRating: ratingSummary.averageRating,
        reviewCount: ratingSummary.reviewCount,
        skills: ((standalone?.skills as PublicMentorData["skills"]) || (embedded.skills as PublicMentorData["skills"]) || []),
        mentorshipAreas: ((standalone?.mentorshipAreas as PublicMentorData["mentorshipAreas"]) || (embedded.mentorshipAreas as PublicMentorData["mentorshipAreas"]) || []),
        experience: ((standalone?.experience as PublicMentorData["experience"]) || (embedded.experience as PublicMentorData["experience"]) || []),
        featuredWork: ((standalone?.featuredWork as PublicMentorData["featuredWork"]) || (embedded.featuredWork as PublicMentorData["featuredWork"]) || []),
        reviews: ((standalone?.reviews as PublicMentorData["reviews"]) || (embedded.reviews as PublicMentorData["reviews"]) || []),
      };
    }
  }

  if (!mentorData) {
    notFound();
  }

  return (
    <div className="min-h-screen pb-16">
      <PublicMentorView
        mentor={mentorData}
        studentGoals={studentGoals}
        isLoggedInStudent={isLoggedInStudent}
      />
    </div>
  );
}
