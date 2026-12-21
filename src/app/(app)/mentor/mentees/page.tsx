import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isMentorRole } from "@/lib/token-verify";

export const metadata = {
  title: "Your Mentees | Alma",
  description: "Manage your active student mentorships inside your Mentor Dashboard.",
};

export default async function MentorMenteesPage() {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fdashboard%3Ftab%3Dmentees");
  }
  redirect("/mentor/dashboard?tab=mentees");
}
