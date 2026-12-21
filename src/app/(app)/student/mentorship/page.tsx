import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";

export const metadata = {
  title: "My Mentorship | Alma",
  description: "Track your active mentorship milestones, timeline, shared notes, and live chat.",
};

export default async function StudentMentorshipPage() {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fdashboard%3Ftab%3Dmentorship");
  }
  redirect("/student/dashboard?tab=mentorship");
}
