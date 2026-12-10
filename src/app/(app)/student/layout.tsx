import React from "react";
import { redirect } from "next/navigation";
import { toPlainDatabaseError } from "@/lib/db";
import { getCachedStudentProfile, verifySessionUser } from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";
import { StudentHeader } from "./_components/student-header";

export default async function StudentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fdashboard");
  }

  const userName = session.name || "Student";
  let avatarUrl: string | undefined;
  try {
    const profile = await getCachedStudentProfile(session.userId);
    const embeddedProfile = session.user.studentProfile as { avatarUrl?: string } | undefined;
    avatarUrl = profile?.avatarUrl || embeddedProfile?.avatarUrl;
  } catch (err) {
    throw toPlainDatabaseError(err);
  }

  return (
    <div className="min-h-screen flex flex-col bg-background text-stone-900">
      <StudentHeader user={{ name: userName, avatarUrl }} />
      <main className="flex-1">{children}</main>
    </div>
  );
}
