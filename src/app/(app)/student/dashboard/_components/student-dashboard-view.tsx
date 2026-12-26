"use client";

import React, { useState, useTransition, useMemo, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  CheckCircle2,
  Circle,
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
  categorizeTasks,
  isTaskExpired,
  formatDateForInput,
} from "@/lib/utils/tasks";
import {
  formatRelativeTaskDate,
  parseSessionInterval,
} from "@/lib/utils/session-time";
export { isTaskExpired };
import type { OfficerBroadcastItem } from "@/actions/governance";
import type { StudentAnalyticsOverview } from "@/lib/utils/analytics";
import type {
  StudentPendingRequestItem,
  StudentProfileReadiness,
  StudentSpotlightJobItem,
} from "@/lib/student-workspace-data";
import {
  StudentMentorshipHubView,
  type ActiveMentorshipData,
} from "../../mentorship/_components/student-mentorship-hub-view";
import { StudentAnalyticsView } from "../../analytics/_components/student-analytics-view";
import { FormalGrievanceTriggerButton } from "@/components/shared/formal-grievance-panel";
import { useChatDrawer } from "@/components/shared/chat-drawer";
import { MultiStepModal } from "@/components/shared/multi-step-modal";
import { SessionPrepChecklist } from "@/components/shared/session-prep-checklist";
import { ModalPortal } from "@/components/shared/modal-portal";
import { WorkspaceBookmarks } from "@/components/shared/workspace-bookmarks";
import { useToast } from "@/components/shared/toast-provider";
import { localDateString } from "@/lib/utils/local-date";

const ACTION_LINK_CLASS =
  "min-h-[44px] inline-flex items-center px-1 text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 decoration-primary-700/35 hover:decoration-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 rounded-md transition-colors cursor-pointer shrink-0";

const STUDENT_TASK_STEPS = [
  { id: "focus", label: "Task" },
  { id: "deadline", label: "Deadline" },
];

function getStudentOffsetIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localDateString(d);
}

export type StudentWorkspaceTab = "overview" | "mentorship" | "analytics";

export interface UpcomingSessionData {
  id: string;
  title: string;
  date: string;
  time: string;
  durationMinutes?: number;
  isCohort?: boolean;
  location?: string | null;
  linkNotice?: string;
  mentorId?: string;
  mentorName: string;
  mentorAvatarUrl?: string;
  mentorCompany?: string;
  mentorJobTitle?: string;
  prerequisites: string[];
}

export interface GoalProgressData {
  totalGoals: number;
  completedGoals: number;
  totalActions: number;
  completedActions: number;
  percentage: number;
}

export interface DashboardTaskItem {
  id: string;
  title: string;
  description?: string;
  dueDate: string;
  completed: boolean;
  completedAt?: string;
  addedBy: "student" | "mentor";
  pointsAwarded?: boolean;
}

interface StudentDashboardViewProps {
  studentName: string;
  totalPoints: number;
  upcomingSessions: UpcomingSessionData[];
  goalsData: GoalProgressData;
  initialTasks: DashboardTaskItem[];
  initialTab?: StudentWorkspaceTab;
  activeMentorships?: ActiveMentorshipData[];
  pendingRequests?: StudentPendingRequestItem[];
  officerBroadcasts?: OfficerBroadcastItem[];
  analytics?: StudentAnalyticsOverview;
  spotlightJobs?: StudentSpotlightJobItem[];
  profileReadiness?: StudentProfileReadiness;
}

