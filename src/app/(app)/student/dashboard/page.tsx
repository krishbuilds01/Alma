import React from "react";
import mongoose from "mongoose";
import { redirect } from "next/navigation";
import { connectDB } from "@/lib/db";
import { Session } from "@/lib/models/Mentorship";
import { MentorSession } from "@/lib/models/MentorSession";
import { MentorProfile } from "@/lib/models/User";
import { Goal, Action } from "@/lib/models/Tasks";
import { serializeSession } from "@/lib/session-service";
import { calculateSessionInterval } from "@/lib/utils/scheduling";
import {
  getCachedUser,
  getCachedStudentProfile,
  getCachedActiveMentorships,
  verifySessionUser,
} from "@/lib/dal";
import { isStudentRole } from "@/lib/token-verify";
import { getOfficerBroadcastsForRecipient } from "@/actions/governance";
import { OfficerAnnouncementPopup } from "@/components/shared/officer-announcements-strip";
import {
  StudentDashboardView,
  UpcomingSessionData,
  GoalProgressData,
  DashboardTaskItem,
} from "./_components/student-dashboard-view";


export const metadata = {
  title: "Student Dashboard | Alma",
  description: "Track your upcoming mentorship sessions, goals, and active sub-tasks.",
};

export default async function StudentDashboardPage() {
  const session = await verifySessionUser();
  if (!session || !isStudentRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fstudent%2Fdashboard");
  }

  await connectDB();

  let studentName = "Student";
  let totalPoints = 0;
  let upcomingSessions: UpcomingSessionData[] = [];
  let goalsData: GoalProgressData = {
    totalGoals: 0,
    completedGoals: 0,
    totalActions: 0,
    completedActions: 0,
    percentage: 0,
  };
  let tasks: DashboardTaskItem[] = [];

  try {
    const studentId = session.userId;
    {
      {
        const now = new Date();
        const nowMs = now.getTime();
        const lookbackWindow = new Date(nowMs - 24 * 60 * 60 * 1000);

        // 1. Fetch active mentorships using request-scoped cache
        const studentMentorships = await getCachedActiveMentorships(studentId);
        const activeMentorIds = studentMentorships.map((m) => m.mentorId);

        // 2. Parallel Fetching with Request-Scoped Cache (Promise.all)
        const [user, sp, sessionDocs, mentorSessionDocs, dbGoals, dbActions] = await Promise.all([
          getCachedUser(studentId),
          getCachedStudentProfile(studentId),
          Session.find({
            $or: [
              { menteeId: studentId },
              {
                mentorId: { $in: activeMentorIds },
                $or: [{ isAllMentees: true }, { menteeId: null }],
              },
            ],
            date: { $gte: lookbackWindow },
            status: "scheduled",
            isDeleted: { $ne: true },
          })
            .sort({ date: 1 })
            .populate("mentorId", "name studentProfile mentorProfile")
            .lean(),
          MentorSession.find({
            $or: [
              { menteeIds: studentId },
              { mentorId: { $in: activeMentorIds } },
            ],
            endTime: { $gte: now },
            status: "scheduled",
          })
            .sort({ startTime: 1 })
            .populate("mentorId", "name studentProfile mentorProfile")
            .lean(),
          Goal.find({ studentId }).lean(),
          Action.find({
            studentId,
            isDeleted: { $ne: true },
          })
            .sort({ dueDate: 1 })
            .lean(),
        ]);

        if (user) {
          studentName = user.name
            ? user.name.split(" ")[0]
            : user.email
            ? user.email.split("@")[0]
            : "Student";

          totalPoints = sp?.totalPoints ?? user.studentProfile?.totalPoints ?? 0;

          let studentActions = dbActions;
          if (studentActions.length === 0) {
            const starterTasks = [
              {
                _id: new mongoose.Types.ObjectId(),
                studentId: user._id,
                title: "Explore verified alumni mentors in your focus industries",
                dueDate: new Date(Date.now() + 86400000 * 2),
                completed: false,
                addedBy: "mentor" as const,
                pointsAwarded: false,
                status: "active" as const,
              },
              {
                _id: new mongoose.Types.ObjectId(),
                studentId: user._id,
                title: "Review career goals and update your student skills profile",
                dueDate: new Date(Date.now() + 86400000 * 4),
                completed: false,
                addedBy: "mentor" as const,
                pointsAwarded: false,
                status: "active" as const,
              },
              {
                _id: new mongoose.Types.ObjectId(),
                studentId: user._id,
                title: "Draft questions and schedule your first 1-on-1 mentorship consultation",
                dueDate: new Date(Date.now() + 86400000 * 6),
                completed: false,
                addedBy: "student" as const,
                pointsAwarded: false,
                status: "active" as const,
              },
            ];
            // Non-blocking background persistence with concrete _id already assigned
            Action.insertMany(starterTasks).catch(() => {});
            studentActions = starterTasks as unknown as typeof dbActions;
          }

          // Batch-load standalone MentorProfiles for accurate avatars, companies, and titles
          const docMentorIds = Array.from(
            new Set(
              [...sessionDocs, ...mentorSessionDocs]
                .map((d) => {
                  const m = d.mentorId as unknown as { _id?: unknown } | string | null;
                  if (m && typeof m === "object" && "_id" in m) return String(m._id);
                  return m ? String(m) : null;
                })
                .filter((id): id is string => Boolean(id))
            )
          );

          const standaloneMentorProfiles =
            docMentorIds.length > 0
              ? await MentorProfile.find({ userId: { $in: docMentorIds } })
                  .select("userId avatarUrl company jobTitle")
                  .lean()
              : [];
          const mentorProfileMap = new Map(
            standaloneMentorProfiles.map((mp) => [String(mp.userId), mp])
          );

          interface SortableUpcomingSession extends UpcomingSessionData {
            _sortStartMs: number;
          }

          const collectedSessions: SortableUpcomingSession[] = [];
          const seenIds = new Set<string>();
          const seenLinkDateKeys = new Set<string>();

          // Collect validated MentorSession records first
          for (const msDoc of mentorSessionDocs) {
            const serialized = serializeSession(msDoc, studentId, "student");
            if (!serialized) continue;

            const startDateObj = new Date(msDoc.startTime);
            const startMs = startDateObj.getTime();
            if (isNaN(startMs)) continue;

            const mentorObj = msDoc.mentorId as unknown as Record<string, unknown> | null;
            const mentorUserId = mentorObj?._id ? String(mentorObj._id) : serialized.mentorId;
            const standaloneMp = mentorProfileMap.get(mentorUserId);
            const embeddedMp = (mentorObj?.mentorProfile || {}) as Record<string, unknown>;
            const isCohort =
              (msDoc.menteeIds?.length || 0) > 1 ||
              !msDoc.menteeIds?.some((m: unknown) => String(m) === studentId);

            const idStr = String(msDoc._id);
            seenIds.add(idStr);
            if (msDoc.meetingLink) {
              seenLinkDateKeys.add(`${msDoc.meetingLink}::${startDateObj.toISOString().slice(0, 10)}`);
            }

            collectedSessions.push({
              _sortStartMs: startMs,
              id: idStr,
              title: msDoc.topic || (isCohort ? "Cohort Mentoring Session" : "1:1 Mentoring Consultation"),
              date: startDateObj.toISOString(),
              time: startDateObj.toLocaleTimeString("en-US", {
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
              }),
              durationMinutes: msDoc.durationMinutes || 45,
              isCohort,
              location: serialized.meetingLink,
              linkNotice: serialized.linkNotice,
              mentorName: (mentorObj?.name as string) || "Alumni Mentor",
              mentorAvatarUrl: standaloneMp?.avatarUrl || (embeddedMp?.avatarUrl as string | undefined),
              mentorCompany: standaloneMp?.company || (embeddedMp?.company as string) || "Independent",
              mentorJobTitle: standaloneMp?.jobTitle || (embeddedMp?.jobTitle as string) || "Mentor",
              prerequisites: ["Review mutual goals", "Prepare session discussion items"],
            });
          }

          // Merge Session records (deduplicated against MentorSession)
          for (const sDoc of sessionDocs) {
            const idStr = String(sDoc._id);
            if (seenIds.has(idStr)) continue;

            const interval = calculateSessionInterval(
              sDoc.date,
              sDoc.time || "12:00 PM",
              sDoc.durationMinutes || 45
            );
            const startMs = interval.start.getTime();
            const endMs = interval.end.getTime();

            // Exclude sessions that have already ended
            if (isNaN(endMs) || endMs < nowMs) continue;

            const dayKey = `${sDoc.location || ""}::${interval.start.toISOString().slice(0, 10)}`;
            if (sDoc.location && seenLinkDateKeys.has(dayKey)) continue;

            const isLinkAvailable = nowMs >= startMs - 15 * 60 * 1000;
            const mentorObj = sDoc.mentorId as unknown as Record<string, unknown> | null;
            const mentorUserId = mentorObj?._id ? String(mentorObj._id) : String(sDoc.mentorId || "");
            const standaloneMp = mentorProfileMap.get(mentorUserId);
            const embeddedMp = (mentorObj?.mentorProfile || {}) as Record<string, unknown>;
            const isCohort = Boolean(sDoc.isAllMentees || !sDoc.menteeId);

            seenIds.add(idStr);
            if (sDoc.location) seenLinkDateKeys.add(dayKey);

            collectedSessions.push({
              _sortStartMs: startMs,
              id: idStr,
              title: sDoc.title,
              date: sDoc.date.toISOString(),
              time: sDoc.time,
              durationMinutes: sDoc.durationMinutes || 45,
              isCohort,
              location: isLinkAvailable ? sDoc.location : null,
              linkNotice: isLinkAvailable ? undefined : "Link available 15 minutes before session",
              mentorName: (mentorObj?.name as string) || "Alumni Mentor",
              mentorAvatarUrl: standaloneMp?.avatarUrl || (embeddedMp?.avatarUrl as string | undefined),
              mentorCompany: standaloneMp?.company || (embeddedMp?.company as string) || "Independent",
              mentorJobTitle: standaloneMp?.jobTitle || (embeddedMp?.jobTitle as string) || "Mentor",
              prerequisites: sDoc.prerequisites || [],
            });
          }

          collectedSessions.sort((a, b) => a._sortStartMs - b._sortStartMs);
          upcomingSessions = collectedSessions.map(({ _sortStartMs: _ignored, ...rest }) => {
            void _ignored;
            return rest;
          });

          const completedActions = studentActions.filter((a) => a.completed).length;
          const totalActions = studentActions.length;
          const percentage =
            totalActions > 0 ? Math.round((completedActions / totalActions) * 100) : 0;

          goalsData = {
            totalGoals: Math.max(dbGoals.length, totalActions > 0 ? 1 : 0),
            completedGoals: completedActions,
            totalActions,
            completedActions,
            percentage,
          };

          tasks = studentActions.map((a) => ({
            id: String(a._id),
            title: a.title,
            description: a.description,
            dueDate:
              a.dueDate instanceof Date
                ? a.dueDate.toISOString()
                : new Date(a.dueDate).toISOString(),
            completed: a.completed,
            completedAt: a.completedAt
              ? a.completedAt instanceof Date
                ? a.completedAt.toISOString()
                : new Date(a.completedAt).toISOString()
              : undefined,
            addedBy: a.addedBy,
            pointsAwarded: a.pointsAwarded,
          }));
        }
      }
    }
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) {
      throw err;
    }
    console.error("Error loading student dashboard:", err);
  }

  const officerBroadcastsRes = await getOfficerBroadcastsForRecipient({
    unreadOnly: true,
  });

  return (
    <div className="min-h-screen bg-stone-50 pb-16">
      <OfficerAnnouncementPopup
        recipientId={session.userId}
        initialUnreadBroadcasts={officerBroadcastsRes.broadcasts}
      />
      <StudentDashboardView
        studentName={studentName}
        totalPoints={totalPoints}
        upcomingSessions={upcomingSessions}
        goalsData={goalsData}
        initialTasks={tasks}
      />
    </div>
  );
}
