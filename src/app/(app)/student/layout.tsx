import React from "react";
import { redirect } from "next/navigation";
import { toPlainDatabaseError } from "@/lib/db";
import { getCachedStudentProfile, verifySessionUser } from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";
import { StudentHeader } from "./_components/student-header";
import { ChatDrawerProvider } from "@/components/shared/chat-drawer";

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
    <ChatDrawerProvider>
      <div className="min-h-screen flex flex-col text-deep">
        <StudentHeader user={{ name: userName, avatarUrl }} />
        <main className="flex-1 py-6 sm:py-8">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10">
            {children}
          </div>
        </main>
      </div>
    </ChatDrawerProvider>
  );
}
