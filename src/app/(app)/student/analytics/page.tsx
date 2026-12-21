import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";

export const metadata = {
  title: "Analytics & Performance | Alma",
  description: "12-month performance trajectory and mentor completeness metrics.",
};

export default async function StudentAnalyticsPage() {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fdashboard%3Ftab%3Danalytics");
  }
  redirect("/student/dashboard?tab=analytics");
}
