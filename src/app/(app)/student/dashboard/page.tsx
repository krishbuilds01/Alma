import React from "react";
import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";
import { getOfficerBroadcastsForRecipient } from "@/actions/governance";
import { loadStudentWorkspaceData } from "@/lib/student-workspace-data";
import { OfficerAnnouncementPopup } from "@/components/shared/officer-announcements-strip";
import {
  StudentDashboardView,
  type StudentWorkspaceTab,
} from "./_components/student-dashboard-view";

export const metadata = {
  title: "Student Dashboard | Alma",
  description: "Track your upcoming mentorship sessions, mentorship workspace, goals, and performance.",
};

const VALID_TABS: readonly StudentWorkspaceTab[] = [
  "overview",
  "mentorship",
  "analytics",
];

function resolveInitialTab(rawTab?: string): StudentWorkspaceTab {
  if (rawTab && (VALID_TABS as readonly string[]).includes(rawTab)) {
    return rawTab as StudentWorkspaceTab;
  }
  return "overview";
}

export default async function StudentDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fdashboard");
  }

  const resolvedParams = await searchParams;
  const initialTab = resolveInitialTab(resolvedParams?.tab);

  const [workspaceData, officerBroadcastsPopupRes, officerBroadcastsAllRes] =
    await Promise.all([
      loadStudentWorkspaceData(session.userId, session.name || undefined),
      getOfficerBroadcastsForRecipient({ unreadOnly: true }),
      getOfficerBroadcastsForRecipient(),
    ]);

  return (
    <>
      <OfficerAnnouncementPopup
        recipientId={session.userId}
        initialUnreadBroadcasts={officerBroadcastsPopupRes.broadcasts}
      />
      <StudentDashboardView
        initialTab={initialTab}
        studentName={workspaceData.studentName}
        totalPoints={workspaceData.totalPoints}
        upcomingSessions={workspaceData.upcomingSessions}
        goalsData={workspaceData.goalsData}
        initialTasks={workspaceData.tasks}
        activeMentorships={workspaceData.activeMentorships}
        pendingRequests={workspaceData.pendingRequests}
        officerBroadcasts={officerBroadcastsAllRes.broadcasts}
        analytics={workspaceData.analytics}
      />
    </>
  );
}
