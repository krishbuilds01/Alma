"use client";

import React, { useState, useTransition, useMemo } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Calendar,
  Clock,
  Video,
  Sparkles,
  CheckCircle2,
  Circle,
  Target,
  ArrowRight,
  Plus,
  Award,
  Pencil,
  Trash2,
  Shield,
  AlertCircle,
  X,
  ListChecks,
  ChevronLeft,
  ChevronRight,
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
export { isTaskExpired };

export interface UpcomingSessionData {
  id: string;
  title: string;
  date: string;
  time: string;
  durationMinutes?: number;
  isCohort?: boolean;
  location?: string | null;
  linkNotice?: string;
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
}

export function StudentDashboardView({
  studentName,
  totalPoints: initialPoints,
  upcomingSessions,
  goalsData,
  initialTasks,
}: StudentDashboardViewProps) {
  const [tasks, setTasks] = useState<DashboardTaskItem[]>(initialTasks);
  const [points, setPoints] = useState(initialPoints);
  const [isPending, startTransition] = useTransition();
  const [notification, setNotification] = useState<string | null>(null);
  const [activeSessionIndex, setActiveSessionIndex] = useState(0);
  const [isCalendarPaused, setIsCalendarPaused] = useState(false);

  // Sync state if server revalidates with fresh data
  React.useEffect(() => {
    setTasks(initialTasks);
  }, [initialTasks]);

  React.useEffect(() => {
    setPoints(initialPoints);
  }, [initialPoints]);

  // Auto-roll upcoming sessions every 15 seconds when multiple exist (resets on manual step, pauses on hover/focus)
  React.useEffect(() => {
    if (upcomingSessions.length <= 1 || isCalendarPaused) return;
    const timer = setInterval(() => {
      setActiveSessionIndex((prev) => (prev + 1) % upcomingSessions.length);
    }, 15_000);
    return () => clearInterval(timer);
  }, [upcomingSessions.length, isCalendarPaused, activeSessionIndex]);

  const safeSessionIndex =
    upcomingSessions.length > 0 ? activeSessionIndex % upcomingSessions.length : 0;
  const currentSession = upcomingSessions[safeSessionIndex] || null;

  const handlePrevSession = () => {
    if (upcomingSessions.length <= 1) return;
    setActiveSessionIndex(
      (prev) => (prev - 1 + upcomingSessions.length) % upcomingSessions.length
    );
  };

  const handleNextSession = () => {
    if (upcomingSessions.length <= 1) return;
    setActiveSessionIndex((prev) => (prev + 1) % upcomingSessions.length);
  };

  // New task modal state
  const [showAddTask, setShowAddTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDescription, setNewTaskDescription] = useState("");
  const [newTaskDate, setNewTaskDate] = useState("");

  // Edit task modal state
  const [editingTask, setEditingTask] = useState<DashboardTaskItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const handleToggle = (task: DashboardTaskItem) => {
    const nextCompleted = !task.completed;
    const pointsDelta = nextCompleted ? 20 : -20;

    // 1. Instant optimistic UI update (0ms latency, Instagram-like feel)
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, completed: nextCompleted } : t))
    );

    setPoints((prev) => Math.max(0, prev + pointsDelta));
    if (nextCompleted) {
      setNotification("🎉 +20 Reputation Points Earned!");
    } else {
      setNotification(null);
    }

    // 2. Asynchronous background database persistence
    startTransition(async () => {
      try {
        const res = await toggleActionCompletion(task.id, nextCompleted);
        if (res.success) {
          if (res.totalPoints !== undefined) {
            setPoints(res.totalPoints);
          }
        } else {
          // Revert optimistically on server error
          setTasks((prev) =>
            prev.map((t) => (t.id === task.id ? { ...t, completed: task.completed } : t))
          );
          setPoints((prev) => Math.max(0, prev - pointsDelta));
          setNotification("Failed to update task. Please try again.");
        }
      } catch {
        // Revert on network exception
        setTasks((prev) =>
          prev.map((t) => (t.id === task.id ? { ...t, completed: task.completed } : t))
        );
        setPoints((prev) => Math.max(0, prev - pointsDelta));
        setNotification("Network error. Please try again.");
      }
    });
  };

  const [isCreatingTask, setIsCreatingTask] = useState(false);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingTask) return;
    if (!newTaskTitle.trim() || !newTaskDate) return;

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
        setNewTaskDate("");
        setShowAddTask(false);
        setNotification("Personal sub-task added.");
      } else {
        setNotification(res.error || "Failed to create task.");
      }
    } catch {
      setNotification("Network error while creating task.");
    } finally {
      setIsCreatingTask(false);
    }
  };

  const handleOpenEdit = (task: DashboardTaskItem) => {
    if (task.addedBy === "mentor") {
      setNotification("Mentor-assigned tasks cannot be edited.");
      return;
    }
    setEditingTask(task);
    setEditTitle(task.title);
    setEditDescription(task.description || "");
    setEditDueDate(formatDateForInput(task.dueDate));
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    if (!editTitle.trim()) {
      setEditError("Task title is required.");
      return;
    }
    if (!editDueDate) {
      setEditError("Due date is required.");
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
        setNotification(res.error || "Failed to update task.");
      } else {
        setNotification("Task updated successfully.");
      }
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === oldTask.id ? oldTask : t)));
      setNotification("Network error while updating task.");
    }
  };

  const handleDeleteTask = async (task: DashboardTaskItem) => {
    if (task.addedBy === "mentor") {
      setNotification("Mentor-assigned tasks cannot be deleted.");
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
        setNotification(res.error || "Failed to delete task.");
      } else {
        setNotification("Task deleted.");
      }
    } catch {
      setTasks((prev) => [...prev, task]);
      setNotification("Network error while deleting task.");
    }
  };

  // Tab state matching Daily Planner UI specification
  const [taskTab, setTaskTab] = useState<"ongoing" | "completed" | "missed">("ongoing");

  // Categorize tasks using shared helper
  const { ongoing, completed, missed } = useMemo(() => {
    return categorizeTasks(tasks);
  }, [tasks]);

  // Arrange task checklist according to active tab
  const displayedTasks = useMemo(() => {
    if (taskTab === "ongoing") {
      return [...ongoing].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
    }
    if (taskTab === "completed") {
      return [...completed].sort((a, b) => {
        const timeA = a.completedAt ? new Date(a.completedAt).getTime() : new Date(a.dueDate).getTime();
        const timeB = b.completedAt ? new Date(b.completedAt).getTime() : new Date(b.dueDate).getTime();
        return timeB - timeA;
      });
    }
    return [...missed].sort((a, b) => new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime());
  }, [taskTab, ongoing, completed, missed]);

  // SVG Radial Ring Calculation for Goals
  const radius = 42;
  const circumference = 2 * Math.PI * radius;

  const completedTaskCount = completed.length;
  const totalTaskCount = tasks.length;
  const currentPercentage = totalTaskCount > 0
    ? Math.round((completedTaskCount / totalTaskCount) * 100)
    : goalsData.percentage;
  const strokeDashoffset =
    circumference - (currentPercentage / 100) * circumference;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* =====================================================================
          GREETING & REPUTATION BANNER
      ====================================================================== */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold font-serif text-stone-900 mt-1">
            Keep your career moving forward.
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 mt-1">
            {`Welcome back, ${studentName}. Track your upcoming sessions, milestones, and active goals.`}
          </p>
        </div>

        {/* Reputation Points Pill */}
        <div className="flex items-center gap-3">
          <div className="px-4 py-2 rounded-2xl bg-white border border-stone-200 shadow-2xs flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary-600/10 flex items-center justify-center text-primary-600">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] font-mono text-stone-400">Reputed Points</p>
              <p className="text-sm font-bold text-stone-900 flex items-center gap-1">
                <span>{points} pts</span>
              </p>
            </div>
          </div>
        </div>
      </div>

      {notification && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between animate-fadeIn shadow-2xs">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-emerald-600" />
            <span>{notification}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="text-emerald-700 hover:text-emerald-900 font-bold"
          >
            &times;
          </button>
        </div>
      )}

      {/* =====================================================================
          2-COLUMN TOP ROW: UPCOMING SESSION + GOALS RADIAL CHART
      ====================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* 1. NEXT ON YOUR CALENDAR WIDGET (2 COLS) */}
        <section
          className="lg:col-span-2 bg-white rounded-3xl border border-stone-200/90 p-6 shadow-xs flex flex-col justify-between"
          onMouseEnter={() => setIsCalendarPaused(true)}
          onMouseLeave={() => setIsCalendarPaused(false)}
          onFocus={() => setIsCalendarPaused(true)}
          onBlur={() => setIsCalendarPaused(false)}
        >
          <div>
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-primary-600" />
                <span>Next on Your Calendar</span>
              </h2>

              {upcomingSessions.length > 1 ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-stone-500 tabular-nums">
                    {safeSessionIndex + 1} / {upcomingSessions.length}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handlePrevSession}
                      aria-label="Previous upcoming session"
                      className="p-1 rounded-lg border border-stone-200 text-stone-500 hover:text-stone-900 hover:bg-stone-50 transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNextSession}
                      aria-label="Next upcoming session"
                      className="p-1 rounded-lg border border-stone-200 text-stone-500 hover:text-stone-900 hover:bg-stone-50 transition-colors"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <span className="text-xs font-mono text-stone-400">Step 4 Widget</span>
              )}
            </div>

            {currentSession ? (
              <div className="space-y-3">
                <div
                  key={currentSession.id}
                  className="p-5 rounded-2xl bg-background border border-stone-200/80 space-y-4 animate-fadeIn transition-opacity duration-300"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-stone-200 border border-stone-300 relative shrink-0">
                        {currentSession.mentorAvatarUrl ? (
                          <Image
                            src={currentSession.mentorAvatarUrl}
                            alt={currentSession.mentorName}
                            fill
                            sizes="48px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center font-bold text-sm text-stone-600 bg-stone-100">
                            {currentSession.mentorName
                              .split(" ")
                              .map((p) => p[0])
                              .join("")
                              .slice(0, 2)
                              .toUpperCase()}
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-stone-900">
                            {currentSession.mentorName}
                          </span>
                          {currentSession.isCohort && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary-600/10 text-primary-600 border border-primary-600/20">
                              Cohort Session
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-500">
                          {currentSession.mentorJobTitle} &bull; {currentSession.mentorCompany}
                        </p>
                        <p className="text-xs font-medium text-stone-800 mt-1">
                          {currentSession.title}
                        </p>
                      </div>
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-xs font-mono font-semibold text-stone-800 shadow-2xs">
                        <Clock className="w-3.5 h-3.5 text-primary-600" />
                        <span>{currentSession.time}</span>
                      </span>
                      <p className="text-[11px] text-stone-400 font-mono mt-1">
                        {new Date(currentSession.date).toLocaleDateString("en-US", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                  </div>

                  {currentSession.prerequisites && currentSession.prerequisites.length > 0 && (
                    <div className="pt-3 border-t border-stone-200/60">
                      <p className="text-[11px] font-semibold text-stone-700 mb-1.5">
                        Agenda &amp; Prerequisites:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {currentSession.prerequisites.map((req, rIdx) => (
                          <span
                            key={rIdx}
                            className="px-2 py-0.5 rounded-md bg-white text-[11px] font-mono text-stone-700 border border-stone-200"
                          >
                            {req}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 flex items-center justify-between gap-3">
                    <span className="text-[11px] text-stone-400 font-mono">
                      Verified Alma Video Room Protected
                    </span>
                    {currentSession.location ? (
                      <a
                        href={currentSession.location}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors shadow-2xs shrink-0"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>Join Video Consultation</span>
                      </a>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200/80 text-[11px] font-mono">
                        <Clock className="w-3 h-3 text-amber-600" />
                        <span>{currentSession.linkNotice || "Link available 15 minutes before session"}</span>
                      </div>
                    )}
                  </div>
                </div>

                {upcomingSessions.length > 1 && (
                  <div className="flex items-center justify-center gap-1.5 pt-1" role="tablist" aria-label="Upcoming sessions navigation">
                    {upcomingSessions.map((sess, idx) => (
                      <button
                        key={sess.id}
                        type="button"
                        role="tab"
                        aria-selected={idx === safeSessionIndex}
                        aria-label={`View upcoming session ${idx + 1}: ${sess.title}`}
                        onClick={() => setActiveSessionIndex(idx)}
                        className={`h-1.5 rounded-full transition-all ${
                          idx === safeSessionIndex
                            ? "w-6 bg-primary-600"
                            : "w-1.5 bg-stone-300 hover:bg-stone-400"
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-8 rounded-2xl border-2 border-dashed border-stone-200 text-center bg-stone-50/60">
                <Calendar className="w-8 h-8 text-stone-300 mx-auto mb-2" />
                <p className="text-sm font-semibold text-stone-700">No session scheduled</p>
                <p className="text-xs text-stone-400 max-w-sm mx-auto mt-1 mb-4">
                  Connect with your verified mentor or schedule your next check-in to keep momentum.
                </p>
                <Link
                  href="/student/mentors"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white border border-stone-300 text-xs font-medium text-stone-700 hover:bg-stone-50 shadow-2xs"
                >
                  <span>Find a Mentor</span>
                  <ArrowRight className="w-3 h-3 text-primary-600" />
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* 2. "YOUR GOALS" RADIAL PROGRESS CHART (1 COL) */}
        <section className="bg-white rounded-3xl border border-stone-200/90 p-6 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
                <Target className="w-4 h-4 text-primary-600" />
                <span>Your Goals</span>
              </h2>
              <span className="text-xs font-mono font-bold text-primary-600">
                {currentPercentage}%
              </span>
            </div>

            {/* Circular Progress Ring */}
            <div className="flex flex-col items-center justify-center my-4">
              <div className="relative w-36 h-36 flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    className="text-stone-100"
                    strokeWidth="8"
                    stroke="currentColor"
                    fill="transparent"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    className="text-primary-600 transition-all duration-1000 ease-out"
                    strokeWidth="8"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="round"
                    stroke="currentColor"
                    fill="transparent"
                  />
                </svg>

                <div className="absolute flex flex-col items-center justify-center text-center">
                  <span className="text-2xl font-bold font-mono text-stone-900">
                    {currentPercentage}%
                  </span>
                  <span className="text-[10px] text-stone-400 uppercase tracking-wider font-mono">
                    Completed
                  </span>
                </div>
              </div>
            </div>

            {/* Goal Breakdown Metrics */}
            <div className="grid grid-cols-3 gap-2 text-center pt-3 border-t border-stone-100">
              <div className="p-2 rounded-xl bg-blue-50/70 border border-blue-100/70">
                <p className="text-[10px] font-mono text-blue-700 uppercase font-semibold">Ongoing</p>
                <p className="text-sm font-bold text-blue-900">{ongoing.length}</p>
              </div>
              <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-100/70">
                <p className="text-[10px] font-mono text-emerald-700 uppercase font-semibold">Completed</p>
                <p className="text-sm font-bold text-emerald-900">{completed.length}</p>
              </div>
              <div className="p-2 rounded-xl bg-rose-50/70 border border-rose-100/70">
                <p className="text-[10px] font-mono text-rose-700 uppercase font-semibold">Missed</p>
                <p className="text-sm font-bold text-rose-900">{missed.length}</p>
              </div>
            </div>
          </div>

          <div className="pt-4">
            <Link
              href="/student/mentorship"
              className="w-full py-2 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>View Mentorship Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>
      </div>

      {/* =====================================================================
          DAILY PLANNER & TASKS (Matching Reference UI)
      ====================================================================== */}
      <section className="bg-white rounded-3xl border border-stone-200/90 p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-stone-900 tracking-tight flex items-center gap-2">
              <span>Daily Planner</span>
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Organize and track your mentorship milestones, action items, and personal sub-tasks.
            </p>
          </div>
        </div>

        {/* Segmented Pill Control Bar (Ongoing, Completed, Missed) */}
        <div className="p-1 rounded-2xl bg-stone-100/80 border border-stone-200/90 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTaskTab("ongoing")}
            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold transition-all text-center cursor-pointer ${
              taskTab === "ongoing"
                ? "bg-blue-100/80 text-blue-900 shadow-2xs border border-blue-200/60"
                : "text-stone-600 hover:text-stone-900 hover:bg-stone-200/50"
            }`}
          >
            Ongoing ({ongoing.length})
          </button>

          <button
            type="button"
            onClick={() => setTaskTab("completed")}
            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold transition-all text-center cursor-pointer ${
              taskTab === "completed"
                ? "bg-blue-100/80 text-blue-900 shadow-2xs border border-blue-200/60"
                : "text-stone-600 hover:text-stone-900 hover:bg-stone-200/50"
            }`}
          >
            Completed ({completed.length})
          </button>

          <button
            type="button"
            onClick={() => setTaskTab("missed")}
            className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-semibold transition-all text-center cursor-pointer ${
              taskTab === "missed"
                ? "bg-blue-100/80 text-blue-900 shadow-2xs border border-blue-200/60"
                : missed.length > 0
                ? "text-rose-600 hover:text-rose-700 hover:bg-rose-50 font-bold"
                : "text-stone-600 hover:text-stone-900 hover:bg-stone-200/50"
            }`}
          >
            Missed ({missed.length})
          </button>
        </div>

        {displayedTasks.length > 0 ? (
          <div className="divide-y divide-stone-100">
            {displayedTasks.map((task) => {
              const isMissed = taskTab === "missed" || (!task.completed && isTaskExpired(task.dueDate));

              return (
                <div
                  key={task.id}
                  className={`py-3.5 px-2 rounded-xl transition-colors flex items-start justify-between gap-4 group ${
                    isMissed ? "hover:bg-rose-50/30" : "hover:bg-stone-50/70"
                  }`}
                >
                  <div
                    className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer group/task"
                    onClick={() => !isPending && handleToggle(task)}
                  >
                    <button
                      type="button"
                      disabled={isPending}
                      aria-label={task.completed ? "Mark task incomplete" : "Mark task complete"}
                      className="text-stone-400 hover:text-primary-600 transition-colors shrink-0 cursor-pointer p-0.5 mt-0.5"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isPending) handleToggle(task);
                      }}
                      title={
                        task.completed
                          ? "Mark as incomplete"
                          : isMissed
                          ? "Click to complete late"
                          : "Mark as complete"
                      }
                    >
                      {task.completed ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 fill-emerald-50" />
                      ) : isMissed ? (
                        <Circle className="w-5 h-5 text-rose-400 group-hover/task:text-emerald-600" />
                      ) : (
                        <Circle className="w-5 h-5 group-hover/task:text-primary-600" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-medium transition-all select-none ${
                          task.completed
                            ? "line-through text-stone-400"
                            : "text-stone-800 group-hover/task:text-stone-950"
                        }`}
                      >
                        {task.title}
                      </p>
                      {task.description && (
                        <p className="text-xs text-stone-500 mt-1 line-clamp-2 select-none leading-relaxed">
                          {task.description}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 mt-1 select-none">
                        {task.completed ? (
                          <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md font-mono flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            Completed on{" "}
                            {task.completedAt
                              ? new Date(task.completedAt).toLocaleDateString("en-US", {
                                  month: "short",
                                  day: "numeric",
                                })
                              : "Finished"}
                          </span>
                        ) : isMissed ? (
                          <span className="text-[10px] text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md font-mono flex items-center gap-1 font-semibold">
                            <AlertCircle className="w-3 h-3 text-rose-600" />
                            Missed Deadline &bull;{" "}
                            {new Date(task.dueDate).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </span>
                        ) : (
                          <span className="text-[11px] text-stone-400 font-mono flex items-center gap-1.5">
                            <Clock className="w-3 h-3 text-stone-400" />
                            Due{" "}
                            {new Date(task.dueDate).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 pt-0.5">
                    {task.addedBy === "mentor" ? (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-primary-600/10 text-primary-600 border border-primary-600/20 flex items-center gap-1">
                        <Shield className="w-3 h-3" />
                        Mentor Assigned (+20 pts)
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-stone-100 text-stone-600">
                          Personal Task
                        </span>
                        {!task.completed && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenEdit(task);
                            }}
                            title="Edit personal task"
                            className="p-1.5 text-stone-400 hover:text-primary-600 hover:bg-stone-100 rounded-lg transition-colors cursor-pointer"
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
                          title="Delete personal task"
                          className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Centered Empty State (Matching Reference UI) */
          <div className="py-12 flex flex-col items-center justify-center text-center animate-in fade-in duration-150">
            <div className="w-14 h-14 rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 mb-3.5 shadow-2xs">
              <ListChecks className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-stone-900">
              {taskTab === "ongoing"
                ? "No tasks for today"
                : taskTab === "completed"
                ? "No completed tasks yet"
                : "No missed deadlines"}
            </h3>
            <p className="text-xs text-stone-500 mt-1 max-w-xs leading-relaxed">
              {taskTab === "ongoing"
                ? "Add your tasks to see your daily plan here"
                : taskTab === "completed"
                ? "Complete an ongoing or missed task to celebrate your progress"
                : "Great job! All your tasks are completed or currently on track"}
            </p>
          </div>
        )}

        {/* Bottom Action Footer (Matching Reference UI) */}
        <div className="pt-3 border-t border-stone-200/80">
          <button
            type="button"
            onClick={() => setShowAddTask(true)}
            className="w-full py-2.5 px-4 rounded-xl border border-dashed border-stone-300 hover:border-primary-400 bg-stone-50/50 hover:bg-stone-50 text-stone-700 hover:text-primary-600 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs"
          >
            <Plus className="w-4 h-4 text-stone-500" />
            <span>Add tasks</span>
          </button>
        </div>
      </section>

      {/* Add Task Modal */}
      {showAddTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-stone-200 max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-base font-bold text-stone-900">Add Personal Sub-Task</h3>
              <button
                type="button"
                onClick={() => setShowAddTask(false)}
                className="text-stone-400 hover:text-stone-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Implement Redis caching layer"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:ring-1 focus:ring-primary-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Additional context or notes..."
                  value={newTaskDescription}
                  onChange={(e) => setNewTaskDescription(e.target.value)}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-900 focus:outline-none focus:ring-1 focus:ring-primary-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Due Date *
                </label>
                <input
                  type="date"
                  required
                  value={newTaskDate}
                  onChange={(e) => setNewTaskDate(e.target.value)}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-900 focus:outline-none focus:ring-1 focus:ring-primary-600"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShowAddTask(false)}
                  className="px-4 py-2 rounded-lg border border-stone-200 text-xs font-medium text-stone-600 hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-primary-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer transition-colors"
                >
                  Add Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Task Modal */}
      {editingTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-stone-200 max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-base font-bold text-stone-900">Edit Personal Task</h3>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="text-stone-400 hover:text-stone-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-600 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:ring-1 focus:ring-primary-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Description (Optional)
                </label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="Task details or requirements..."
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-900 focus:outline-none focus:ring-1 focus:ring-primary-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Due Date *
                </label>
                <input
                  type="date"
                  required
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-900 focus:outline-none focus:ring-1 focus:ring-primary-600"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="px-4 py-2 rounded-lg border border-stone-200 text-xs font-medium text-stone-600 hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-primary-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer transition-colors"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}