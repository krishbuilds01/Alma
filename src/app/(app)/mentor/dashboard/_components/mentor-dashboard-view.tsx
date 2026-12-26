"use client";

import React, { useState, useMemo, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  Copy,
  Check,
  Pencil,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
import {
  toggleActionCompletion,
  createTaskAction,
  updateTaskAction,
  deleteTaskAction,
} from "@/actions/tasks";
import {
  acceptMentorshipRequest,
  declineMentorshipRequest,
} from "@/actions/mentorship";
import {
  categorizeTasks,
  isTaskExpired,
  formatDateForInput,
} from "@/lib/utils/tasks";
import {
  formatRelativeTaskDate,
  isSessionUpcoming,
  parseSessionInterval,
} from "@/lib/utils/session-time";
export { isTaskExpired };
import {
  ScheduleSessionModal,
  ActiveMenteeOption,
} from "../../_components/schedule-session-modal";
import {
  MentorMenteesView,
  ActiveMenteeItem,
} from "../../mentees/_components/mentor-mentees-view";
import {
  MentorRequestsList,
  PendingRequestItem,
} from "../../requests/_components/mentor-requests-list";
import { StudentCareerProfileModal } from "../../requests/_components/student-career-profile-modal";
import {
  MentorSessionsView,
  MentorSessionItem,
} from "../../sessions/_components/mentor-sessions-view";
import { MultiStepModal } from "@/components/shared/multi-step-modal";
import { SessionPrepChecklist } from "@/components/shared/session-prep-checklist";
import { ModalPortal } from "@/components/shared/modal-portal";
import { WorkspaceBookmarks } from "@/components/shared/workspace-bookmarks";
import { useToast } from "@/components/shared/toast-provider";
import { localDateString } from "@/lib/utils/local-date";

const ACTION_LINK_CLASS =
  "min-h-[44px] inline-flex items-center px-1 text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 decoration-primary-700/35 hover:decoration-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 rounded-md transition-colors cursor-pointer shrink-0";

const PLANNER_TASK_STEPS = [
  { id: "details", label: "Task" },
  { id: "deadline", label: "Deadline" },
];

function getOffsetIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localDateString(d);
}

function formatSessionShortDateTime(
  dateInput: string,
  timeString: string,
  durationMinutes?: number
): string {
  const { start } = parseSessionInterval(dateInput, timeString, durationMinutes || 45);
  if (Number.isNaN(start.getTime())) return "";
  const dateLabel = start.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const hh = String(start.getHours()).padStart(2, "0");
  const mm = String(start.getMinutes()).padStart(2, "0");
  return `${dateLabel} · ${hh}.${mm}`;
}

export type MentorWorkspaceTab = "overview" | "mentees" | "requests" | "sessions";

export interface MentorUpcomingSession {
  id: string;
  title: string;
  date: string; // ISO
  time: string;
  location: string; // video room link
  menteeName: string;
  menteeAvatarUrl?: string;
  menteeHeadline?: string;
  prerequisites: string[];
}

export interface MentorAdminTask {
  id: string;
  title: string;
  description?: string;
  dueDate: string; // ISO
  completed: boolean;
  completedAt?: string;
  linkedMenteeId?: string;
  linkedMenteeName?: string;
}

export interface OfficerIntakeLockInfo {
  stoppedByOfficer: boolean;
  reason?: string;
  stoppedByName?: string;
  stoppedAt?: string;
}

interface MentorDashboardViewProps {
  mentorName: string;
  mentorHeadline?: string;
  activeMenteesCount: number;
  maxMenteesLimit: number;
  isIntakePaused?: boolean;
  pendingRequestsCount: number;
  upcomingSession: MentorUpcomingSession | null;
  upcomingSessions?: MentorUpcomingSession[];
  initialTasks: MentorAdminTask[];
  mentorId?: string;
  activeMentees?: ActiveMenteeOption[];
  intakeLock?: OfficerIntakeLockInfo;
  initialTab?: MentorWorkspaceTab;
  menteesList?: ActiveMenteeItem[];
  pendingRequests?: PendingRequestItem[];
  sessions?: MentorSessionItem[];
}

/**
 * Retained export for compatibility with sibling/test imports.
 */
export function ProgressRing({
  percentage,
  size = 140,
  strokeWidth = 10,
  strokeColor = "#E56A13",
  trailColor = "#EFE7DA",
  showLabel = true,
}: {
  percentage: number;
  size?: number;
  strokeWidth?: number;
  strokeColor?: string;
  trailColor?: string;
  showLabel?: boolean;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(Math.max(percentage, 0), 100);
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="transform -rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={trailColor}
          strokeWidth={strokeWidth}
          fill="transparent"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="transparent"
        />
      </svg>
      <div className="absolute flex flex-col items-center justify-center text-center">
        <span className="text-xl font-semibold font-serif text-deep tabular-nums">
          {percentage}%
        </span>
        {showLabel && (
          <span className="text-[10px] text-muted mt-0.5">Completed</span>
        )}
      </div>
    </div>
  );
}

