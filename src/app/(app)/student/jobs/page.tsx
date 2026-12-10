import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";
import { getStudentJobFeedData } from "@/actions/jobs";
import { StudentJobsFeed } from "./_components/student-jobs-feed";

export const metadata = {
  title: "Alumni Job Feed & Referrals | Alma",
  description: "Explore career opportunities and referral openings posted by verified alumni.",
};

export const dynamic = "force-dynamic";

export default async function StudentJobsPage() {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fjobs");
  }

  const institutionId = session.institutionId || "INST-001";
  const { jobs, studentDefaults } = await getStudentJobFeedData(
    session.userId,
    institutionId
  );

  return <StudentJobsFeed initialJobs={jobs} studentDefaults={studentDefaults} />;
}
