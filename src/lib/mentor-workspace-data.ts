import mongoose from "mongoose";
import { connectDB, isDatabaseUnavailableError, toPlainDatabaseError } from "@/lib/db";
import { MAX_MENTEES_PER_MENTOR } from "@/lib/config";
import {
  Session,
  Mentorship,
  MentorshipRequest,
  MentorCapacity,
} from "@/lib/models/Mentorship";
import { MentorSession } from "@/lib/models/MentorSession";
import { MentorTask, Action } from "@/lib/models/Tasks";
import { SharedNote } from "@/lib/models/Communication";
import { StudentProfile } from "@/lib/models/User";
import {
  getCachedUser,
  getCachedMentorProfile,
  getCachedPendingRequestsCount,
} from "@/lib/dal";
import { calculateSessionInterval } from "@/lib/utils/scheduling";
import {
  serializeStudentProjects,
  serializeStudentExperience,
  serializeCodingProfiles,
  serializeSocialLinks,
  serializeOtherLinks,
} from "@/lib/utils/profile-serialization";
import type { StudentCareerProfileViewData } from "@/actions/profile";
import type {
  MentorUpcomingSession,
  MentorAdminTask,
  OfficerIntakeLockInfo,
} from "@/app/(app)/mentor/dashboard/_components/mentor-dashboard-view";
import type { ActiveMenteeOption } from "@/app/(app)/mentor/_components/schedule-session-modal";
import type { ActiveMenteeItem } from "@/app/(app)/mentor/mentees/_components/mentor-mentees-view";
import type { MenteeReportData } from "@/app/(app)/mentor/mentees/_components/mentee-report-modal";
import type { PendingRequestItem } from "@/app/(app)/mentor/requests/_components/mentor-requests-list";
import type { MentorSessionItem } from "@/app/(app)/mentor/sessions/_components/mentor-sessions-view";

export interface MentorWorkspaceData {
  mentorName: string;
  mentorHeadline: string;
  activeMenteesCount: number;
  maxMenteesLimit: number;
  isIntakePaused: boolean;
  pendingRequestsCount: number;
  intakeLock?: OfficerIntakeLockInfo;
  upcomingSession: MentorUpcomingSession | null;
  tasks: MentorAdminTask[];
  activeMenteeOptions: ActiveMenteeOption[];
  menteesList: ActiveMenteeItem[];
  pendingRequests: PendingRequestItem[];
  sessions: MentorSessionItem[];
}

