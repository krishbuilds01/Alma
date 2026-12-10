import React from "react";
import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";
import { connectDB } from "@/lib/db";
import { User } from "@/lib/models/User";
import {
  fetchStudent12MonthAnalytics,
} from "@/lib/utils/analytics";
import { StudentAnalyticsView } from "./_components/student-analytics-view";


export const metadata = {
  title: "Analytics & Performance | Alma",
  description: "12-month performance trajectory and mentor completeness metrics.",
};

export default async function StudentAnalyticsPage() {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fanalytics");
  }

  await connectDB();

  let studentName = session.name ? session.name.split(" ")[0] : "Student";
  const studentId = session.userId;

  const [user, analyticsData] = await Promise.all([
    User.findById(studentId).select("name email").lean() as Promise<{ name?: string; email?: string } | null>,
    fetchStudent12MonthAnalytics(studentId),
  ]);

  if (user) {
    studentName = user.name
      ? user.name.split(" ")[0]
      : user.email
      ? user.email.split("@")[0]
      : "Student";
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-16">
      <StudentAnalyticsView analytics={analyticsData} studentName={studentName} />
    </div>
  );
}
