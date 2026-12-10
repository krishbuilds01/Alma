import { redirect } from "next/navigation";
import { verifySessionUser, getCachedMentorProfile } from "@/lib/dal";
import { isMentorRole } from "@/lib/token-verify";
import { getMentorJobsData } from "@/actions/jobs";
import { MentorJobsWorkspace } from "./_components/mentor-jobs-workspace";

export const metadata = {
  title: "Job Board & Referrals | Alma Mentor Portal",
  description: "Post career opportunities and manage student referral requests.",
};

export const dynamic = "force-dynamic";

export default async function MentorJobsPage() {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fjobs");
  }

  const institutionId = session.institutionId || "INST-001";
  const [jobs, profile] = await Promise.all([
    getMentorJobsData(session.userId, institutionId),
    getCachedMentorProfile(session.userId),
  ]);

  return (
    <MentorJobsWorkspace
      initialJobs={jobs}
      defaultCompany={profile?.company || ""}
    />
  );
}
