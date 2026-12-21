import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isMentorRole } from "@/lib/token-verify";

export const metadata = {
  title: "Mentoring Sessions | Alma",
  description: "Schedule and manage mentoring sessions inside your Mentor Dashboard.",
};

export default async function MentorSessionsPage() {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fdashboard%3Ftab%3Dsessions");
  }
  redirect("/mentor/dashboard?tab=sessions");
}
