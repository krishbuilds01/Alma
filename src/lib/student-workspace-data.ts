import mongoose from "mongoose";
import { connectDB, isDatabaseUnavailableError, toPlainDatabaseError } from "@/lib/db";
import { Session, Mentorship, MentorshipRequest } from "@/lib/models/Mentorship";
import { MentorSession } from "@/lib/models/MentorSession";
import { MentorProfile } from "@/lib/models/User";
import { Goal, Action } from "@/lib/models/Tasks";
import { Feedback } from "@/lib/models/Feedback";
import { SharedNote } from "@/lib/models/Communication";
import { serializeSession } from "@/lib/session-service";
import { calculateSessionInterval } from "@/lib/utils/scheduling";
import {
  evaluateSessionRatingWindow,
  type SessionRatingStatus,
} from "@/lib/utils/session-rating";
import {
  fetchStudent12MonthAnalytics,
  type StudentAnalyticsOverview,
} from "@/lib/utils/analytics";
import {
  getCachedUser,
  getCachedStudentProfile,
  getCachedActiveMentorships,
} from "@/lib/dal";
import type {
  UpcomingSessionData,
  GoalProgressData,
  DashboardTaskItem,
} from "@/app/(app)/student/dashboard/_components/student-dashboard-view";
import type { ActiveMentorshipData } from "@/app/(app)/student/mentorship/_components/student-mentorship-hub-view";

export interface StudentPendingRequestItem {
  id: string;
  mentorName: string;
  mentorCompany: string;
  mentorRole: string;
  requestedAt: string;
  message?: string;
}

export interface StudentWorkspaceData {
  studentName: string;
  totalPoints: number;
  upcomingSessions: UpcomingSessionData[];
  goalsData: GoalProgressData;
  tasks: DashboardTaskItem[];
  activeMentorships: ActiveMentorshipData[];
  pendingRequests: StudentPendingRequestItem[];
  analytics: StudentAnalyticsOverview;
}

