import React from "react";
import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { isMentorRole } from "@/lib/token-verify";
import { getOfficerBroadcastsForRecipient } from "@/actions/governance";
import { loadMentorWorkspaceData } from "@/lib/mentor-workspace-data";
import { OfficerAnnouncementPopup } from "@/components/shared/officer-announcements-strip";
import {
  MentorDashboardView,
  MentorWorkspaceTab,
} from "./_components/mentor-dashboard-view";

export const metadata = {
  title: "Mentor Dashboard | Alma",
  description: "Track active mentees, mentorship requests, sessions, and daily planning.",
};

const VALID_TABS: readonly MentorWorkspaceTab[] = [
  "overview",
  "mentees",
  "requests",
  "sessions",
];

function resolveInitialTab(rawTab?: string): MentorWorkspaceTab {
  if (rawTab && (VALID_TABS as readonly string[]).includes(rawTab)) {
    return rawTab as MentorWorkspaceTab;
  }
  return "overview";
}

export default async function MentorDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fdashboard");
  }

  const resolvedParams = await searchParams;
  const initialTab = resolveInitialTab(resolvedParams?.tab);
  const mentorId = session.userId;

  const [workspaceData, officerBroadcastsRes] = await Promise.all([
    loadMentorWorkspaceData(mentorId),
    getOfficerBroadcastsForRecipient({ unreadOnly: true }),
  ]);

  return (
    <>
      <OfficerAnnouncementPopup
        recipientId={mentorId}
        initialUnreadBroadcasts={officerBroadcastsRes.broadcasts}
      />
      <MentorDashboardView
        mentorId={mentorId}
        initialTab={initialTab}
        mentorName={workspaceData.mentorName}
        mentorHeadline={workspaceData.mentorHeadline}
        activeMenteesCount={workspaceData.activeMenteesCount}
        maxMenteesLimit={workspaceData.maxMenteesLimit}
        isIntakePaused={workspaceData.isIntakePaused}
        pendingRequestsCount={workspaceData.pendingRequestsCount}
        intakeLock={workspaceData.intakeLock}
        upcomingSession={workspaceData.upcomingSession}
        initialTasks={workspaceData.tasks}
        activeMentees={workspaceData.activeMenteeOptions}
        menteesList={workspaceData.menteesList}
        pendingRequests={workspaceData.pendingRequests}
        sessions={workspaceData.sessions}
      />
    </>
  );
}