export async function loadMentorWorkspaceData(
  mentorId: string
): Promise<MentorWorkspaceData> {
  await connectDB();

  let mentorName = "Mentor";
  let mentorHeadline = "Alumni Mentor";
  let activeMenteesCount = 0;
  let maxMenteesLimit = MAX_MENTEES_PER_MENTOR;
  let isIntakePaused = false;
  let pendingRequestsCount = 0;
  let intakeLock: OfficerIntakeLockInfo | undefined;
  let upcomingSession: MentorUpcomingSession | null = null;
  let tasks: MentorAdminTask[] = [];
  const activeMenteeOptions: ActiveMenteeOption[] = [];
  const menteesList: ActiveMenteeItem[] = [];
  const pendingRequests: PendingRequestItem[] = [];
  const sessions: MentorSessionItem[] = [];

  try {
    const now = new Date();
    const ONE_HOUR_MS = 60 * 60 * 1000;
    const nowMs = now.getTime();

    const [
      user,
      mp,
      capacity,
      rawMentorships,
      pendingCount,
      rawRequests,
      rawSessions,
      rawMentorSessions,
      dbTasks,
    ] = await Promise.all([
      getCachedUser(mentorId),
      getCachedMentorProfile(mentorId),
      MentorCapacity.findOne({ mentorId }).lean(),
      Mentorship.find({
        mentorId,
        status: "active",
        isDeleted: { $ne: true },
      })
        .sort({ startDate: -1 })
        .populate("studentId", "name email studentProfile avatarUrl")
        .lean(),
      getCachedPendingRequestsCount(mentorId),
      MentorshipRequest.find({
        mentorId,
        status: "pending",
      })
        .sort({ createdAt: -1 })
        .populate({
          path: "studentId",
          select: "name _id studentProfile",
        })
        .lean(),
      Session.find({
        mentorId,
        isDeleted: { $ne: true },
      })
        .populate("menteeId", "name studentProfile email avatarUrl")
        .sort({ date: 1 })
        .lean(),
      MentorSession.find({ mentorId })
        .populate("menteeIds", "name studentProfile email avatarUrl")
        .sort({ startTime: 1 })
        .lean(),
      MentorTask.find({
        mentorId,
        isDeleted: { $ne: true },
        $or: [{ studentId: { $exists: false } }, { studentId: null }],
      })
        .populate({
          path: "linkedMenteeId",
          select: "name",
          strictPopulate: false,
        })
        .sort({ dueDate: 1 })
        .lean(),
    ]);

    if (user) {
      mentorName =
        user.name || (user.email ? user.email.split("@")[0] : "Mentor");
      if (mp?.headline) {
        mentorHeadline = mp.headline;
      } else if (user.mentorProfile?.headline) {
        mentorHeadline = user.mentorProfile.headline;
      } else if (mp?.jobTitle && mp?.company) {
        mentorHeadline = `${mp.jobTitle} @ ${mp.company}`;
      } else if (user.mentorProfile?.jobTitle && user.mentorProfile?.company) {
        mentorHeadline = `${user.mentorProfile.jobTitle} @ ${user.mentorProfile.company}`;
      }
    }

    if (capacity?.maxMentees && capacity.maxMentees > 0) {
      maxMenteesLimit = Math.min(capacity.maxMentees, MAX_MENTEES_PER_MENTOR);
    }
    activeMenteesCount = capacity?.activeMentees ?? rawMentorships.length;
    pendingRequestsCount = pendingCount;
    isIntakePaused = Boolean(
      capacity &&
        (capacity.acceptingRequests === false || capacity.status === "paused")
    );
    if (isIntakePaused && capacity?.pauseSource === "officer") {
      intakeLock = {
        stoppedByOfficer: true,
        reason: capacity.pauseReason || undefined,
        stoppedByName: capacity.pausedByName || undefined,
        stoppedAt: capacity.pausedAt
          ? new Date(capacity.pausedAt).toISOString()
          : undefined,
      };
    }

    // Batch fetch StudentProfiles for both active mentees and incoming pending requests
    const menteeUserIds = rawMentorships
      .map((m) => {
        const studentObj = m.studentId as unknown as Record<
          string,
          unknown
        > | null;
        return studentObj?._id ? String(studentObj._id) : null;
      })
      .filter(Boolean) as string[];

    const requestStudentIds = rawRequests
      .map((req) => {
        const studentObj = req.studentId as unknown as Record<
          string,
          unknown
        > | null;
        return studentObj?._id ? String(studentObj._id) : null;
      })
      .filter(Boolean) as string[];

    const allProfileUserIds = Array.from(
      new Set([...menteeUserIds, ...requestStudentIds])
    );

    const sessionIds = rawSessions.map((s) => s._id);

    const [studentProfiles, rawTasksForMentees, rawNotes] = await Promise.all([
      allProfileUserIds.length > 0
        ? StudentProfile.find({ userId: { $in: allProfileUserIds } }).lean()
        : Promise.resolve([]),
      menteeUserIds.length > 0 && mongoose.Types.ObjectId.isValid(mentorId)
        ? Action.find({
            mentorId: new mongoose.Types.ObjectId(mentorId),
            studentId: {
              $in: menteeUserIds
                .filter((id) => mongoose.Types.ObjectId.isValid(id))
                .map((id) => new mongoose.Types.ObjectId(id)),
            },
            isDeleted: { $ne: true },
          })
            .sort({ createdAt: -1 })
            .lean()
        : Promise.resolve([]),
      sessionIds.length > 0
        ? SharedNote.find({
            mentorId,
            sessionId: { $in: sessionIds },
          }).lean()
        : Promise.resolve([]),
    ]);

    const profileMap = new Map<string, Record<string, unknown>>(
      studentProfiles.map((p) => [
        String(p.userId),
        p as unknown as Record<string, unknown>,
      ])
    );

    const notesBySessionId = new Map<string, Record<string, unknown>>();
    for (const n of rawNotes) {
      if (n.sessionId) {
        notesBySessionId.set(
          String(n.sessionId),
          n as unknown as Record<string, unknown>
        );
      }
    }

    // Build active mentee options + full dossier cards
    for (const m of rawMentorships) {
      const studentObj = m.studentId as unknown as Record<
        string,
        unknown
      > | null;
      if (!studentObj || !studentObj._id) continue;

      const studentUserId = String(studentObj._id);
      const embedded = (studentObj.studentProfile || {}) as Record<
        string,
        unknown
      >;
      const sp = profileMap.get(studentUserId) || null;

      const avatarUrl =
        (sp?.avatarUrl as string) ||
        (studentObj.avatarUrl as string) ||
        (embedded.avatarUrl as string | undefined);
      const bannerUrl =
        (sp?.bannerUrl as string) || (embedded.bannerUrl as string | undefined);
      const major =
        (sp?.major as string) ||
        (embedded.major as string) ||
        "Computer Science";
      const bio = (sp?.bio as string) || (embedded.bio as string | undefined);
      const graduationYear =
        (sp?.graduationYear as number) ??
        (embedded.graduationYear as number) ??
        new Date().getFullYear() + 2;
      const cgpa =
        (sp?.cgpa as number) ?? (embedded.cgpa as number) ?? undefined;
      const totalPoints =
        (sp?.totalPoints as number) ?? (embedded.totalPoints as number) ?? 0;
      const skills =
        ((sp?.skills as string[]) || (embedded.skills as string[]) || []);
      const projects = serializeStudentProjects(
        (sp?.projects as unknown[]) || (embedded.projects as unknown[]) || []
      );
      const experience = serializeStudentExperience(
        (sp?.experience as unknown[]) ||
          (embedded.experience as unknown[]) ||
          []
      );
      const targetIndustries =
        ((sp?.targetIndustries as string[]) ||
          (embedded.targetIndustries as string[]) ||
          []);
      const skillsToDevelop =
        ((sp?.skillsToDevelop as string[]) ||
          (embedded.skillsToDevelop as string[]) ||
          []);
      const codingProfiles = serializeCodingProfiles(
        (sp?.codingProfiles as unknown[]) ||
          (embedded.codingProfiles as unknown[]) ||
          []
      );
      const socialLinks = serializeSocialLinks(
        (sp?.socialLinks as unknown[]) ||
          (embedded.socialLinks as unknown[]) ||
          []
      );
      const otherLinks = serializeOtherLinks(
        (sp?.otherLinks as unknown[]) ||
          (embedded.otherLinks as unknown[]) ||
          []
      );

      activeMenteeOptions.push({
        id: studentUserId,
        name: (studentObj.name as string) || "Student Mentee",
        major,
        avatarUrl,
      });

      const studentTasks = rawTasksForMentees
        .filter((t) => String(t.studentId) === studentUserId)
        .map((t) => ({
          id: String(t._id),
          title: t.title,
          dueDate: t.dueDate
            ? new Date(t.dueDate).toISOString()
            : new Date().toISOString(),
          completed: Boolean(t.completed),
          completedAt: t.completedAt
            ? new Date(t.completedAt).toISOString()
            : undefined,
          pointsAwarded: Boolean(t.pointsAwarded),
        }));

      const studentSessions = rawSessions
        .filter(
          (s) =>
            Boolean(s.isAllMentees) || String(s.menteeId) === studentUserId
        )
        .map((s) => {
          const noteObj = notesBySessionId.get(String(s._id));
          return {
            id: String(s._id),
            title: s.title || "Mentoring Session",
            date: s.date
              ? new Date(s.date).toISOString()
              : new Date().toISOString(),
            time: s.time || "12:00 PM",
            durationMinutes: s.durationMinutes || 45,
            status: (s.status || "scheduled") as
              | "scheduled"
              | "completed"
              | "cancelled",
            isCohort: Boolean(s.isAllMentees),
            location: s.location || undefined,
            attachedNote: noteObj
              ? {
                  id: String(noteObj._id),
                  title: (noteObj.title as string) || "Session Notes",
                  fileName: (noteObj.fileName as string) || undefined,
                  fileType: (noteObj.fileType as string) || undefined,
                  fileUrl: (noteObj.fileUrl as string) || undefined,
                  fileSize: (noteObj.fileSize as number) || undefined,
                }
              : undefined,
          };
        });

      const totalTasks = studentTasks.length;
      const completedTasks = studentTasks.filter((t) => t.completed).length;
      const pendingTasks = totalTasks - completedTasks;
      const completionRate =
        totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

      const totalSessions = studentSessions.length;
      const completedSessions = studentSessions.filter(
        (s) => s.status === "completed"
      ).length;
      const scheduledSessions = studentSessions.filter(
        (s) => s.status === "scheduled"
      ).length;
      const totalMinutesMentored = studentSessions
        .filter((s) => s.status === "completed")
        .reduce((sum, s) => sum + (s.durationMinutes || 45), 0);

      const report: MenteeReportData = {
        totalTasks,
        completedTasks,
        pendingTasks,
        completionRate,
        tasks: studentTasks,
        totalSessions,
        completedSessions,
        scheduledSessions,
        totalMinutesMentored,
        sessions: studentSessions,
      };

      menteesList.push({
        id: studentUserId,
        mentorshipId: String(m._id),
        name: (studentObj.name as string) || "Student Mentee",
        email: studentObj.email as string | undefined,
        avatarUrl,
        major,
        graduationYear,
        startDate: m.startDate
          ? new Date(m.startDate).toISOString()
          : new Date().toISOString(),
        careerProfile: {
          studentId: studentUserId,
          name: (studentObj.name as string) || "Student Mentee",
          avatarUrl,
          bannerUrl,
          bio,
          major,
          graduationYear,
          cgpa,
          totalPoints,
          skills,
          projects,
          experience,
          targetIndustries,
          skillsToDevelop,
          codingProfiles,
          socialLinks,
          otherLinks,
        },
        report,
      });
    }

    // Build incoming pending requests
    for (const req of rawRequests) {
      const studentObj = req.studentId as unknown as Record<
        string,
        unknown
      > | null;
      const studentUserId = studentObj?._id ? String(studentObj._id) : "";
      const embedded = (studentObj?.studentProfile || {}) as Record<
        string,
        unknown
      >;
      const sp = studentUserId ? profileMap.get(studentUserId) || null : null;

      const avatarUrl =
        (sp?.avatarUrl as string) || (embedded.avatarUrl as string | undefined);
      const bannerUrl =
        (sp?.bannerUrl as string) || (embedded.bannerUrl as string | undefined);
      const major =
        (sp?.major as string) ||
        (embedded.major as string) ||
        "Computer Science & Engineering";
      const bio = (sp?.bio as string) || (embedded.bio as string | undefined);
      const graduationYear =
        (sp?.graduationYear as number) ??
        (embedded.graduationYear as number) ??
        new Date().getFullYear() + 2;
      const cgpa =
        (sp?.cgpa as number) ?? (embedded.cgpa as number) ?? undefined;
      const totalPoints =
        (sp?.totalPoints as number) ?? (embedded.totalPoints as number) ?? 0;
      const skills: string[] =
        ((sp?.skills as string[]) || (embedded.skills as string[]) || []);
      const projects: StudentCareerProfileViewData["projects"] =
        serializeStudentProjects(
          (sp?.projects as unknown[]) || (embedded.projects as unknown[]) || []
        );
      const experience: StudentCareerProfileViewData["experience"] =
        serializeStudentExperience(
          (sp?.experience as unknown[]) ||
            (embedded.experience as unknown[]) ||
            []
        );
      const targetIndustries =
        ((sp?.targetIndustries as string[]) ||
          (embedded.targetIndustries as string[]) ||
          []);
      const skillsToDevelop =
        ((sp?.skillsToDevelop as string[]) ||
          (embedded.skillsToDevelop as string[]) ||
          []);
      const codingProfiles = serializeCodingProfiles(
        (sp?.codingProfiles as unknown[]) ||
          (embedded.codingProfiles as unknown[]) ||
          []
      );
      const socialLinks = serializeSocialLinks(
        (sp?.socialLinks as unknown[]) ||
          (embedded.socialLinks as unknown[]) ||
          []
      );
      const otherLinks = serializeOtherLinks(
        (sp?.otherLinks as unknown[]) ||
          (embedded.otherLinks as unknown[]) ||
          []
      );

      const studentName = (studentObj?.name as string) || "Student Mentee";

      pendingRequests.push({
        id: String(req._id),
        studentId: studentUserId,
        studentName,
        studentAvatarUrl: avatarUrl,
        studentMajor: major,
        studentBio: bio,
        message:
          req.message ||
          "Hello! I would value your guidance on systems engineering.",
        createdAt: new Date(req.createdAt).toISOString(),
        careerProfile: {
          studentId: studentUserId,
          name: studentName,
          avatarUrl,
          bannerUrl,
          bio,
          major,
          graduationYear,
          cgpa,
          totalPoints,
          skills,
          projects,
          experience,
          targetIndustries,
          skillsToDevelop,
          codingProfiles,
          socialLinks,
          otherLinks,
        },
      });
    }

    // Build unified sessions list & determine next upcoming session
    for (const s of rawSessions) {
      const menteeObj = s.menteeId as unknown as Record<string, unknown> | null;
      const isCohort = Boolean(s.isAllMentees || !s.menteeId);
      let menteeName = isCohort
        ? "All Active Mentees (Cohort)"
        : "Open Mentorship Call";
      let menteeMajor = isCohort
        ? `Cohort (${activeMenteeOptions.length} Mentees)`
        : "General Check-In";
      let menteeAvatarUrl: string | undefined;

      if (menteeObj && menteeObj._id) {
        menteeName = (menteeObj.name as string) || "Student Mentee";
        const embeddedSp = (menteeObj.studentProfile || {}) as Record<
          string,
          unknown
        >;
        menteeAvatarUrl =
          (menteeObj.avatarUrl as string) ||
          (embeddedSp.avatarUrl as string | undefined);
        menteeMajor = (embeddedSp.major as string) || "Computer Science";
      }

      const { start: sessionStart, end: sessionEnd } = calculateSessionInterval(
        s.date,
        s.time,
        s.durationMinutes || 45
      );
      const cutoffTimeMs = sessionEnd.getTime() + ONE_HOUR_MS;
      const canEditMaterials =
        nowMs <= cutoffTimeMs && s.status !== "cancelled";

      const noteObj = notesBySessionId.get(String(s._id));
      const attachedNote = noteObj
        ? {
            id: String(noteObj._id),
            title: (noteObj.title as string) || "Session Notes",
            content: (noteObj.content as string) || "",
            fileUrl: (noteObj.fileUrl as string) || undefined,
            fileName: (noteObj.fileName as string) || undefined,
            fileType: (noteObj.fileType as string) || undefined,
            fileSize: (noteObj.fileSize as number) || undefined,
          }
        : undefined;

      sessions.push({
        id: String(s._id),
        menteeId: s.menteeId ? String(menteeObj?._id || s.menteeId) : null,
        menteeName,
        menteeMajor,
        menteeAvatarUrl,
        title: s.title,
        date: !Number.isNaN(sessionStart.getTime())
          ? sessionStart.toISOString()
          : s.date && !Number.isNaN(new Date(s.date).getTime())
          ? new Date(s.date).toISOString()
          : new Date().toISOString(),
        time: s.time,
        durationMinutes: s.durationMinutes || 45,
        location: s.location || "",
        status: s.status || "scheduled",
        isCohort,
        attachedNote,
        editCutoffTime: new Date(cutoffTimeMs).toISOString(),
        canEditMaterials,
      });
    }

    for (const ms of rawMentorSessions) {
      const alreadyIncluded = sessions.some(
        (existing) =>
          (ms.meetingLink && existing.location === ms.meetingLink) ||
          existing.id === String(ms._id)
      );
      if (alreadyIncluded) continue;

      const isCohort = ms.menteeIds.length > 1 || ms.menteeIds.length === 0;
      const firstMentee =
        Array.isArray(ms.menteeIds) && ms.menteeIds.length > 0
          ? (ms.menteeIds[0] as unknown as Record<string, unknown>)
          : null;
      const embeddedSp = (firstMentee?.studentProfile || {}) as Record<
        string,
        unknown
      >;
      const addCount = ms.menteeIds.length - 1;
      const firstMenteeName = (firstMentee?.name as string) || "Mentee";

      const msEnd = ms.endTime ? new Date(ms.endTime) : new Date();
      const msStart = ms.startTime ? new Date(ms.startTime) : new Date();
      const msCutoffMs =
        (Number.isNaN(msEnd.getTime()) ? Date.now() : msEnd.getTime()) +
        ONE_HOUR_MS;
      const canEditMaterials =
        nowMs <= msCutoffMs && ms.status !== "cancelled";

      sessions.push({
        id: String(ms._id),
        menteeId: firstMentee ? String(firstMentee._id) : null,
        menteeName: isCohort
          ? `All Active Mentees (${ms.menteeIds.length} Mentees)`
          : addCount > 0
          ? `${firstMenteeName} (+${addCount} more)`
          : firstMenteeName,
        menteeMajor: isCohort
          ? "Cohort Mentoring"
          : (embeddedSp.major as string) || "Alma Mentee",
        menteeAvatarUrl: isCohort
          ? undefined
          : (firstMentee?.avatarUrl as string) ||
            (embeddedSp.avatarUrl as string | undefined),
        title:
          ms.topic ||
          (isCohort
            ? "Cohort Mentoring Session"
            : "1:1 Mentoring Consultation"),
        date: Number.isNaN(msStart.getTime())
          ? new Date().toISOString()
          : msStart.toISOString(),
        time: (Number.isNaN(msStart.getTime())
          ? new Date()
          : msStart
        ).toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        }),
        durationMinutes: ms.durationMinutes,
        location: ms.meetingLink,
        status: ms.status,
        isCohort,
        editCutoffTime: new Date(msCutoffMs).toISOString(),
        canEditMaterials,
      });
    }

    sessions.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    const nextMentorSessionDoc = rawMentorSessions.find((ms) => {
      if (ms.status !== "scheduled" || !ms.startTime) return false;
      const startMs = new Date(ms.startTime).getTime();
      const endMs = ms.endTime
        ? new Date(ms.endTime).getTime()
        : startMs + (ms.durationMinutes || 45) * 60 * 1000;
      return endMs >= nowMs;
    });
    const nextSessionDoc = rawSessions.find((s) => {
      if (s.status !== "scheduled" || !s.date) return false;
      const { end } = calculateSessionInterval(
        s.date,
        s.time,
        s.durationMinutes || 45
      );
      return end.getTime() >= nowMs;
    });

    const nextMsStart = nextMentorSessionDoc?.startTime
      ? new Date(nextMentorSessionDoc.startTime).getTime()
      : Infinity;
    const nextLegacyStart = nextSessionDoc?.date
      ? calculateSessionInterval(
          nextSessionDoc.date,
          nextSessionDoc.time,
          nextSessionDoc.durationMinutes || 45
        ).start.getTime()
      : Infinity;

    if (nextMentorSessionDoc && nextMsStart <= nextLegacyStart) {
      const firstMentee =
        Array.isArray(nextMentorSessionDoc.menteeIds) &&
        nextMentorSessionDoc.menteeIds.length > 0
          ? (nextMentorSessionDoc.menteeIds[0] as unknown as Record<
              string,
              unknown
            >)
          : null;
      const menteeProfile = (firstMentee?.studentProfile || {}) as Record<
        string,
        unknown
      >;
      const additionalCount = nextMentorSessionDoc.menteeIds.length - 1;
      const menteeNameStr = (firstMentee?.name as string) || "Mentee";

      upcomingSession = {
        id: String(nextMentorSessionDoc._id),
        title: nextMentorSessionDoc.topic || "1:1 Mentoring Consultation",
        date: nextMentorSessionDoc.startTime.toISOString(),
        time: nextMentorSessionDoc.startTime.toLocaleTimeString("en-US", {
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        }),
        location: nextMentorSessionDoc.meetingLink,
        menteeName:
          additionalCount > 0
            ? `${menteeNameStr} (+${additionalCount} more)`
            : menteeNameStr,
        menteeAvatarUrl:
          (menteeProfile?.avatarUrl as string) ||
          (firstMentee?.avatarUrl as string) ||
          undefined,
        menteeHeadline: (menteeProfile?.major as string)
          ? `${menteeProfile.major} · Class of ${menteeProfile.graduationYear || 2026}`
          : "Student Mentee · Alma Fellow",
        prerequisites: [
          "Review mutual goals",
          "Prepare session discussion items",
        ],
      };
    } else if (nextSessionDoc) {
      const menteeObj = nextSessionDoc.menteeId as unknown as Record<
        string,
        unknown
      > | null;
      const menteeProfile = (menteeObj?.studentProfile || {}) as Record<
        string,
        unknown
      >;
      const { start: nextLegacyDate } = calculateSessionInterval(
        nextSessionDoc.date,
        nextSessionDoc.time,
        nextSessionDoc.durationMinutes || 45
      );

      upcomingSession = {
        id: String(nextSessionDoc._id),
        title: nextSessionDoc.title,
        date: nextLegacyDate.toISOString(),
        time: nextSessionDoc.time,
        location: nextSessionDoc.location,
        menteeName: (menteeObj?.name as string) || "Mentee",
        menteeAvatarUrl: menteeProfile?.avatarUrl as string | undefined,
        menteeHeadline: (menteeProfile?.major as string)
          ? `${menteeProfile.major} · Class of ${menteeProfile.graduationYear || 2026}`
          : "Student Mentee · Alma Fellow",
        prerequisites: nextSessionDoc.prerequisites || [],
      };
    }

    if (dbTasks.length > 0) {
      tasks = dbTasks.map((t) => {
        const menteeRef = t.linkedMenteeId as unknown as {
          _id?: unknown;
          name?: string;
        } | null;
        return {
          id: String(t._id),
          title: t.title,
          description: t.description,
          dueDate: t.dueDate.toISOString(),
          completed: t.completed,
          completedAt: t.completedAt?.toISOString(),
          linkedMenteeId: menteeRef?._id ? String(menteeRef._id) : undefined,
          linkedMenteeName: menteeRef?.name || undefined,
        };
      });
    }
  } catch (err) {
    if (isDatabaseUnavailableError(err)) throw toPlainDatabaseError(err);
    console.error("Error loading unified mentor workspace data:", err);
  }

  return {
    mentorName,
    mentorHeadline,
    activeMenteesCount,
    maxMenteesLimit,
    isIntakePaused,
    pendingRequestsCount,
    intakeLock,
    upcomingSession,
    tasks,
    activeMenteeOptions,
    menteesList,
    pendingRequests,
    sessions,
  };
}