export function MentorDashboardView({
  mentorName,
  mentorHeadline = "Alumni Mentor",
  activeMenteesCount,
  maxMenteesLimit,
  isIntakePaused = false,
  pendingRequestsCount,
  upcomingSession,
  upcomingSessions,
  initialTasks,
  mentorId,
  activeMentees = [],
  intakeLock,
  initialTab = "overview",
  menteesList = [],
  pendingRequests = [],
  sessions = [],
}: MentorDashboardViewProps) {
  const { showToast } = useToast();
  const [workspaceTab, setWorkspaceTab] = useState<MentorWorkspaceTab>(initialTab);
  const [tasks, setTasks] = useState<MentorAdminTask[]>(initialTasks);
  const [requestsList, setRequestsList] = useState<PendingRequestItem[]>(pendingRequests);
  const [liveActiveCount, setLiveActiveCount] = useState(activeMenteesCount);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [scheduleTargetMenteeId, setScheduleTargetMenteeId] = useState<string | undefined>(undefined);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [copiedInviteUrl, setCopiedInviteUrl] = useState(false);

  // Interactive Overview states
  const [inspectingRequest, setInspectingRequest] = useState<PendingRequestItem | null>(null);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);
  const [checkedPrereqs, setCheckedPrereqs] = useState<Record<string, boolean>>({});
  const [activeSessionIndex, setActiveSessionIndex] = useState(0);
  const [nowMs, setNowMs] = useState<number | null>(null);

  const scheduledSessions = useMemo(
    () =>
      upcomingSessions && upcomingSessions.length > 0
        ? upcomingSessions
        : upcomingSession
        ? [upcomingSession]
        : [],
    [upcomingSessions, upcomingSession]
  );
  const safeSessionIndex =
    scheduledSessions.length > 0
      ? Math.min(activeSessionIndex, scheduledSessions.length - 1)
      : 0;
  const currentSession = scheduledSessions[safeSessionIndex] || null;
  const isPrevSessionDisabled = safeSessionIndex <= 0;
  const isNextSessionDisabled =
    safeSessionIndex >= scheduledSessions.length - 1;

  const handlePrevSession = () => {
    if (isPrevSessionDisabled) return;
    setCopiedLink(false);
    setActiveSessionIndex((prev) => Math.max(0, prev - 1));
  };

  const handleNextSession = () => {
    if (isNextSessionDisabled) return;
    setCopiedLink(false);
    setActiveSessionIndex((prev) =>
      Math.min(scheduledSessions.length - 1, prev + 1)
    );
  };

  // Inline quick-add task state
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskOffsetDays, setQuickTaskOffsetDays] = useState<number>(3);
  const [quickTaskMenteeId, setQuickTaskMenteeId] = useState<string>("");
  const [isQuickAddExpanded, setIsQuickAddExpanded] = useState(false);
  const [isQuickAdding, setIsQuickAdding] = useState(false);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const initTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 30_000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    setWorkspaceTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setTasks(initialTasks);
  }, [initialTasks]);

  useEffect(() => {
    setRequestsList(pendingRequests);
  }, [pendingRequests]);

  useEffect(() => {
    setLiveActiveCount(activeMenteesCount);
  }, [activeMenteesCount]);

  useEffect(() => {
    const handleQuickAction = (e: Event) => {
      const detail = (e as CustomEvent<{ type?: string; payload?: string }>).detail;
      if (!detail?.type) return;
      if (detail.type === "mentor-schedule") {
        setScheduleTargetMenteeId(undefined);
        setIsCreateModalOpen(true);
      } else if (detail.type === "mentor-tab" && detail.payload) {
        const nextTab = detail.payload as MentorWorkspaceTab;
        if (["overview", "mentees", "requests", "sessions"].includes(nextTab)) {
          setWorkspaceTab(nextTab);
          const nextUrl =
            nextTab === "overview"
              ? "/mentor/dashboard"
              : `/mentor/dashboard?tab=${nextTab}`;
          window.history.replaceState(null, "", nextUrl);
        }
      }
    };
    window.addEventListener("alma:quick-action", handleQuickAction);
    return () => window.removeEventListener("alma:quick-action", handleQuickAction);
  }, []);

  useEffect(() => {
    if (!isInviteModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsInviteModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isInviteModalOpen]);

  const switchWorkspaceTab = (tab: MentorWorkspaceTab) => {
    setWorkspaceTab(tab);
    if (typeof window !== "undefined") {
      const nextUrl =
        tab === "overview"
          ? "/mentor/dashboard"
          : `/mentor/dashboard?tab=${tab}`;
      window.history.replaceState(null, "", nextUrl);
    }
  };

  // New task modal state
  const [showAddForm, setShowAddForm] = useState(false);
  const [addTaskStep, setAddTaskStep] = useState(0);
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newDueDate, setNewDueDate] = useState(() => getOffsetIso(3));
  const [newLinkedMenteeId, setNewLinkedMenteeId] = useState<string>("");
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Edit task modal state
  const [editingTask, setEditingTask] = useState<MentorAdminTask | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editLinkedMenteeId, setEditLinkedMenteeId] = useState<string>("");

  // Daily planner filter tab
  const [taskTab, setTaskTab] = useState<"ongoing" | "completed" | "missed">("ongoing");

  const { ongoing, completed, missed } = useMemo(() => {
    return categorizeTasks(tasks);
  }, [tasks]);

  const displayedTasks = useMemo(() => {
    if (taskTab === "ongoing") {
      return [...ongoing].sort(
        (a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()
      );
    }
    if (taskTab === "completed") {
      return [...completed].sort((a, b) => {
        const timeA = a.completedAt
          ? new Date(a.completedAt).getTime()
          : new Date(a.dueDate).getTime();
        const timeB = b.completedAt
          ? new Date(b.completedAt).getTime()
          : new Date(b.dueDate).getTime();
        return timeB - timeA;
      });
    }
    return [...missed].sort(
      (a, b) => new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime()
    );
  }, [taskTab, ongoing, completed, missed]);

  const completedCount = completed.length;
  const totalCount = tasks.length;
  const percentage =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const handleToggle = async (taskId: string, currentCompleted: boolean) => {
    if (togglingId) return;
    setTogglingId(taskId);
    const nextState = !currentCompleted;

    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              completed: nextState,
              completedAt: nextState ? new Date().toISOString() : undefined,
            }
          : t
      )
    );

    try {
      const res = await toggleActionCompletion(taskId, nextState);
      if (!res.success) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, completed: currentCompleted } : t
          )
        );
        showNotice(res.error || "Failed to update task.", "error");
      }
    } catch {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId ? { ...t, completed: currentCompleted } : t
        )
      );
      showNotice("Network error while updating task.", "error");
    } finally {
      setTogglingId(null);
    }
  };

  const showNotice = (msg: string, variant: "success" | "error" | "info" = "success") => {
    showToast({ variant, message: msg });
  };

  const handleQuickAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickTaskTitle.trim();
    if (!trimmed || isQuickAdding) return;

    setIsQuickAdding(true);
    setAddError(null);
    const targetDueDate = getOffsetIso(quickTaskOffsetDays);

    try {
      const res = await createTaskAction({
        title: trimmed,
        dueDate: targetDueDate,
        mentorId,
        addedBy: "mentor",
        linkedMenteeId: quickTaskMenteeId || undefined,
      });
      if (res.success && res.task) {
        setTasks((prev) => [
          ...prev,
          {
            id: res.task!.id,
            title: res.task!.title,
            description: res.task!.description,
            dueDate: res.task!.dueDate,
            completed: res.task!.completed,
            linkedMenteeId: res.task!.linkedMenteeId,
            linkedMenteeName: res.task!.linkedMenteeName,
          },
        ]);
        setQuickTaskTitle("");
        setQuickTaskMenteeId("");
        setTaskTab("ongoing");
      } else {
        showNotice(res.error || "Failed to add task.", "error");
      }
    } catch {
      setAddError("Network error while adding task.");
    } finally {
      setIsQuickAdding(false);
    }
  };

  const handleInlineAcceptRequest = async (req: PendingRequestItem) => {
    if (processingRequestId) return;
    setProcessingRequestId(req.id);
    try {
      const result = await acceptMentorshipRequest(req.id);
      if (result.success) {
        setRequestsList((prev) => prev.filter((r) => r.id !== req.id));
        setLiveActiveCount((c) => c + 1);
        setInspectingRequest(null);
        showNotice(`Accepted ${req.studentName}. You can message them from Chat now.`);
      } else {
        showNotice(result.error || "Could not accept request.");
      }
    } catch {
      showNotice("Network error while accepting request.");
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleInlineDeclineRequest = async (req: PendingRequestItem) => {
    if (processingRequestId) return;
    setProcessingRequestId(req.id);
    try {
      const result = await declineMentorshipRequest(req.id);
      if (result.success) {
        setRequestsList((prev) => prev.filter((r) => r.id !== req.id));
        setInspectingRequest(null);
        showNotice(`Declined ${req.studentName}'s request.`);
      } else {
        showNotice(result.error || "Could not decline request.");
      }
    } catch {
      showNotice("Network error while declining request.");
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleOpenAddTaskModal = () => {
    setAddError(null);
    setAddTaskStep(0);
    setNewTitle("");
    setNewDescription("");
    setNewDueDate(getOffsetIso(3));
    setNewLinkedMenteeId(quickTaskMenteeId || "");
    setShowAddForm(true);
  };

  const handleAddTaskStepChange = (nextStep: number) => {
    setAddError(null);
    if (nextStep > addTaskStep && addTaskStep === 0 && !newTitle.trim()) {
      setAddError("Please enter a task title before continuing.");
      return;
    }
    setAddTaskStep(nextStep);
  };

  const handleCreateTask = async () => {
    if (!newTitle.trim() || !newDueDate) {
      setAddError("Please provide both a task title and a deadline.");
      return;
    }
    setAddError(null);
    setIsAdding(true);

    try {
      const res = await createTaskAction({
        title: newTitle.trim(),
        description: newDescription.trim() || undefined,
        dueDate: newDueDate,
        mentorId,
        addedBy: "mentor",
        linkedMenteeId: newLinkedMenteeId || undefined,
      });

      if (res.success && res.task) {
        setTasks((prev) => [
          ...prev,
          {
            id: res.task!.id,
            title: res.task!.title,
            description: res.task!.description,
            dueDate: res.task!.dueDate,
            completed: res.task!.completed,
            linkedMenteeId: res.task!.linkedMenteeId,
            linkedMenteeName: res.task!.linkedMenteeName,
          },
        ]);
        setNewTitle("");
        setNewDescription("");
        setNewDueDate(getOffsetIso(3));
        setNewLinkedMenteeId("");
        setShowAddForm(false);
        setTaskTab("ongoing");
      } else {
        showNotice(res.error || "Failed to add task.", "error");
      }
    } catch {
      setAddError("Network error while saving task.");
    } finally {
      setIsAdding(false);
    }
  };

  const handleOpenEdit = (task: MentorAdminTask) => {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditDescription(task.description || "");
    setEditDueDate(formatDateForInput(task.dueDate));
    setEditLinkedMenteeId(task.linkedMenteeId || "");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    if (!editTitle.trim() || !editDueDate) {
      showNotice("Task title and due date are required.", "error");
      return;
    }

    try {
      const res = await updateTaskAction(editingTask.id, {
        title: editTitle.trim(),
        description: editDescription.trim() || undefined,
        dueDate: editDueDate,
        linkedMenteeId: editLinkedMenteeId || null,
      });

      if (res.success && res.task) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === editingTask.id
              ? {
                  ...t,
                  title: res.task!.title,
                  description: res.task!.description,
                  dueDate: res.task!.dueDate,
                  linkedMenteeId: res.task!.linkedMenteeId,
                  linkedMenteeName: res.task!.linkedMenteeName,
                }
              : t
          )
        );
        setEditingTask(null);
        showNotice("Task updated.");
      } else {
        const msg = res.error || "Failed to update task.";
        showNotice(msg, "error");
      }
    } catch {
      showNotice("Network error updating task.", "error");
    }
  };

  const handleDeleteTask = async (task: MentorAdminTask) => {
    if (!confirm(`Are you sure you want to delete "${task.title}"?`)) {
      return;
    }

    setTasks((prev) => prev.filter((t) => t.id !== task.id));

    try {
      const res = await deleteTaskAction(task.id);
      if (!res.success) {
        setTasks((prev) => [...prev, task]);
        showNotice(res.error || "Failed to delete task.", "error");
      }
    } catch {
      setTasks((prev) => [...prev, task]);
      showNotice("Network error while deleting task.", "error");
    }
  };

  const handleCopy = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleCopyInviteLink = () => {
    const profilePath = mentorId ? `/profile/${mentorId}` : "/mentor/profile";
    const fullUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${profilePath}`
        : profilePath;
    navigator.clipboard.writeText(fullUrl);
    setCopiedInviteUrl(true);
    setTimeout(() => setCopiedInviteUrl(false), 2000);
  };

  const fieldContextLabel =
    mentorHeadline && mentorHeadline !== "Alumni Mentor"
      ? /^mentoring\b/i.test(mentorHeadline)
        ? mentorHeadline
        : `Mentoring in ${mentorHeadline}`
      : "Alumni Mentor";

  const menteeInitials = currentSession?.menteeName
    ? currentSession.menteeName
        .split(" ")
        .map((p) => p[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "ST";

  const openSeats = Math.max(0, maxMenteesLimit - liveActiveCount);
  const livePendingCount = Math.min(pendingRequestsCount, requestsList.length) || requestsList.length;

  const sessionDateObj = currentSession ? new Date(currentSession.date) : null;
  const sessionMonth = sessionDateObj
    ? sessionDateObj.toLocaleDateString("en-US", { month: "short" })
    : "";
  const sessionDay = sessionDateObj
    ? sessionDateObj.toLocaleDateString("en-US", { day: "numeric" })
    : "";
  const sessionWeekday = sessionDateObj
    ? sessionDateObj.toLocaleDateString("en-US", { weekday: "short" })
    : "";

  const sessionCountdown = useMemo(() => {
    if (!sessionDateObj || Number.isNaN(sessionDateObj.getTime())) return null;
    const now = new Date();
    const targetMidnight = new Date(
      sessionDateObj.getFullYear(),
      sessionDateObj.getMonth(),
      sessionDateObj.getDate()
    );
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round(
      (targetMidnight.getTime() - todayMidnight.getTime()) / (24 * 60 * 60 * 1000)
    );
    if (diffDays <= 0) return "Today";
    if (diffDays === 1) return "Tomorrow";
    return `In ${diffDays} days`;
  }, [sessionDateObj]);

  const isJoinLiveWindow = useMemo(() => {
    if (!currentSession || nowMs === null) return false;
    const matching = sessions.find((s) => s.id === currentSession.id);
    const { start, end } = parseSessionInterval(
      currentSession.date,
      currentSession.time,
      matching?.durationMinutes || 45
    );
    return nowMs >= start.getTime() - 15 * 60 * 1000 && nowMs <= end.getTime();
  }, [currentSession, sessions, nowMs]);

  const upcomingOverviewSessions = useMemo(
    () =>
      sessions
        .filter((s) => isSessionUpcoming(s, nowMs ?? undefined))
        .sort((a, b) => {
          const aStart = parseSessionInterval(
            a.date,
            a.time,
            a.durationMinutes || 45
          ).start.getTime();
          const bStart = parseSessionInterval(
            b.date,
            b.time,
            b.durationMinutes || 45
          ).start.getTime();
          const safeA = Number.isNaN(aStart) ? Number.POSITIVE_INFINITY : aStart;
          const safeB = Number.isNaN(bStart) ? Number.POSITIVE_INFINITY : bStart;
          return safeA - safeB;
        }),
    [sessions, nowMs]
  );
  const upcomingSessionsCount = upcomingOverviewSessions.length;

  const showQuickTaskOptions = isQuickAddExpanded || quickTaskTitle.trim().length > 0;
  const lockTasksToLeftColumn =
    upcomingOverviewSessions.length > 0 && requestsList.length === 0;

  const workspaceTabs: Array<{
    id: MentorWorkspaceTab;
    label: string;
    count?: number;
    highlight?: boolean;
  }> = [
    { id: "overview", label: "Overview" },
    { id: "mentees", label: "Mentees", count: liveActiveCount },
    {
      id: "requests",
      label: "Requests",
      count: livePendingCount,
      highlight: livePendingCount > 0,
    },
    { id: "sessions", label: "Sessions", count: upcomingSessionsCount },
  ];

  const mentorRailFooter = (
    <div className="bg-white/90 rounded-2xl border border-[#E6DDD0] p-4 space-y-2 shadow-[0_1px_2px_rgba(34,20,43,0.03)]">
      <Link
        href="/mentor/profile"
        className="block text-xs font-medium text-primary-700 hover:text-deep transition-colors"
      >
        Availability &amp; capacity &rarr;
      </Link>
      <Link
        href="/mentor/jobs"
        className="block text-xs font-medium text-body hover:text-deep transition-colors"
      >
        Post a referral &rarr;
      </Link>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* EDITORIAL WORKSPACE HEADER */}
      <header className="alma-enter pb-5 border-b border-[#E6DDD0]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-medium text-primary-700 truncate">
              {fieldContextLabel}
            </p>
            <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
              {`Welcome back, ${mentorName}`}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => switchWorkspaceTab("requests")}
              aria-label={`View mentorship requests (${livePendingCount} waiting)`}
              className={`min-h-[44px] inline-flex items-center gap-2 pl-4 pr-3 py-2 rounded-full border text-sm font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 ${
                workspaceTab === "requests"
                  ? "bg-[#FAF4EC] border-primary-600/60 text-deep"
                  : "bg-white hover:bg-[#FAF6F0] border-[#E6DDD0] text-deep"
              }`}
            >
              <span>Requests</span>
              <span
                className={`min-w-[20px] h-5 px-1.5 rounded-full inline-flex items-center justify-center text-[11px] font-semibold leading-none tabular-nums transition-colors ${
                  livePendingCount > 0
                    ? "bg-primary-600 text-white"
                    : "bg-[#EFE7DA] text-muted"
                }`}
              >
                {livePendingCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setScheduleTargetMenteeId(undefined);
                setIsCreateModalOpen(true);
              }}
              className="min-h-[44px] px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
            >
              Schedule session
            </button>
          </div>
        </div>
      </header>

      {/* WORKSPACE RAIL: VERTICAL BOOKMARKS + ACTIVE WORKSPACE PANEL*/}
      <div className="grid grid-cols-1 lg:grid-cols-[212px_minmax(0,1fr)] gap-6 items-start">
        <aside aria-label="Workspace navigation">
          <WorkspaceBookmarks
            items={workspaceTabs}
            activeId={workspaceTab}
            onSelect={switchWorkspaceTab}
            ariaLabel="Mentor Workspace Views"
            footer={mentorRailFooter}
          />
        </aside>

        <div className="min-w-0 space-y-6">
      {intakeLock?.stoppedByOfficer && workspaceTab === "overview" && (
        <div className="alma-enter p-4 sm:p-5 rounded-2xl bg-rose-50/90 border border-rose-200 text-xs text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 flex-1">
            <p className="font-semibold font-serif text-sm text-rose-950">
              Mentorship intake paused by Alumni Relations Officer
              {intakeLock.stoppedByName ? ` (${intakeLock.stoppedByName})` : ""}
            </p>
            <p className="text-rose-900/90 leading-relaxed">
              New student requests are temporarily paused while existing mentees and scheduled calls remain active.
              {intakeLock.reason ? ` Note: ${intakeLock.reason}` : ""}
            </p>
          </div>
          <Link
            href="/mentor/profile"
            className="min-h-[44px] inline-flex items-center px-4 py-2 rounded-full bg-white border border-rose-200 text-rose-900 hover:bg-rose-50 font-medium text-xs shrink-0 self-start sm:self-center transition-colors"
          >
            Profile status
          </Link>
        </div>
      )}

      {/*TAB 1: OVERVIEW*/}
      {workspaceTab === "overview" && (
        <div key="overview" className="alma-step-enter">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start xl:items-stretch">
            {/* LEFT 7 COLS: SEPARATED EDITORIAL CARDS */}
            <div className="xl:col-span-7 space-y-4">
              {/* 1. NEXT SESSION */}
              <section
                aria-labelledby="mentor-next-session-heading"
                className="bg-white rounded-2xl border border-[#E6DDD0] p-5 sm:p-6 shadow-[0_1px_2px_rgba(34,20,43,0.03)] space-y-4"
              >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                      <h2
                        id="mentor-next-session-heading"
                        className="text-lg font-semibold font-serif text-deep"
                      >
                        Next session
                      </h2>
                      {scheduledSessions.length > 0 && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={handlePrevSession}
                            disabled={isPrevSessionDisabled}
                            aria-label="Previous upcoming session"
                            className="w-8 h-8 flex items-center justify-center rounded-full border border-[#E6DDD0] bg-white text-muted hover:text-deep hover:bg-[#FAF6F0] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-muted"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={handleNextSession}
                            disabled={isNextSessionDisabled}
                            aria-label="Next upcoming session"
                            className="w-8 h-8 flex items-center justify-center rounded-full border border-[#E6DDD0] bg-white text-muted hover:text-deep hover:bg-[#FAF6F0] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-muted"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                          <span className="text-xs font-mono text-muted tabular-nums ml-0.5">
                            {safeSessionIndex + 1}/{scheduledSessions.length}
                          </span>
                        </div>
                      )}
                      {sessionCountdown && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#FAF4EC] border border-[#E6DDD0] text-[11px] font-medium text-primary-700 leading-tight">
                          {sessionCountdown}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => switchWorkspaceTab("sessions")}
                      className={ACTION_LINK_CLASS}
                    >
                      All sessions
                    </button>
                  </div>

                  {currentSession ? (
                    <div
                      key={currentSession.id}
                      className="alma-step-enter grid grid-cols-1 sm:grid-cols-12 gap-5 items-start pt-1"
                    >
                      <div className="sm:col-span-3 p-4 rounded-xl bg-[#FAF6F0] text-center">
                        <span className="text-xs font-medium uppercase tracking-wider text-primary-700 block">
                          {sessionWeekday}, {sessionMonth}
                        </span>
                        <span className="text-3xl font-semibold font-serif text-deep tabular-nums block my-0.5">
                          {sessionDay}
                        </span>
                        <span className="text-xs font-mono text-deep tabular-nums">
                          {currentSession.time}
                        </span>
                      </div>

                      <div className="sm:col-span-9 space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#EFE7DA] border border-[#E6DDD0] relative shrink-0">
                              {currentSession.menteeAvatarUrl ? (
                                <Image
                                  src={currentSession.menteeAvatarUrl}
                                  alt={currentSession.menteeName}
                                  fill
                                  sizes="40px"
                                  className="object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center font-serif font-semibold text-xs text-deep">
                                  {menteeInitials}
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-deep truncate">
                                {currentSession.title}
                              </p>
                              <p className="text-xs text-muted truncate">
                                With {currentSession.menteeName}
                                {currentSession.menteeHeadline
                                  ? ` · ${currentSession.menteeHeadline}`
                                  : ""}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => switchWorkspaceTab("mentees")}
                            className={ACTION_LINK_CLASS}
                          >
                            View profile
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <a
                            href={currentSession.location}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`min-h-[44px] inline-flex items-center px-5 py-2 rounded-full text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 ${
                              isJoinLiveWindow
                                ? "bg-deep hover:bg-plum text-white"
                                : "border border-[#E6DDD0] bg-white hover:bg-[#FAF6F0] text-deep"
                            }`}
                          >
                            Join video room
                          </a>

                          <button
                            type="button"
                            onClick={() => handleCopy(currentSession.location)}
                            className="min-h-[44px] px-4 py-2 rounded-full border border-[#E6DDD0] bg-white hover:bg-[#FAF6F0] text-xs font-medium text-deep inline-flex items-center gap-1.5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
                          >
                            {copiedLink ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-primary-700" />
                                <span>Link copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5 text-muted" />
                                <span>Copy link</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => switchWorkspaceTab("sessions")}
                            className={ACTION_LINK_CLASS}
                          >
                            Session notes
                          </button>
                        </div>

                        <SessionPrepChecklist
                          key={currentSession.id}
                          defaultOpen={false}
                          items={currentSession.prerequisites}
                          checkedMap={Object.fromEntries(
                            currentSession.prerequisites.map((_, idx) => [
                              idx,
                              Boolean(
                                checkedPrereqs[`${currentSession.id}:${idx}`]
                              ),
                            ])
                          )}
                          onToggle={(idx) => {
                            const key = `${currentSession.id}:${idx}`;
                            setCheckedPrereqs((prev) => ({
                              ...prev,
                              [key]: !prev[key],
                            }));
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <p className="text-sm text-body">
                        No upcoming sessions scheduled. Pick a time using{" "}
                        <span className="font-medium text-deep">Schedule session</span> above when ready.
                      </p>
                    </div>
                  )}
                </section>

              {/* 2. COMPACT UPCOMING SESSIONS */}
              {upcomingOverviewSessions.length > 0 && (
                <section
                  aria-labelledby="mentor-toolkit-heading"
                  className="bg-white rounded-2xl border border-[#E6DDD0] p-5 sm:p-6 shadow-[0_1px_2px_rgba(34,20,43,0.03)] space-y-3"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h2
                      id="mentor-toolkit-heading"
                      className="text-lg font-semibold font-serif text-deep"
                    >
                      Upcoming sessions
                    </h2>
                    <button
                      type="button"
                      onClick={() => switchWorkspaceTab("sessions")}
                      className={ACTION_LINK_CLASS}
                    >
                      All sessions
                    </button>
                  </div>

                  <div className="alma-scroll max-h-[208px] overflow-y-auto pr-1.5 divide-y divide-[#EFE7DA]">
                    {upcomingOverviewSessions.map((s) => {
                      const dateTimeLabel = formatSessionShortDateTime(
                        s.date,
                        s.time,
                        s.durationMinutes
                      );
                      return (
                        <div
                          key={s.id}
                          className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-deep truncate">
                              {s.title}
                            </p>
                            <p
                              suppressHydrationWarning
                              className="text-xs text-muted truncate tabular-nums"
                            >
                              {s.menteeName || "Mentorship cohort"}
                              {dateTimeLabel ? ` · ${dateTimeLabel}` : ""}
                            </p>
                          </div>
                          <span className="text-xs text-muted capitalize shrink-0">
                            {s.status || "scheduled"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

            </div>

            {/* RIGHT 5 COLS: TASKS + CONTEXTUAL REQUESTS */}
            <aside
              className={
                lockTasksToLeftColumn
                  ? "xl:col-span-5 xl:relative"
                  : "xl:col-span-5 flex flex-col gap-4"
              }
            >
              <div
                className={
                  lockTasksToLeftColumn
                    ? "flex flex-col gap-4 xl:absolute xl:inset-0 min-h-0"
                    : "flex flex-col gap-4"
                }
              >
              {/* Pending requests appear at top only when action is needed */}
              {requestsList.length > 0 && (
                <section
                  aria-labelledby="mentor-requests-heading"
                  className="bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.03)] p-5 sm:p-6"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-baseline gap-2.5">
                        <h2
                          id="mentor-requests-heading"
                          className="text-lg font-semibold font-serif text-deep"
                        >
                          Requests
                        </h2>
                        <span className="text-xs font-medium text-primary-700 tabular-nums">
                          {requestsList.length} waiting
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => switchWorkspaceTab("requests")}
                        className={ACTION_LINK_CLASS}
                      >
                        Review queue
                      </button>
                    </div>

                    <div className="divide-y divide-[#EFE7DA]">
                      {requestsList.slice(0, 3).map((req) => {
                        const isBusy = processingRequestId === req.id;
                        const canAccept = openSeats > 0 && !isIntakePaused && !intakeLock?.stoppedByOfficer;
                        return (
                          <div
                            key={req.id}
                            className="py-3 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <button
                              type="button"
                              onClick={() => setInspectingRequest(req)}
                              className="min-w-0 flex-1 text-left rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 cursor-pointer group"
                            >
                              <p className="text-sm font-medium text-deep group-hover:text-primary-700 transition-colors truncate">
                                {req.studentName}
                                <span className="text-xs font-normal text-muted">
                                  {" "}
                                  &middot; {req.studentMajor}
                                </span>
                              </p>
                              <p className="text-xs text-body mt-0.5 line-clamp-1">
                                &ldquo;{req.message}&rdquo;
                              </p>
                            </button>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setInspectingRequest(req)}
                                className={ACTION_LINK_CLASS}
                              >
                                Inspect
                              </button>
                              <button
                                type="button"
                                disabled={!canAccept || isBusy}
                                onClick={() => handleInlineAcceptRequest(req)}
                                className="min-h-[36px] px-3 py-1 rounded-full bg-deep hover:bg-plum disabled:opacity-45 text-white text-xs font-medium cursor-pointer transition-colors"
                              >
                                {isBusy ? "..." : "Accept"}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleInlineDeclineRequest(req)}
                                className="min-h-[36px] px-2.5 py-1 rounded-full border border-[#E6DDD0] hover:bg-rose-50 text-xs font-medium text-body hover:text-rose-700 cursor-pointer transition-colors"
                              >
                                Decline
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>
              )}

              <section
                className={`bg-white rounded-2xl border border-[#E6DDD0] overflow-hidden shadow-[0_1px_2px_rgba(34,20,43,0.03)] flex flex-col min-h-0 ${
                  lockTasksToLeftColumn ? "xl:max-h-full" : ""
                }`}
              >
                <div className="p-5 sm:p-6 pb-4 border-b border-[#EFE7DA] space-y-2.5 shrink-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-lg font-semibold font-serif text-deep">
                      Tasks
                    </h2>
                    <span className="text-xs font-medium text-muted tabular-nums">
                      {completedCount} of {totalCount} done
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-[#EFE7DA] overflow-hidden">
                    <div
                      className="h-full bg-primary-600 rounded-full transition-[width] duration-500 ease-out"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>

                {/* Underline Filter Tabs */}
                <div className="px-5 sm:px-6 flex items-center gap-6 border-b border-[#EFE7DA] shrink-0">
                  {(["ongoing", "completed", "missed"] as const).map((tab) => {
                    const count =
                      tab === "ongoing"
                        ? ongoing.length
                        : tab === "completed"
                        ? completed.length
                        : missed.length;
                    const active = taskTab === tab;
                    const label =
                      tab === "ongoing"
                        ? "Ongoing"
                        : tab === "completed"
                        ? "Completed"
                        : "Missed";

                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          setTaskTab(tab);
                        }}
                        className={`min-h-[44px] py-2.5 text-xs border-b-2 -mb-px transition-colors cursor-pointer tabular-nums inline-flex items-center gap-1.5 ${
                          active
                            ? tab === "missed" && count > 0
                              ? "border-rose-600 text-rose-700 font-semibold"
                              : "border-deep text-deep font-semibold"
                            : "border-transparent text-muted hover:text-deep font-medium"
                        }`}
                      >
                        <span>{label}</span>
                        {count > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none tabular-nums ${
                              tab === "missed"
                                ? "bg-rose-100 text-rose-700"
                                : active
                                ? "bg-[#EFE7DA] text-deep"
                                : "bg-[#FAF6F0] text-muted"
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="p-5 sm:p-6 pt-3 flex-1 min-h-0 flex flex-col gap-3">
                  {displayedTasks.length > 0 ? (
                    <div
                      key={taskTab}
                      className={`alma-step-enter alma-scroll flex-1 min-h-0 divide-y divide-[#EFE7DA] overflow-y-auto pl-1 pr-1.5 ${
                        lockTasksToLeftColumn
                          ? "max-h-[340px] xl:max-h-none"
                          : "max-h-[340px] xl:max-h-[440px]"
                      }`}
                    >
                      {displayedTasks.map((task) => {
                        const isToggling = togglingId === task.id;
                        const isMissed =
                          taskTab === "missed" ||
                          (!task.completed && isTaskExpired(task.dueDate));

                        const dateLabel = task.completed
                          ? formatRelativeTaskDate(task.completedAt || task.dueDate, "done")
                          : isMissed
                          ? formatRelativeTaskDate(task.dueDate, "overdue")
                          : formatRelativeTaskDate(task.dueDate, "due");

                        const shortMenteeName = task.linkedMenteeName
                          ? task.linkedMenteeName.trim().split(/\s+/)[0]
                          : null;
                        const taskMetaText = shortMenteeName
                          ? `${shortMenteeName} · ${dateLabel}`
                          : dateLabel;

                        return (
                          <div
                            key={task.id}
                            className="group py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                          >
                            <div
                              className="flex items-center gap-1.5 min-w-0 flex-1 min-h-[44px] cursor-pointer"
                              onClick={() => handleToggle(task.id, task.completed)}
                            >
                              <button
                                type="button"
                                disabled={isToggling}
                                className="min-w-[44px] min-h-[44px] -ml-1 flex items-center justify-center shrink-0 rounded-full text-muted group-hover:text-primary-700 hover:bg-[#FAF6F0] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggle(task.id, task.completed);
                                }}
                                aria-label={
                                  task.completed
                                    ? `Mark "${task.title}" incomplete`
                                    : `Mark "${task.title}" complete`
                                }
                              >
                                {task.completed ? (
                                  <CheckCircle2 className="w-[18px] h-[18px] text-primary-700" />
                                ) : isMissed ? (
                                  <Circle className="w-[18px] h-[18px] text-rose-400 group-hover:text-primary-700" />
                                ) : (
                                  <Circle className="w-[18px] h-[18px] text-[#C6BCAE] group-hover:text-primary-700" />
                                )}
                              </button>
                              <div className="min-w-0 flex-1 py-1.5">
                                <span
                                  className={`text-sm font-medium block leading-snug ${
                                    task.completed
                                      ? "line-through text-muted"
                                      : "text-deep"
                                  }`}
                                >
                                  {task.title}
                                </span>
                                {task.description && (
                                  <p className="text-xs text-body mt-0.5 line-clamp-2 leading-relaxed">
                                    {task.description}
                                  </p>
                                )}
                                <span
                                  className={`text-xs mt-1 inline-block tabular-nums ${
                                    isMissed
                                      ? "text-rose-700 font-medium"
                                      : "text-muted"
                                  }`}
                                >
                                  {taskMetaText}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenEdit(task);
                                }}
                                aria-label={`Edit "${task.title}"`}
                                title="Edit task"
                                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-deep rounded-full hover:bg-[#FAF6F0] transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteTask(task);
                                }}
                                aria-label={`Delete "${task.title}"`}
                                title="Delete task"
                                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-rose-700 rounded-full hover:bg-rose-50/70 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div key={taskTab} className="alma-step-enter py-8 text-center space-y-1">
                      <p className="text-sm font-medium font-serif text-deep">
                        {taskTab === "ongoing"
                          ? "Nothing queued right now"
                          : taskTab === "completed"
                          ? "No completed tasks yet"
                          : "No missed deadlines"}
                      </p>
                      <p className="text-xs text-muted">
                        {taskTab === "ongoing"
                          ? "Add a mentoring task or session prep item below."
                          : taskTab === "completed"
                          ? "Finished items move here."
                          : "All deadlines are currently on track."}
                      </p>
                    </div>
                  )}

                  <div
                    className="mt-auto pt-3 border-t border-[#EFE7DA] space-y-2.5 shrink-0"
                    onFocus={() => setIsQuickAddExpanded(true)}
                    onBlur={(e) => {
                      const nextTarget = e.relatedTarget as Node | null;
                      if (!e.currentTarget.contains(nextTarget) && !quickTaskTitle.trim()) {
                        setIsQuickAddExpanded(false);
                      }
                    }}
                  >
                    <form onSubmit={handleQuickAddTask} className="space-y-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={quickTaskTitle}
                          onChange={(e) => setQuickTaskTitle(e.target.value)}
                          placeholder="Add a task..."
                          disabled={isQuickAdding}
                          className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] text-sm text-deep placeholder:text-muted focus:bg-white focus:outline-none focus:border-primary-600 transition-colors"
                        />
                        <button
                          type="submit"
                          disabled={isQuickAdding || !quickTaskTitle.trim()}
                          aria-label="Quick add task"
                          className="min-w-[44px] min-h-[44px] rounded-xl bg-deep hover:bg-plum disabled:opacity-40 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      {showQuickTaskOptions && (
                        <div className="alma-step-enter space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {[
                                { label: "Today", days: 0 },
                                { label: "In 3 days", days: 3 },
                                { label: "In 1 week", days: 7 },
                              ].map((preset) => {
                                const active = quickTaskOffsetDays === preset.days;
                                return (
                                  <button
                                    key={preset.days}
                                    type="button"
                                    onClick={() => setQuickTaskOffsetDays(preset.days)}
                                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                                      active
                                        ? "bg-[#FAF4EC] border-primary-600 text-deep"
                                        : "bg-white border-[#E6DDD0] text-muted hover:text-deep"
                                    }`}
                                  >
                                    {preset.label}
                                  </button>
                                );
                              })}
                            </div>
                            <button
                              type="button"
                              onClick={handleOpenAddTaskModal}
                              className={ACTION_LINK_CLASS}
                            >
                              With details
                            </button>
                          </div>

                          {activeMentees.length > 0 && (
                            <div className="flex items-center gap-2">
                              <label
                                htmlFor="quick-task-mentee"
                                className="text-[11px] font-medium text-muted shrink-0"
                              >
                                Mentee:
                              </label>
                              <select
                                id="quick-task-mentee"
                                value={quickTaskMenteeId}
                                onChange={(e) => setQuickTaskMenteeId(e.target.value)}
                                className="flex-1 min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E6DDD0] bg-[#FAF6F0] text-xs text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                              >
                                <option value="">Personal / unlinked</option>
                                {activeMentees.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      )}
                    </form>
                  </div>
                </div>
              </section>
              </div>
            </aside>
          </div>
        </div>
      )}

      {/*TAB 2: MENTEES WORKSPACE*/}
      {workspaceTab === "mentees" && (
        <div key="mentees" className="alma-step-enter">
          <MentorMenteesView
            mentees={menteesList}
            embedded
            onGoToRequests={() => switchWorkspaceTab("requests")}
          />
        </div>
      )}

      {/*TAB 3: REQUESTS QUEUE*/}
      {workspaceTab === "requests" && (
        <div key="requests" className="alma-step-enter space-y-5">
          <div>
            <h2 className="text-2xl font-semibold font-serif text-deep">
              Student mentorship requests
            </h2>
            <p className="text-sm text-body mt-1">
              Review student goals and introductory notes before accepting into your roster.
            </p>
          </div>
          <MentorRequestsList
            initialRequests={requestsList}
            activeMenteesCount={liveActiveCount}
            maxMenteesLimit={maxMenteesLimit}
            isIntakePaused={isIntakePaused}
            intakeLock={intakeLock}
          />
        </div>
      )}

      {/*TAB 4: SESSIONS MANAGER*/}
      {workspaceTab === "sessions" && (
        <div key="sessions" className="alma-step-enter">
          <MentorSessionsView
            initialSessions={sessions}
            activeMentees={activeMentees}
            mentorId={mentorId || ""}
            embedded
          />
        </div>
      )}
        </div>
      </div>

      {/* Multi-Step Add Task Modal */}
      <MultiStepModal
        isOpen={showAddForm}
        onClose={() => !isAdding && setShowAddForm(false)}
        title="New task"
        subtitle="Add a mentoring task or session prep item"
        steps={PLANNER_TASK_STEPS}
        currentStep={addTaskStep}
        onStepChange={handleAddTaskStepChange}
        isSubmitting={isAdding}
        submitLabel="Add task"
        onSubmit={handleCreateTask}
        error={addError}
        maxWidthClass="max-w-lg"
      >
        {addTaskStep === 0 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-deep">
                Task title *
              </label>
              <input
                type="text"
                required
                placeholder="e.g., Review mentee system design doc"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-sm text-deep focus:bg-white focus:outline-none focus:border-deep"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-deep">
                Notes (optional)
              </label>
              <textarea
                rows={3}
                placeholder="Optional checklist details..."
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-xs text-deep focus:bg-white focus:outline-none focus:border-deep resize-none"
              />
            </div>

            {activeMentees.length > 0 && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-deep">
                  Link to mentee (optional)
                </label>
                <select
                  value={newLinkedMenteeId}
                  onChange={(e) => setNewLinkedMenteeId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-xs text-deep focus:bg-white focus:outline-none focus:border-deep"
                >
                  <option value="">Personal / unlinked</option>
                  {activeMentees.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {addTaskStep === 1 && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Tomorrow", days: 1 },
                { label: "In 3 days", days: 3 },
                { label: "Next week", days: 7 },
              ].map((opt) => {
                const val = getOffsetIso(opt.days);
                return (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() => setNewDueDate(val)}
                    className={`px-3 py-1.5 rounded-full border text-xs transition-colors cursor-pointer ${
                      newDueDate === val
                        ? "bg-deep text-parchment border-deep font-medium"
                        : "bg-[#FAF6F0] border-[#E6DDD0] text-body hover:text-deep"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-deep">
                Due date *
              </label>
              <input
                type="date"
                required
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-xs font-mono text-deep focus:bg-white focus:outline-none focus:border-deep"
              />
            </div>

            <p className="text-xs text-body pt-2 border-t border-[#EFE7DA] tabular-nums">
              Saving <strong className="font-medium text-deep">{newTitle}</strong> due{" "}
              {newDueDate
                ? new Date(`${newDueDate}T12:00:00`).toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })
                : ""}
              .
            </p>
          </div>
        )}
      </MultiStepModal>

      {/* Edit Administrative Task Modal */}
      {editingTask && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-deep/30 backdrop-blur-sm">
          <div className="alma-pop-in bg-white rounded-2xl border border-[#E6DDD0] max-w-md w-full p-6 sm:p-7 shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] space-y-5">
            <div className="flex items-start justify-between border-b border-[#EFE7DA] pb-4">
              <div>
                <h3 className="text-xl font-semibold font-serif text-deep">
                  Edit Task
                </h3>
                <p className="text-xs text-muted mt-0.5">
                  Update task details or deadline
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="text-muted hover:text-deep p-1.5 rounded-full hover:bg-[#FAF4EC] transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Description (Optional)
                </label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="Task details..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600 resize-none"
                />
              </div>

              {activeMentees.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-deep mb-1.5">
                    Linked Mentee (Optional)
                  </label>
                  <select
                    value={editLinkedMenteeId}
                    onChange={(e) => setEditLinkedMenteeId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                  >
                    <option value="">Personal / unlinked</option>
                    {activeMentees.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Due Date *
                </label>
                <input
                  type="date"
                  required
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-4 border-t border-[#EFE7DA]">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="px-3 py-2 text-xs font-medium text-muted hover:text-deep cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium cursor-pointer transition-colors"
                >
                  Save changes
                </button>
              </div>
            </form>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Invite or Find Mentee Modal */}
      {isInviteModalOpen && (
        <ModalPortal>
          <div
            role="dialog"
          aria-modal="true"
          aria-labelledby="invite-mentee-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-deep/30 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsInviteModalOpen(false);
          }}
        >
          <div className="alma-pop-in bg-white rounded-2xl border border-[#E6DDD0] max-w-md w-full p-6 sm:p-7 shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] space-y-5">
            <div className="flex items-start justify-between border-b border-[#EFE7DA] pb-4">
              <div>
                <h3
                  id="invite-mentee-modal-title"
                  className="text-xl font-semibold font-serif text-deep"
                >
                  Invite or find a mentee
                </h3>
                <p className="text-xs text-muted mt-1">
                  You have {openSeats} {openSeats === 1 ? "seat" : "seats"} open on your roster.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsInviteModalOpen(false)}
                className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 flex items-center justify-center text-muted hover:text-deep rounded-full hover:bg-[#FAF4EC] transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-deep">
                  Share your public Alma mentor link
                </p>
                <p className="text-xs text-body leading-relaxed">
                  Students can request an introduction from your public profile without exposing your personal contact details.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="min-h-[44px] px-4 py-2 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedInviteUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Invite link copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy mentor link</span>
                      </>
                    )}
                  </button>
                  <Link
                    href={mentorId ? `/profile/${mentorId}` : "/mentor/profile"}
                    target="_blank"
                    className="min-h-[44px] px-3 inline-flex items-center text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 decoration-primary-700/40"
                  >
                    Preview profile
                  </Link>
                </div>
              </div>

              <div className="pt-4 border-t border-[#EFE7DA] flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsInviteModalOpen(false);
                    switchWorkspaceTab("requests");
                  }}
                  className="min-h-[44px] inline-flex items-center text-xs font-medium text-primary-700 hover:text-deep cursor-pointer"
                >
                  Review incoming requests ({pendingRequestsCount}) &rarr;
                </button>
                <Link
                  href="/mentor/profile"
                  onClick={() => setIsInviteModalOpen(false)}
                  className="min-h-[44px] inline-flex items-center text-xs font-medium text-muted hover:text-deep"
                >
                  Edit matching topics &rarr;
                </Link>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Schedule Mentoring Session Modal */}
      <ScheduleSessionModal
        isOpen={isCreateModalOpen}
        onClose={() => {
          setIsCreateModalOpen(false);
          setScheduleTargetMenteeId(undefined);
        }}
        mentorId={mentorId || ""}
        activeMentees={activeMentees}
        initialMenteeId={scheduleTargetMenteeId}
        onSuccess={() => window.location.reload()}
      />

      {/* Pending Request Inline Inspection Modal */}
      {inspectingRequest && (
        <StudentCareerProfileModal
          isOpen={Boolean(inspectingRequest)}
          onClose={() => setInspectingRequest(null)}
          profile={inspectingRequest.careerProfile}
          requestMessage={inspectingRequest.message}
          requestCreatedAt={inspectingRequest.createdAt}
          onAccept={() => handleInlineAcceptRequest(inspectingRequest)}
          onDecline={() => handleInlineDeclineRequest(inspectingRequest)}
          isProcessing={processingRequestId === inspectingRequest.id}
          isAtCapacity={openSeats <= 0}
          acceptDisabledReason={
            intakeLock?.stoppedByOfficer
              ? "Intake stopped by officer"
              : isIntakePaused
              ? "Intake paused"
              : openSeats <= 0
              ? "Roster full"
              : undefined
          }
        />
      )}
    </div>
  );
}
