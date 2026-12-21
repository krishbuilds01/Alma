import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isMentorRole } from "@/lib/token-verify";

export const metadata = {
  title: "Mentorship Requests Inbox | Alma",
  description: "Review incoming student mentorship introductions inside your Mentor Dashboard.",
};

export default async function MentorRequestsPage() {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fdashboard%3Ftab%3Drequests");
  }
  redirect("/mentor/dashboard?tab=requests");
}