export async function loadStudentWorkspaceData(
  studentId: string,
  fallbackName?: string
): Promise<StudentWorkspaceData> {
  await connectDB();

  let studentName = fallbackName ? fallbackName.split(" ")[0] : "Student";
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
  let activeMentorships: ActiveMentorshipData[] = [];
  let pendingRequests: StudentPendingRequestItem[] = [];
  let analytics: StudentAnalyticsOverview = {
    totalPoints: 0,
    mentorTaskCompleteness: 0,
    studentTaskCompleteness: 0,
    overallCompletionRate: 0,
    completedMentorTasks: 0,
    totalMentorTasks: 0,
    completedStudentTasks: 0,
    totalStudentTasks: 0,
    momentumScore: 0,
    timeline: [],
  };

  try {
    const now = new Date();
    const nowMs = now.getTime();
    const lookbackWindow = new Date(nowMs - 24 * 60 * 60 * 1000);
    const studentObjectId = mongoose.Types.ObjectId.isValid(studentId)
      ? new mongoose.Types.ObjectId(studentId)
      : null;

    const studentMentorships = await getCachedActiveMentorships(studentId);
    const activeMentorIds = studentMentorships.map((m) => m.mentorId);

    const [
      user,
      sp,
      sessionDocs,
      mentorSessionDocs,
      dbGoals,
      dbActions,
      mentorshipDocs,
      analyticsData,
    ] = await Promise.all([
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
        $or: [{ menteeIds: studentId }, { mentorId: { $in: activeMentorIds } }],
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
      Mentorship.find({
        studentId: studentObjectId || studentId,
        status: "active",
        isDeleted: { $ne: true },
      })
        .populate("mentorId")
        .sort({ startDate: -1 })
        .lean(),
      fetchStudent12MonthAnalytics(studentId),
    ]);

    analytics = analyticsData;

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
        Action.insertMany(starterTasks).catch(() => {});
        studentActions = starterTasks as unknown as typeof dbActions;
      }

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
          seenLinkDateKeys.add(
            `${msDoc.meetingLink}::${startDateObj.toISOString().slice(0, 10)}`
          );
        }

        collectedSessions.push({
          _sortStartMs: startMs,
          id: idStr,
          title:
            msDoc.topic ||
            (isCohort ? "Cohort Mentoring Session" : "1:1 Mentoring Consultation"),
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
          mentorAvatarUrl:
            standaloneMp?.avatarUrl || (embeddedMp?.avatarUrl as string | undefined),
          mentorCompany:
            standaloneMp?.company || (embeddedMp?.company as string) || "Independent",
          mentorJobTitle:
            standaloneMp?.jobTitle || (embeddedMp?.jobTitle as string) || "Mentor",
          prerequisites: ["Review mutual goals", "Prepare session discussion items"],
        });
      }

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

        if (isNaN(endMs) || endMs < nowMs) continue;

        const dayKey = `${sDoc.location || ""}::${interval.start.toISOString().slice(0, 10)}`;
        if (sDoc.location && seenLinkDateKeys.has(dayKey)) continue;

        const isLinkAvailable = nowMs >= startMs - 15 * 60 * 1000;
        const mentorObj = sDoc.mentorId as unknown as Record<string, unknown> | null;
        const mentorUserId = mentorObj?._id
          ? String(mentorObj._id)
          : String(sDoc.mentorId || "");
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
          linkNotice: isLinkAvailable
            ? undefined
            : "Link available 15 minutes before session",
          mentorName: (mentorObj?.name as string) || "Alumni Mentor",
          mentorAvatarUrl:
            standaloneMp?.avatarUrl || (embeddedMp?.avatarUrl as string | undefined),
          mentorCompany:
            standaloneMp?.company || (embeddedMp?.company as string) || "Independent",
          mentorJobTitle:
            standaloneMp?.jobTitle || (embeddedMp?.jobTitle as string) || "Mentor",
          prerequisites: sDoc.prerequisites || [],
        });
      }

      collectedSessions.sort((a, b) => a._sortStartMs - b._sortStartMs);
      upcomingSessions = collectedSessions.map(
        ({ _sortStartMs: _ignored, ...rest }) => {
          void _ignored;
          return rest;
        }
      );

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

    // Active Mentorships Hub Data
    if (mentorshipDocs && mentorshipDocs.length > 0) {
      const hubMentorIds = mentorshipDocs
        .map((doc) => {
          const mentorUser = doc.mentorId as unknown as Record<string, unknown> | null;
          return mentorUser?._id ? String(mentorUser._id) : null;
        })
        .filter(Boolean) as string[];

      const standaloneProfiles =
        hubMentorIds.length > 0
          ? await MentorProfile.find({ userId: { $in: hubMentorIds } }).lean()
          : [];
      const hubProfileMap = new Map<string, Record<string, unknown>>(
        standaloneProfiles.map((p) => [
          String(p.userId),
          p as unknown as Record<string, unknown>,
        ])
      );

      activeMentorships = await Promise.all(
        mentorshipDocs.map(async (doc) => {
          const mentorUser = doc.mentorId as unknown as Record<string, unknown> | null;
          const mentorUserId = mentorUser?._id ? String(mentorUser._id) : "";
          const mentorObjectId = mongoose.Types.ObjectId.isValid(mentorUserId)
            ? new mongoose.Types.ObjectId(mentorUserId)
            : null;

          let mp = (mentorUser?.mentorProfile || {}) as Record<string, unknown>;
          if (mentorUserId) {
            const standaloneMp = hubProfileMap.get(mentorUserId);
            if (standaloneMp) mp = standaloneMp;
          }

          const startDateObj = doc.startDate ? new Date(doc.startDate) : new Date();
          const formattedStartDate = !isNaN(startDateObj.getTime())
            ? startDateObj.toLocaleDateString("en-US", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })
            : "Active Mentorship";

          const sharedNotes: ActiveMentorshipData["sharedNotes"] = [];
          const rawNotesForSessionLookup: Array<Record<string, unknown>> = [];

          if (mentorObjectId || mentorUserId) {
            try {
              const rawNotes = await SharedNote.find({
                mentorId: mentorObjectId || mentorUserId,
                createdAt: {
                  $gte: isNaN(startDateObj.getTime()) ? new Date(0) : startDateObj,
                },
                $or: [
                  ...(studentObjectId ? [{ menteeId: studentObjectId }] : []),
                  { menteeId: studentId },
                  { isAllMentees: true },
                  { menteeId: null, isAllMentees: { $ne: false } },
                  { menteeId: { $exists: false } },
                ],
              })
                .sort({ createdAt: -1 })
                .lean();

              for (const n of rawNotes) {
                rawNotesForSessionLookup.push(n as unknown as Record<string, unknown>);
                const noteCreated = n.createdAt ? new Date(n.createdAt) : new Date();
                sharedNotes.push({
                  id: String(n._id),
                  title: n.title || "Shared Note",
                  content: n.content || "",
                  createdAt: !isNaN(noteCreated.getTime())
                    ? noteCreated.toISOString()
                    : new Date().toISOString(),
                  fileUrl: (n.fileUrl as string) || undefined,
                  fileName: (n.fileName as string) || undefined,
                  fileType: (n.fileType as string) || undefined,
                  fileSize: (n.fileSize as number) || undefined,
                  sessionId: n.sessionId ? String(n.sessionId) : undefined,
                });
              }
            } catch (notesErr) {
              console.warn("Could not load shared notes for mentor:", mentorUserId, notesErr);
            }
          }

          const notesBySessionId = new Map<string, Record<string, unknown>>();
          for (const rn of rawNotesForSessionLookup) {
            if (rn.sessionId) {
              notesBySessionId.set(String(rn.sessionId), rn);
            }
          }

          let sessions: ActiveMentorshipData["sessions"] = [];

          if (mentorObjectId || mentorUserId) {
            try {
              const [rawSessions, rawMentorSessions] = await Promise.all([
                Session.find({
                  mentorId: mentorObjectId || mentorUserId,
                  $or: [
                    ...(studentObjectId ? [{ menteeId: studentObjectId }] : []),
                    { menteeId: studentId },
                    { isAllMentees: true },
                  ],
                  isDeleted: { $ne: true },
                })
                  .sort({ date: -1 })
                  .lean(),
                MentorSession.find({
                  mentorId: mentorObjectId || mentorUserId,
                  $or: [
                    ...(studentObjectId ? [{ menteeIds: studentObjectId }] : []),
                    { menteeIds: studentId },
                  ],
                })
                  .sort({ startTime: -1 })
                  .lean(),
              ]);

              const allSessionIds = [
                ...rawSessions.map((s) => s._id),
                ...rawMentorSessions.map((ms) => ms._id),
              ];

              const existingRatings =
                allSessionIds.length > 0 && studentObjectId
                  ? await Feedback.find({
                      submittedBy: studentObjectId,
                      sessionId: { $in: allSessionIds },
                    }).lean()
                  : [];

              const ratingBySessionId = new Map(
                existingRatings.map((r) => [
                  String(r.sessionId),
                  {
                    rating: r.rating,
                    comments: r.comments,
                    submittedAt: (r.submittedAt || r.createdAt || new Date()).toISOString(),
                  },
                ])
              );

              const nowTime = Date.now();
              const seenMeetingLinks = new Set<string>();
              const seenSessionIds = new Set<string>();

              sessions = rawSessions.map((s) => {
                const sessionDate = s.date ? new Date(s.date) : new Date();
                const isCohort = Boolean(s.isAllMentees);
                const noteObj = notesBySessionId.get(String(s._id));
                const { start: intervalStart, end: intervalEnd } =
                  calculateSessionInterval(
                    sessionDate,
                    s.time || "12:00 PM",
                    s.durationMinutes || 45
                  );
                const startMs = intervalStart.getTime();
                const endMs = intervalEnd.getTime();
                const isLinkAvailable = nowTime >= startMs - 15 * 60 * 1000;

                const idStr = String(s._id);
                seenSessionIds.add(idStr);
                if (s.location) seenMeetingLinks.add(s.location);

                const sessionStatus = (s.status || "scheduled") as
                  | "scheduled"
                  | "completed"
                  | "cancelled";
                const userRating = ratingBySessionId.get(idStr);
                const ratingEval = evaluateSessionRatingWindow({
                  sessionStatus,
                  endTimeMs: endMs,
                  hasUserRated: Boolean(userRating),
                  nowMs: nowTime,
                });

                return {
                  id: idStr,
                  title: s.title || "Mentoring Session",
                  date: !isNaN(sessionDate.getTime())
                    ? sessionDate.toLocaleDateString("en-US", {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })
                    : "Scheduled Session",
                  rawDate: !isNaN(sessionDate.getTime())
                    ? sessionDate.toISOString()
                    : new Date().toISOString(),
                  time: s.time || "12:00 PM",
                  durationMinutes: s.durationMinutes || 45,
                  location: isLinkAvailable ? s.location : null,
                  status: sessionStatus,
                  isCohort,
                  endTimeIso: new Date(endMs).toISOString(),
                  ratingStatus: ratingEval.status as SessionRatingStatus,
                  ratingDeadlineIso: ratingEval.deadlineIso,
                  userRating,
                  attachedNote: noteObj
                    ? {
                        id: String(noteObj._id),
                        title: (noteObj.title as string) || "Session Notes",
                        fileUrl: (noteObj.fileUrl as string) || undefined,
                        fileName: (noteObj.fileName as string) || undefined,
                        fileType: (noteObj.fileType as string) || undefined,
                        fileSize: (noteObj.fileSize as number) || undefined,
                      }
                    : undefined,
                };
              });

              for (const ms of rawMentorSessions) {
                const msIdStr = String(ms._id);
                if (
                  seenSessionIds.has(msIdStr) ||
                  (ms.meetingLink && seenMeetingLinks.has(ms.meetingLink))
                ) {
                  continue;
                }
                const msStart = new Date(ms.startTime);
                const msEnd = new Date(ms.endTime);
                const isCohort = ms.menteeIds.length > 1 || ms.menteeIds.length === 0;
                const isLinkAvailable = nowTime >= msStart.getTime() - 15 * 60 * 1000;
                const sessionStatus = (ms.status || "scheduled") as
                  | "scheduled"
                  | "completed"
                  | "cancelled";
                const userRating = ratingBySessionId.get(msIdStr);
                const ratingEval = evaluateSessionRatingWindow({
                  sessionStatus,
                  endTimeMs: msEnd.getTime(),
                  hasUserRated: Boolean(userRating),
                  nowMs: nowTime,
                });

                sessions.push({
                  id: msIdStr,
                  title:
                    ms.topic ||
                    (isCohort ? "Cohort Mentoring Session" : "1-on-1 Consultation"),
                  date: msStart.toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  }),
                  rawDate: msStart.toISOString(),
                  time: msStart.toLocaleTimeString("en-US", {
                    hour: "numeric",
                    minute: "2-digit",
                    hour12: true,
                  }),
                  durationMinutes: ms.durationMinutes || 45,
                  location: isLinkAvailable ? ms.meetingLink : null,
                  status: sessionStatus,
                  isCohort,
                  endTimeIso: msEnd.toISOString(),
                  ratingStatus: ratingEval.status as SessionRatingStatus,
                  ratingDeadlineIso: ratingEval.deadlineIso,
                  userRating,
                });
              }

              sessions.sort(
                (a, b) => new Date(b.rawDate).getTime() - new Date(a.rawDate).getTime()
              );
            } catch (sessionsErr) {
              console.warn("Could not load sessions for mentor:", mentorUserId, sessionsErr);
            }
          }

          let completedTasks: ActiveMentorshipData["completedTasks"] = [];
          let activeTasks: ActiveMentorshipData["activeTasks"] = [];

          try {
            const mentorQueryConditions: Array<Record<string, unknown>> = [];
            if (mentorObjectId) {
              mentorQueryConditions.push({ mentorId: mentorObjectId });
            }
            if (doc._id && mongoose.Types.ObjectId.isValid(String(doc._id))) {
              mentorQueryConditions.push({
                mentorshipId: new mongoose.Types.ObjectId(String(doc._id)),
              });
            }

            const [rawCompletedTasks, rawActiveTasks] = await Promise.all([
              Action.find({
                studentId: studentObjectId || studentId,
                ...(mentorQueryConditions.length > 0
                  ? { $or: mentorQueryConditions }
                  : { mentorId: null }),
                completed: true,
                isDeleted: { $ne: true },
              })
                .sort({ completedAt: -1, createdAt: -1 })
                .lean(),
              Action.find({
                studentId: studentObjectId || studentId,
                ...(mentorQueryConditions.length > 0
                  ? { $or: mentorQueryConditions }
                  : { mentorId: null }),
                completed: false,
                isDeleted: { $ne: true },
              })
                .sort({ dueDate: 1 })
                .lean(),
            ]);

            completedTasks = rawCompletedTasks.map((t) => ({
              id: String(t._id),
              title: t.title || "Task Item",
              completedAt: t.completedAt
                ? new Date(t.completedAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : undefined,
              addedBy: t.addedBy || "mentor",
            }));

            activeTasks = rawActiveTasks.map((t) => ({
              id: String(t._id),
              title: t.title || "Task Item",
              dueDate: t.dueDate
                ? new Date(t.dueDate).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : undefined,
              addedBy: t.addedBy || "mentor",
            }));
          } catch (tasksErr) {
            console.warn("Could not load tasks for mentor:", mentorUserId, tasksErr);
          }

          return {
            mentorshipId: String(doc._id),
            mentorId: mentorUserId,
            mentorName: (mentorUser?.name as string) || "Alumni Mentor",
            mentorCompany: (mp?.company as string) || "Partner Organization",
            mentorRole: (mp?.jobTitle as string) || "Alumni Mentor",
            mentorAvatarUrl:
              (mp?.avatarUrl as string) ||
              ((mentorUser?.mentorProfile as Record<string, unknown> | undefined)
                ?.avatarUrl as string | undefined),
            startDate: formattedStartDate,
            sharedNotes,
            completedTasks,
            activeTasks,
            sessions,
          };
        })
      );
    } else {
      const rawPending = await MentorshipRequest.find({
        studentId,
        status: "pending",
      })
        .populate("mentorId")
        .sort({ createdAt: -1 })
        .lean();

      if (rawPending && rawPending.length > 0) {
        const pendingMentorIds = rawPending
          .map((doc) => {
            const mentorUser = doc.mentorId as unknown as Record<string, unknown> | null;
            return mentorUser?._id ? String(mentorUser._id) : null;
          })
          .filter(Boolean) as string[];

        const pendingProfiles =
          pendingMentorIds.length > 0
            ? await MentorProfile.find({ userId: { $in: pendingMentorIds } }).lean()
            : [];
        const pendingProfileMap = new Map<string, Record<string, unknown>>(
          pendingProfiles.map((p) => [
            String(p.userId),
            p as unknown as Record<string, unknown>,
          ])
        );

        pendingRequests = rawPending.map((doc) => {
          const mentorUser = doc.mentorId as unknown as Record<string, unknown> | null;
          const mId = mentorUser?._id ? String(mentorUser._id) : "";
          let mp = (mentorUser?.mentorProfile || {}) as Record<string, unknown>;

          if (mId) {
            const standaloneMp = pendingProfileMap.get(mId);
            if (standaloneMp) mp = standaloneMp;
          }

          return {
            id: String(doc._id),
            mentorName: (mentorUser?.name as string) || "Alumni Mentor",
            mentorCompany: (mp?.company as string) || "Partner Organization",
            mentorRole: (mp?.jobTitle as string) || "Alumni Mentor",
            requestedAt: new Date(doc.createdAt).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            }),
            message: doc.message || undefined,
          };
        });
      }
    }
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) {
      throw err;
    }
    if (isDatabaseUnavailableError(err)) throw toPlainDatabaseError(err);
    console.error("Error loading student workspace data:", err);
  }

  return {
    studentName,
    totalPoints,
    upcomingSessions,
    goalsData,
    tasks,
    activeMentorships,
    pendingRequests,
    analytics,
  };
}