export function StudentDashboardView({
  studentName,
  totalPoints: initialPoints,
  upcomingSessions,
  goalsData,
  initialTasks,
  initialTab = "overview",
  activeMentorships = [],
  pendingRequests = [],
  officerBroadcasts = [],
  analytics,
  spotlightJobs = [],
  profileReadiness,
}: StudentDashboardViewProps) {
  const chatDrawer = useChatDrawer();
  const { showToast } = useToast();
  const [workspaceTab, setWorkspaceTab] =
    useState<StudentWorkspaceTab>(initialTab);
  const [tasks, setTasks] = useState<DashboardTaskItem[]>(initialTasks);
  const [points, setPoints] = useState(initialPoints);
  const [isPending, startTransition] = useTransition();
  const [activeSessionIndex, setActiveSessionIndex] = useState(0);
  const [isCalendarPaused, setIsCalendarPaused] = useState(false);

  useEffect(() => {
    setWorkspaceTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setTasks(initialTasks);
  }, [initialTasks]);

  useEffect(() => {
    setPoints(initialPoints);
  }, [initialPoints]);

  useEffect(() => {
    const handleQuickAction = (e: Event) => {
      const detail = (e as CustomEvent<{ type?: string; payload?: string }>).detail;
      if (detail?.type === "student-tab" && detail.payload) {
        const nextTab = detail.payload as StudentWorkspaceTab;
        if (["overview", "mentorship", "analytics"].includes(nextTab)) {
          setWorkspaceTab(nextTab);
          const nextUrl =
            nextTab === "overview"
              ? "/student/dashboard"
              : `/student/dashboard?tab=${nextTab}`;
          window.history.replaceState(null, "", nextUrl);
        }
      }
    };
    window.addEventListener("alma:quick-action", handleQuickAction);
    return () => window.removeEventListener("alma:quick-action", handleQuickAction);
  }, []);

  const switchWorkspaceTab = (tab: StudentWorkspaceTab) => {
    setWorkspaceTab(tab);
    if (typeof window !== "undefined") {
      const nextUrl =
        tab === "overview"
          ? "/student/dashboard"
          : `/student/dashboard?tab=${tab}`;
      window.history.replaceState(null, "", nextUrl);
    }
  };

  useEffect(() => {
    if (upcomingSessions.length <= 1 || isCalendarPaused) return;
    const timer = setInterval(() => {
      setActiveSessionIndex((prev) => (prev + 1) % upcomingSessions.length);
    }, 15_000);
    return () => clearInterval(timer);
  }, [upcomingSessions.length, isCalendarPaused, activeSessionIndex]);

  const safeSessionIndex =
    upcomingSessions.length > 0
      ? Math.min(activeSessionIndex, upcomingSessions.length - 1)
      : 0;
  const currentSession = upcomingSessions[safeSessionIndex] || null;
  const isPrevSessionDisabled = safeSessionIndex <= 0;
  const isNextSessionDisabled = safeSessionIndex >= upcomingSessions.length - 1;

  const handlePrevSession = () => {
    if (isPrevSessionDisabled) return;
    setActiveSessionIndex((prev) => Math.max(0, prev - 1));
  };

  const handleNextSession = () => {
    if (isNextSessionDisabled) return;
    setActiveSessionIndex((prev) =>
      Math.min(upcomingSessions.length - 1, prev + 1)
    );
  };

  const [showAddTask, setShowAddTask] = useState(false);
  const [addTaskStep, setAddTaskStep] = useState(0);
  const [addTaskError, setAddTaskError] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDescription, setNewTaskDescription] = useState("");
  const [newTaskDate, setNewTaskDate] = useState(() => getStudentOffsetIso(3));
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskOffsetDays, setQuickTaskOffsetDays] = useState<number>(3);
  const [isQuickAddExpanded, setIsQuickAddExpanded] = useState(false);
  const [isQuickAdding, setIsQuickAdding] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [checkedPrereqs, setCheckedPrereqs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const initTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 30_000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, []);

  const [editingTask, setEditingTask] = useState<DashboardTaskItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDueDate, setEditDueDate] = useState("");

  const handleToggle = (task: DashboardTaskItem) => {
    const nextCompleted = !task.completed;
    const earnsPoints = task.addedBy === "mentor";
    const pointsDelta = earnsPoints ? (nextCompleted ? 20 : -20) : 0;

    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, completed: nextCompleted } : t))
    );

    if (pointsDelta !== 0) {
      setPoints((prev) => Math.max(0, prev + pointsDelta));
    }

    startTransition(async () => {
      try {
        const res = await toggleActionCompletion(task.id, nextCompleted);
        if (res.success) {
          if (res.totalPoints !== undefined) {
            setPoints(res.totalPoints);
          }
          if (nextCompleted && (res.pointsAwardedThisToggle ?? 0) > 0) {
            showToast({
              variant: "success",
              message: `+${res.pointsAwardedThisToggle} reputation points earned`,
            });
          }
        } else {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === task.id ? { ...t, completed: task.completed } : t
            )
          );
          if (pointsDelta !== 0) {
            setPoints((prev) => Math.max(0, prev - pointsDelta));
          }
          showToast({
            variant: "error",
            message: res.error || "Failed to update task. Please try again.",
          });
        }
      } catch {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === task.id ? { ...t, completed: task.completed } : t
          )
        );
        if (pointsDelta !== 0) {
          setPoints((prev) => Math.max(0, prev - pointsDelta));
        }
        showToast({
          variant: "error",
          message: "Network error. Please try again.",
        });
      }
    });
  };

  const handleOpenAddTaskModal = () => {
    setAddTaskError(null);
    setAddTaskStep(0);
    setNewTaskTitle("");
    setNewTaskDescription("");
    setNewTaskDate(getStudentOffsetIso(3));
    setShowAddTask(true);
  };

  const handleQuickAddStudentTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickTaskTitle.trim();
    if (!trimmed || isQuickAdding) return;

    setIsQuickAdding(true);
    try {
      const res = await createTaskAction({
        title: trimmed,
        dueDate: getStudentOffsetIso(quickTaskOffsetDays),
        addedBy: "student",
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
            addedBy: "student",
          },
        ]);
        setQuickTaskTitle("");
        setTaskTab("ongoing");
        showToast({ variant: "success", message: "Personal task added." });
      } else {
        showToast({ variant: "error", message: res.error || "Unable to add task." });
      }
    } catch {
      showToast({ variant: "error", message: "Network error while adding task." });
    } finally {
      setIsQuickAdding(false);
    }
  };

  const handleAddTaskStepChange = (nextStep: number) => {
    setAddTaskError(null);
    if (nextStep > addTaskStep && addTaskStep === 0 && !newTaskTitle.trim()) {
      setAddTaskError("Please enter a task title before continuing.");
      return;
    }
    setAddTaskStep(nextStep);
  };

  const handleCreateTask = async () => {
    if (isCreatingTask) return;
    if (!newTaskTitle.trim() || !newTaskDate) {
      setAddTaskError("Task title and due date are required.");
      return;
    }

    setAddTaskError(null);
    setIsCreatingTask(true);
    try {
      const res = await createTaskAction({
        title: newTaskTitle.trim(),
        description: newTaskDescription.trim() || undefined,
        dueDate: newTaskDate,
        addedBy: "student",
      });

      if (res.success && res.task) {
        const createdTask = res.task;
        setTasks((prev) => [
          {
            id: createdTask.id,
            title: createdTask.title,
            description: createdTask.description,
            dueDate: createdTask.dueDate,
            completed: false,
            addedBy: "student",
          },
          ...prev,
        ]);
        setNewTaskTitle("");
        setNewTaskDescription("");
        setNewTaskDate(getStudentOffsetIso(3));
        setShowAddTask(false);
        showToast({ variant: "success", message: "Personal sub-task added." });
      } else {
        setAddTaskError(res.error || "Failed to create task.");
      }
    } catch {
      setAddTaskError("Network error while creating task.");
    } finally {
      setIsCreatingTask(false);
    }
  };

  const handleOpenEdit = (task: DashboardTaskItem) => {
    if (task.addedBy === "mentor") {
      showToast({ variant: "info", message: "Mentor-assigned tasks cannot be edited." });
      return;
    }
    setEditingTask(task);
    setEditTitle(task.title);
    setEditDescription(task.description || "");
    setEditDueDate(formatDateForInput(task.dueDate));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    if (!editTitle.trim()) {
      showToast({ variant: "error", message: "Task title is required." });
      return;
    }
    if (!editDueDate) {
      showToast({ variant: "error", message: "Due date is required." });
      return;
    }

    const oldTask = editingTask;
    const updatedTask: DashboardTaskItem = {
      ...oldTask,
      title: editTitle.trim(),
      description: editDescription.trim() || undefined,
      dueDate: editDueDate,
    };

    setTasks((prev) => prev.map((t) => (t.id === oldTask.id ? updatedTask : t)));
    setEditingTask(null);

    try {
      const res = await updateTaskAction(oldTask.id, {
        title: editTitle.trim(),
        description: editDescription.trim() || undefined,
        dueDate: editDueDate,
      });

      if (!res.success) {
        setTasks((prev) => prev.map((t) => (t.id === oldTask.id ? oldTask : t)));
        showToast({ variant: "error", message: res.error || "Failed to update task." });
      } else {
        showToast({ variant: "success", message: "Task updated successfully." });
      }
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === oldTask.id ? oldTask : t)));
      showToast({ variant: "error", message: "Network error while updating task." });
    }
  };

  const handleDeleteTask = async (task: DashboardTaskItem) => {
    if (task.addedBy === "mentor") {
      showToast({ variant: "info", message: "Mentor-assigned tasks cannot be deleted." });
      return;
    }

    if (!confirm(`Are you sure you want to delete "${task.title}"?`)) {
      return;
    }

    setTasks((prev) => prev.filter((t) => t.id !== task.id));

    try {
      const res = await deleteTaskAction(task.id);
      if (!res.success) {
        setTasks((prev) => [...prev, task]);
        showToast({ variant: "error", message: res.error || "Failed to delete task." });
      } else {
        showToast({ variant: "success", message: "Task deleted." });
      }
    } catch {
      setTasks((prev) => [...prev, task]);
      showToast({ variant: "error", message: "Network error while deleting task." });
    }
  };

  const [taskTab, setTaskTab] = useState<"ongoing" | "completed" | "missed">(
    "ongoing"
  );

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

  const completedTaskCount = completed.length;
  const totalTaskCount = tasks.length;
  const currentPercentage =
    totalTaskCount > 0
      ? Math.round((completedTaskCount / totalTaskCount) * 100)
      : goalsData.percentage;

  const resolvedAnalytics: StudentAnalyticsOverview = analytics ?? {
    totalPoints: points,
    mentorTaskCompleteness: currentPercentage,
    studentTaskCompleteness: 0,
    overallCompletionRate: currentPercentage,
    completedMentorTasks: completedTaskCount,
    totalMentorTasks: totalTaskCount,
    completedStudentTasks: 0,
    totalStudentTasks: 0,
    momentumScore: currentPercentage,
    timeline: [],
  };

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

  const isJoinLiveWindow = useMemo(() => {
    if (!currentSession || nowMs === null) return false;
    const { start, end } = parseSessionInterval(
      currentSession.date,
      currentSession.time,
      currentSession.durationMinutes || 45
    );
    return nowMs >= start.getTime() - 15 * 60 * 1000 && nowMs <= end.getTime();
  }, [currentSession, nowMs]);

  const showQuickTaskOptions = isQuickAddExpanded || quickTaskTitle.trim().length > 0;

  const recentGuidanceNotes = useMemo(() => {
    const collected = activeMentorships.flatMap((m) =>
      (m.sharedNotes || []).map((note) => ({
        id: note.id,
        title: note.title,
        mentorName: m.mentorName,
        mentorId: m.mentorId,
        mentorshipId: m.mentorshipId,
        createdAt: note.createdAt,
        hasFile: Boolean(note.fileUrl),
      }))
    );
    return collected
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [activeMentorships]);

  const lockTasksToLeftColumn = recentGuidanceNotes.length > 0 || spotlightJobs.length > 0;

  const sessionCountdownText = useMemo(() => {
    if (!currentSession || nowMs === null) return null;
    const { start, end } = parseSessionInterval(
      currentSession.date,
      currentSession.time,
      currentSession.durationMinutes || 45
    );
    const diffMs = start.getTime() - nowMs;
    if (diffMs <= 0 && nowMs <= end.getTime()) return "Live now";
    if (diffMs <= 0) return null;
    const diffHours = Math.round(diffMs / (1000 * 60 * 60));
    if (diffHours < 1) {
      const mins = Math.max(1, Math.round(diffMs / (1000 * 60)));
      return `Starts in ${mins}m`;
    }
    if (diffHours < 24) return `In ${diffHours}h`;
    const diffDays = Math.round(diffHours / 24);
    return diffDays === 1 ? "Tomorrow" : `In ${diffDays} days`;
  }, [currentSession, nowMs]);

  const currentSessionMentor = useMemo(
    () =>
      currentSession
        ? activeMentorships.find((m) =>
            currentSession.mentorId
              ? m.mentorId === currentSession.mentorId
              : m.mentorName === currentSession.mentorName
          )
        : undefined,
    [activeMentorships, currentSession]
  );

  const workspaceTabs: Array<{
    id: StudentWorkspaceTab;
    label: string;
    count?: number;
  }> = [
    { id: "overview", label: "Overview" },
    {
      id: "mentorship",
      label: "My Mentorship",
      count: activeMentorships.length > 0 ? activeMentorships.length : undefined,
    },
    { id: "analytics", label: "Performance & Analytics" },
  ];

  const leftRailFooter =
    profileReadiness && profileReadiness.score < 100 ? (
      <Link
        href="/student/profile"
        className="block bg-white/90 hover:bg-white rounded-2xl border border-[#E6DDD0] p-4 space-y-1.5 transition-colors shadow-[0_1px_2px_rgba(34,20,43,0.03)]"
      >
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-deep">Profile readiness</span>
          <span className="font-mono text-primary-700 tabular-nums">
            {profileReadiness.score}%
          </span>
        </div>
        {profileReadiness.missingStep && (
          <p className="text-[11px] text-muted leading-snug">
            Next: {profileReadiness.missingStep}
          </p>
        )}
      </Link>
    ) : undefined;

  return (
    <div className="space-y-6">
      {/* EDITORIAL WORKSPACE HEADER */}
      <header className="alma-enter pb-5 border-b border-[#E6DDD0]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-primary-700">
              {`Welcome back, ${studentName}`} &middot; <span className="tabular-nums">{points} pts</span>
            </p>
            <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
              Keep your career moving forward.
            </h1>
          </div>

          <Link
            href="/student/mentors"
            className="min-h-[44px] inline-flex items-center px-5 py-2.5 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium transition-colors self-start sm:self-auto shrink-0"
          >
            Find mentors
          </Link>
        </div>
      </header>

      {/* WORKSPACE RAIL: VERTICAL BOOKMARKS + ACTIVE WORKSPACE PANEL */}
      <div className="grid grid-cols-1 lg:grid-cols-[212px_minmax(0,1fr)] gap-6 items-start">
        <aside aria-label="Workspace navigation">
          <WorkspaceBookmarks
            items={workspaceTabs}
            activeId={workspaceTab}
            onSelect={switchWorkspaceTab}
            ariaLabel="Student Workspace Views"
            footer={leftRailFooter}
          />
        </aside>

        <div className="min-w-0 space-y-6">
          {/* TAB 1: OVERVIEW */}
      {workspaceTab === "overview" && (
        <div key="overview" className="alma-step-enter">
          {/* Balanced Two-Column Desk: Left Sheet (Next session + Connections) / Right Sheet (Tasks) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start xl:items-stretch">
            {/* LEFT 7 COLS: SEPARATED EDITORIAL CARDS */}
            <div className="xl:col-span-7 flex flex-col gap-4">
              {/* 1. NEXT SESSION */}
              <section
                aria-labelledby="student-next-session-heading"
                className="bg-white rounded-2xl border border-[#E6DDD0] p-5 sm:p-6 shadow-[0_1px_2px_rgba(34,20,43,0.03)] space-y-4"
                  onMouseEnter={() => setIsCalendarPaused(true)}
                  onMouseLeave={() => setIsCalendarPaused(false)}
                  onFocus={() => setIsCalendarPaused(true)}
                  onBlur={() => setIsCalendarPaused(false)}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                      <h2
                        id="student-next-session-heading"
                        className="text-lg font-semibold font-serif text-deep"
                      >
                        Next session
                      </h2>
                      {upcomingSessions.length > 0 && (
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
                            {safeSessionIndex + 1}/{upcomingSessions.length}
                          </span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => switchWorkspaceTab("mentorship")}
                      className={ACTION_LINK_CLASS}
                    >
                      Mentorship hub
                    </button>
                  </div>

                  {currentSession ? (
                    <div
                      key={currentSession.id}
                      className="alma-step-enter grid grid-cols-1 sm:grid-cols-12 gap-5 items-start pt-1"
                    >
                      <div className="sm:col-span-3 p-4 rounded-xl bg-[#FAF6F0] text-center">
                        <span className="text-xs font-medium text-primary-700 block">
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
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#EFE7DA] border border-[#E6DDD0] relative shrink-0">
                            {currentSession.mentorAvatarUrl ? (
                              <Image
                                src={currentSession.mentorAvatarUrl}
                                alt={currentSession.mentorName}
                                fill
                                sizes="40px"
                                className="object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center font-serif font-semibold text-xs text-deep">
                                {currentSession.mentorName
                                  .split(" ")
                                  .map((p) => p[0])
                                  .join("")
                                  .slice(0, 2)
                                  .toUpperCase()}
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-deep truncate">
                                {currentSession.title}
                              </p>
                              {currentSession.isCohort && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#FAF4EC] text-primary-700 border border-[#E6DDD0]">
                                  Cohort
                                </span>
                              )}
                              {sessionCountdownText && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#FAF6F0] text-deep border border-[#E6DDD0] tabular-nums">
                                  {sessionCountdownText}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-muted truncate">
                              With {currentSession.mentorName} &middot; {currentSession.mentorCompany}
                              {currentSession.durationMinutes
                                ? ` · ${currentSession.durationMinutes} min`
                                : ""}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          {currentSession.location ? (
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
                          ) : (
                            <span className="px-3.5 py-2 rounded-full bg-[#FAF4EC] text-deep border border-[#E6DDD0] text-xs">
                              {currentSession.linkNotice ||
                                "Video link unlocks 15 minutes before start"}
                            </span>
                          )}

                          {currentSessionMentor && chatDrawer && (
                            <button
                              type="button"
                              onClick={() =>
                                chatDrawer.openChat({
                                  mentorId: currentSessionMentor.mentorId,
                                  mentorshipId: currentSessionMentor.mentorshipId,
                                })
                              }
                              className={ACTION_LINK_CLASS}
                            >
                              Message {currentSession.mentorName.split(" ")[0]}
                            </button>
                          )}
                        </div>

                        {currentSession.prerequisites &&
                          currentSession.prerequisites.length > 0 && (
                            <SessionPrepChecklist
                              key={currentSession.id}
                              defaultOpen={false}
                              items={currentSession.prerequisites}
                              checkedMap={Object.fromEntries(
                                currentSession.prerequisites.map((_, rIdx) => [
                                  rIdx,
                                  Boolean(checkedPrereqs[`${currentSession.id}:${rIdx}`]),
                                ])
                              )}
                              onToggle={(rIdx) => {
                                const key = `${currentSession.id}:${rIdx}`;
                                setCheckedPrereqs((prev) => ({
                                  ...prev,
                                  [key]: !prev[key],
                                }));
                              }}
                            />
                          )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-body">
                      No upcoming sessions scheduled. Open your mentorship hub or coordinate a check-in with a mentor.
                    </p>
                  )}
                </section>

              {/* 2. SINGLE COMPACT SECONDARY SIGNAL (GUIDANCE OR REFERRALS) */}
              {(recentGuidanceNotes.length > 0 || spotlightJobs.length > 0) && (
                <section
                  aria-labelledby="student-secondary-overview-heading"
                  className="bg-white rounded-2xl border border-[#E6DDD0] p-5 sm:p-6 shadow-[0_1px_2px_rgba(34,20,43,0.03)] space-y-3"
                >
                  {recentGuidanceNotes.length > 0 ? (
                    <>
                      <div className="flex items-baseline justify-between gap-3">
                        <h2
                          id="student-secondary-overview-heading"
                          className="text-lg font-semibold font-serif text-deep"
                        >
                          Recent guidance
                        </h2>
                        <button
                          type="button"
                          onClick={() => switchWorkspaceTab("mentorship")}
                          className={ACTION_LINK_CLASS}
                        >
                          Shared notes
                        </button>
                      </div>
                      <div className="alma-scroll max-h-[240px] overflow-y-auto pr-1.5 divide-y divide-[#EFE7DA]">
                        {recentGuidanceNotes.map((note) => (
                          <div
                            key={note.id}
                            className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-deep truncate">
                                {note.title}
                              </p>
                              <p className="text-xs text-muted truncate">
                                {note.mentorName} &middot;{" "}
                                {new Date(note.createdAt).toLocaleDateString("en-US", {
                                  month: "short",
                                  day: "numeric",
                                })}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => switchWorkspaceTab("mentorship")}
                              className={ACTION_LINK_CLASS}
                            >
                              {note.hasFile ? "Resource" : "Read"}
                            </button>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-baseline justify-between gap-3">
                        <h2
                          id="student-secondary-overview-heading"
                          className="text-lg font-semibold font-serif text-deep"
                        >
                          Open referrals
                        </h2>
                        <Link href="/student/jobs" className={ACTION_LINK_CLASS}>
                          Job Feed
                        </Link>
                      </div>
                      <div className="divide-y divide-[#EFE7DA]">
                        {spotlightJobs.map((job) => (
                          <Link
                            key={job.id}
                            href="/student/jobs"
                            className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 group"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-deep group-hover:text-primary-700 truncate">
                                {job.title}
                              </p>
                              <p className="text-xs text-muted truncate">
                                {job.company} &middot; {job.workMode}
                              </p>
                            </div>
                            {job.offersReferral && (
                              <span className="text-xs font-medium text-primary-700 shrink-0">
                                Referral open
                              </span>
                            )}
                          </Link>
                        ))}
                      </div>
                    </>
                  )}
                </section>
              )}
            </div>

            {/* RIGHT 5 COLS: TASKS */}
            <aside
              className={
                lockTasksToLeftColumn
                  ? "xl:col-span-5 xl:relative"
                  : "xl:col-span-5 flex flex-col"
              }
            >
              <div
                className={
                  lockTasksToLeftColumn
                    ? "flex flex-col gap-4 xl:absolute xl:inset-0 min-h-0"
                    : "flex flex-col gap-4"
                }
              >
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
                      {completedTaskCount} of {totalTaskCount} done
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-[#EFE7DA] overflow-hidden">
                    <div
                      className="h-full bg-primary-600 rounded-full transition-[width] duration-500 ease-out"
                      style={{ width: `${currentPercentage}%` }}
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
                          ? "max-h-[380px] xl:max-h-none"
                          : "max-h-[380px] xl:max-h-[520px]"
                      }`}
                    >
                      {displayedTasks.map((task) => {
                        const isMissed =
                          taskTab === "missed" ||
                          (!task.completed && isTaskExpired(task.dueDate));

                        const dateLabel = task.completed
                          ? formatRelativeTaskDate(task.completedAt || task.dueDate, "done")
                          : isMissed
                          ? formatRelativeTaskDate(task.dueDate, "overdue")
                          : formatRelativeTaskDate(task.dueDate, "due");

                        return (
                          <div
                            key={task.id}
                            className="group py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                          >
                            <div
                              className="flex items-center gap-1.5 min-w-0 flex-1 min-h-[44px] cursor-pointer"
                              onClick={() => !isPending && handleToggle(task)}
                            >
                              <button
                                type="button"
                                disabled={isPending}
                                aria-label={
                                  task.completed
                                    ? `Mark "${task.title}" incomplete`
                                    : `Mark "${task.title}" complete`
                                }
                                className="min-w-[44px] min-h-[44px] -ml-1 flex items-center justify-center rounded-full text-muted group-hover:text-primary-700 hover:bg-[#FAF6F0] transition-colors shrink-0 cursor-pointer"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!isPending) handleToggle(task);
                                }}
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
                                <p
                                  className={`text-sm font-medium leading-snug select-none ${
                                    task.completed
                                      ? "line-through text-muted"
                                      : "text-deep"
                                  }`}
                                >
                                  {task.title}
                                </p>
                                {task.description && (
                                  <p className="text-xs text-body mt-0.5 line-clamp-2 leading-relaxed select-none">
                                    {task.description}
                                  </p>
                                )}
                                <div className="flex items-center gap-2 mt-1">
                                  <span
                                    className={`text-xs tabular-nums ${
                                      isMissed
                                        ? "text-rose-700 font-medium"
                                        : "text-muted"
                                    }`}
                                  >
                                    {dateLabel}
                                  </span>
                                  {task.addedBy === "mentor" && (
                                    <span className="text-[10px] font-medium text-primary-700 bg-[#FAF4EC] border border-[#E6DDD0] px-1.5 py-0.5 rounded-full">
                                      Mentor
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {task.addedBy !== "mentor" && (
                              <div className="flex items-center gap-0.5 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                                {!task.completed && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenEdit(task);
                                    }}
                                    aria-label={`Edit "${task.title}"`}
                                    title="Edit personal task"
                                    className="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-deep rounded-full hover:bg-[#FAF6F0] transition-colors cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteTask(task);
                                  }}
                                  aria-label={`Delete "${task.title}"`}
                                  title="Delete personal task"
                                  className="min-w-[40px] min-h-[40px] flex items-center justify-center text-muted hover:text-rose-700 rounded-full hover:bg-rose-50/70 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div
                      key={taskTab}
                      className="alma-step-enter flex-1 flex flex-col items-center justify-center py-8 text-center space-y-1"
                    >
                      <p className="text-sm font-medium font-serif text-deep">
                        {taskTab === "ongoing"
                          ? "Nothing queued right now"
                          : taskTab === "completed"
                          ? "No completed tasks yet"
                          : "No missed deadlines"}
                      </p>
                      <p className="text-xs text-muted">
                        {taskTab === "ongoing"
                          ? "Add personal study or career prep items below."
                          : taskTab === "completed"
                          ? "Finished milestones earn +20 points."
                          : "All tasks are currently on track."}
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
                    <form onSubmit={handleQuickAddStudentTask} className="space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={quickTaskTitle}
                          onChange={(e) => setQuickTaskTitle(e.target.value)}
                          placeholder="Add a goal..."
                          disabled={isQuickAdding}
                          className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] text-sm text-deep placeholder:text-muted focus:bg-white focus:outline-none focus:border-primary-600 transition-colors"
                        />
                        <button
                          type="submit"
                          disabled={isQuickAdding || !quickTaskTitle.trim()}
                          aria-label="Quick add goal"
                          className="min-w-[44px] min-h-[44px] rounded-xl bg-deep hover:bg-plum disabled:opacity-40 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      {showQuickTaskOptions && (
                        <div className="alma-step-enter flex flex-wrap items-center justify-between gap-2">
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

      {/* TAB 2: MY MENTORSHIP (MERGED) */}
      {workspaceTab === "mentorship" && (
        <div key="mentorship" className="alma-step-enter space-y-6">
          {activeMentorships.length > 0 ? (
            <StudentMentorshipHubView
              mentorships={activeMentorships}
              initialOfficerBroadcasts={officerBroadcasts}
              embedded
            />
          ) : (
            <div className="space-y-6">
              <section className="bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.03)] p-8 sm:p-10 text-center space-y-4">
                <h2 className="text-2xl sm:text-3xl font-semibold font-serif text-deep tracking-tight max-w-xl mx-auto">
                  No active mentorship pairing yet
                </h2>
                <p className="text-sm text-body max-w-lg mx-auto leading-relaxed">
                  Explore our alumni directory to match with mentors aligned to your target industry and career goals.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <Link
                    href="/student/mentors"
                    prefetch={true}
                    className="px-6 py-2.5 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium transition-colors"
                  >
                    Discover alumni mentors
                  </Link>
                  <button
                    type="button"
                    onClick={() => switchWorkspaceTab("overview")}
                    className="px-5 py-2.5 rounded-full bg-[#FAF6F0] border border-[#E6DDD0] hover:bg-[#FAF4EC] text-deep text-sm font-medium transition-colors cursor-pointer"
                  >
                    Back to overview
                  </button>
                  <FormalGrievanceTriggerButton />
                </div>
              </section>

              {pendingRequests.length > 0 && (
                <section className="bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.03)] p-6">
                  <div className="flex items-baseline justify-between pb-4 border-b border-[#EFE7DA] mb-4">
                    <div>
                      <h3 className="text-lg font-semibold font-serif text-deep">
                        Pending introduction requests
                      </h3>
                      <p className="text-xs text-muted mt-0.5">
                        Mentors usually reply within 2&ndash;3 business days.
                      </p>
                    </div>
                    <span className="text-xs font-medium text-primary-700 tabular-nums">
                      {pendingRequests.length} pending
                    </span>
                  </div>

                  <div className="divide-y divide-[#EFE7DA]">
                    {pendingRequests.map((req) => (
                      <div
                        key={req.id}
                        className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <h4 className="text-sm font-semibold font-serif text-deep">
                            {req.mentorName}
                          </h4>
                          <p className="text-xs text-body">
                            {req.mentorRole} &bull; {req.mentorCompany}
                          </p>
                          {req.message && (
                            <p className="text-xs text-body mt-1.5 italic bg-[#FAF6F0] p-2.5 rounded-xl border border-[#E6DDD0] max-w-xl">
                              &ldquo;{req.message}&rdquo;
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-3 self-start sm:self-center">
                          <span className="text-[11px] font-mono text-muted tabular-nums">
                            {req.requestedAt}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-[#FAF4EC] text-deep text-[11px] font-medium border border-[#E6DDD0]">
                            Under review
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="bg-white rounded-2xl border border-[#E6DDD0] grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E6DDD0]">
                <div className="p-6 space-y-2">
                  <span className="text-xs font-mono text-primary-700">01</span>
                  <h3 className="text-base font-semibold font-serif text-deep">
                    Discover &amp; match
                  </h3>
                  <p className="text-xs text-body leading-relaxed">
                    Filter alumni by industry, graduation year, target roles, and affinity scores.
                  </p>
                  <Link
                    href="/student/mentors"
                    className="inline-block text-xs font-medium text-primary-700 hover:text-deep pt-1"
                  >
                    Explore directory &rarr;
                  </Link>
                </div>

                <div className="p-6 space-y-2">
                  <span className="text-xs font-mono text-primary-700">02</span>
                  <h3 className="text-base font-semibold font-serif text-deep">
                    Request an intro
                  </h3>
                  <p className="text-xs text-body leading-relaxed">
                    Send a tailored note outlining career milestones, resume focus, or technical topics.
                  </p>
                  <p className="text-xs text-muted pt-1">Capacity-protected intake</p>
                </div>

                <div className="p-6 space-y-2">
                  <span className="text-xs font-mono text-primary-700">03</span>
                  <h3 className="text-base font-semibold font-serif text-deep">
                    Track &amp; progress
                  </h3>
                  <p className="text-xs text-body leading-relaxed">
                    Unlock 1-on-1 agendas, shared notes, private chat, and reputation points once paired.
                  </p>
                  <p className="text-xs text-deep font-medium pt-1">
                    +20 pts per completed task
                  </p>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PERFORMANCE & ANALYTICS (MERGED) */}
      {workspaceTab === "analytics" && (
        <div key="analytics" className="alma-step-enter">
          <StudentAnalyticsView
            analytics={resolvedAnalytics}
            studentName={studentName}
            embedded
            onBackToOverview={() => switchWorkspaceTab("overview")}
          />
        </div>
      )}
        </div>
      </div>

      {/* Multi-Step Add Personal Sub-Task Modal */}
      <MultiStepModal
        isOpen={showAddTask}
        onClose={() => !isCreatingTask && setShowAddTask(false)}
        title="Add personal sub-task"
        subtitle="Track self-directed goals alongside mentor assignments"
        steps={STUDENT_TASK_STEPS}
        currentStep={addTaskStep}
        onStepChange={handleAddTaskStepChange}
        isSubmitting={isCreatingTask}
        submitLabel="Add task"
        onSubmit={handleCreateTask}
        error={addTaskError}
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
                placeholder="e.g., Implement Redis caching benchmark"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-sm text-deep focus:bg-white focus:outline-none focus:border-deep"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-deep">
                Notes (optional)
              </label>
              <textarea
                rows={3}
                placeholder="Notes, links, or self-review criteria..."
                value={newTaskDescription}
                onChange={(e) => setNewTaskDescription(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-xs text-deep focus:bg-white focus:outline-none focus:border-deep resize-none"
              />
            </div>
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
                const val = getStudentOffsetIso(opt.days);
                return (
                  <button
                    key={opt.days}
                    type="button"
                    onClick={() => setNewTaskDate(val)}
                    className={`px-3 py-1.5 rounded-full border text-xs transition-colors cursor-pointer ${
                      newTaskDate === val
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
                value={newTaskDate}
                onChange={(e) => setNewTaskDate(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-xs font-mono text-deep focus:bg-white focus:outline-none focus:border-deep"
              />
            </div>

            <p className="text-xs text-body pt-2 border-t border-[#EFE7DA] tabular-nums">
              Saving <strong className="font-medium text-deep">{newTaskTitle}</strong> due{" "}
              {newTaskDate
                ? new Date(`${newTaskDate}T12:00:00`).toLocaleDateString("en-US", {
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

      {/* Edit Task Modal */}
      {editingTask && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-deep/30 backdrop-blur-sm">
          <div className="alma-pop-in bg-white rounded-2xl border border-[#E6DDD0] max-w-md w-full p-6 sm:p-7 shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] space-y-5">
            <div className="flex items-start justify-between border-b border-[#EFE7DA] pb-4">
              <div>
                <h3 className="text-xl font-semibold font-serif text-deep">
                  Edit Personal Task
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
    </div>
  );
}
