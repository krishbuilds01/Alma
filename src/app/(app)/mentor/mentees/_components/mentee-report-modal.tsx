"use client";

import React, { useState, useEffect, useMemo } from "react";
import Image from "next/image";
import { X } from "lucide-react";
import {
  getAttachmentViewUrl,
  getAttachmentDownloadUrl,
  formatAttachmentBytes,
} from "@/lib/chat-attachments";
import { categorizeTasks, isTaskExpired } from "@/lib/utils/tasks";
import { formatRelativeTaskDate } from "@/lib/utils/session-time";
import { ModalPortal } from "@/components/shared/modal-portal";

export interface MenteeReportTaskItem {
  id: string;
  title: string;
  dueDate: string;
  completed: boolean;
  completedAt?: string;
  pointsAwarded?: boolean;
}

export interface MenteeReportSessionItem {
  id: string;
  title: string;
  date: string;
  time: string;
  durationMinutes: number;
  status: "scheduled" | "completed" | "cancelled";
  isCohort: boolean;
  location?: string;
  attachedNote?: {
    id: string;
    title: string;
    fileName?: string;
    fileType?: string;
    fileUrl?: string;
    fileSize?: number;
  };
}

export interface MenteeReportData {
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  completionRate: number; // 0 to 100
  tasks: MenteeReportTaskItem[];
  totalSessions: number;
  completedSessions: number;
  scheduledSessions: number;
  totalMinutesMentored: number;
  sessions: MenteeReportSessionItem[];
}

export interface MenteeReportMentee {
  id: string;
  name: string;
  avatarUrl?: string;
  major?: string;
  graduationYear?: number;
  startDate: string;
  careerProfile?: {
    totalPoints?: number;
    targetIndustries?: string[];
    skillsToDevelop?: string[];
    skills?: string[];
    projects?: unknown[];
    experience?: unknown[];
  };
  report: MenteeReportData;
}

interface MenteeReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  mentee: MenteeReportMentee | null;
  onOpenAddTask?: () => void;
}

export function MenteeReportModal({
  isOpen,
  onClose,
  mentee,
  onOpenAddTask,
}: MenteeReportModalProps) {
  const [activeTab, setActiveTab] = useState<"tasks" | "sessions" | "snapshot">("tasks");
  const [taskFilter, setTaskFilter] = useState<"all" | "ongoing" | "completed" | "missed">("all");
  const [sessionFilter, setSessionFilter] = useState<"all" | "completed" | "scheduled">("all");
  const [copiedSessionId, setCopiedSessionId] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    if (isOpen) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  const { report } = mentee || { report: { tasks: [], sessions: [] } as unknown as MenteeReportData };

  const categorizedTasks = useMemo(() => {
    if (!report?.tasks) return { ongoing: [], completed: [], missed: [] };
    return categorizeTasks(report.tasks);
  }, [report?.tasks]);

  const filteredTasks = useMemo(() => {
    if (taskFilter === "ongoing") return categorizedTasks.ongoing;
    if (taskFilter === "completed") return categorizedTasks.completed;
    if (taskFilter === "missed") return categorizedTasks.missed;
    return report?.tasks || [];
  }, [taskFilter, categorizedTasks, report?.tasks]);

  if (!isOpen || !mentee) return null;

  const initials = mentee.name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const formattedPairedDate = new Date(mentee.startDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const hoursMentored = (report.totalMinutesMentored / 60).toFixed(1);

  const handleCopyLink = (sessionId: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedSessionId(sessionId);
    setTimeout(() => setCopiedSessionId(null), 2000);
  };

  const filteredSessions = report.sessions.filter((s) => {
    if (sessionFilter === "completed") return s.status === "completed";
    if (sessionFilter === "scheduled") return s.status === "scheduled";
    return true;
  });

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Progress report for ${mentee.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        className="alma-backdrop-fade fixed inset-0 bg-deep/30 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="alma-pop-in relative z-10 bg-white rounded-2xl border border-[#E6DDD0] max-w-2xl w-full max-h-[90vh] flex flex-col shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] overflow-hidden">
        {/* Header */}
        <div className="px-6 sm:px-7 pt-6 pb-5 border-b border-[#EFE7DA] space-y-5 shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-[#EFE7DA] text-deep font-serif font-semibold flex items-center justify-center text-sm border border-[#E6DDD0] shrink-0">
                {mentee.avatarUrl ? (
                  <Image
                    src={mentee.avatarUrl}
                    alt={mentee.name}
                    fill
                    className="object-cover"
                    sizes="48px"
                  />
                ) : (
                  <span>{initials}</span>
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-semibold text-deep font-serif leading-tight truncate">
                  {mentee.name}
                </h2>
                <p className="text-xs text-muted mt-0.5 truncate">
                  {mentee.major || "Computer Science"} &middot; Class of{" "}
                  {mentee.graduationYear || 2026} &middot; Paired {formattedPairedDate}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-full text-muted hover:text-deep hover:bg-[#FAF4EC] transition-colors cursor-pointer shrink-0"
              aria-label="Close report"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Slim Editorial Ledger Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#EFE7DA] border-t border-[#EFE7DA] pt-4">
            <div className="py-1 sm:pr-4">
              <span className="text-xs text-muted block">Completion</span>
              <p className="text-xl font-semibold font-serif text-deep tabular-nums mt-0.5">
                {report.completionRate}%
              </p>
            </div>
            <div className="py-1 sm:px-4">
              <span className="text-xs text-muted block">Milestones</span>
              <p className="text-xl font-semibold font-serif text-deep tabular-nums mt-0.5">
                {categorizedTasks.completed.length}
                <span className="text-sm font-normal text-muted">/{report.totalTasks}</span>
              </p>
            </div>
            <div className="py-1 sm:px-4">
              <span className="text-xs text-muted block">Sessions</span>
              <p className="text-xl font-semibold font-serif text-deep tabular-nums mt-0.5">
                {report.totalSessions}
              </p>
            </div>
            <div className="py-1 sm:pl-4">
              <span className="text-xs text-muted block">Mentored</span>
              <p className="text-xl font-semibold font-serif text-deep tabular-nums mt-0.5">
                {hoursMentored} hrs
              </p>
            </div>
          </div>

          {/* Underline Tabs */}
          <div className="flex items-center gap-6 -mb-5 border-t border-[#EFE7DA]">
            {(
              [
                { id: "tasks", label: "Tasks", count: report.tasks.length },
                { id: "sessions", label: "Sessions", count: report.sessions.length },
                { id: "snapshot", label: "Career focus" },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[44px] py-2.5 text-sm border-b-2 -mb-px transition-colors cursor-pointer inline-flex items-center gap-2 ${
                    active
                      ? "border-primary-600 text-deep font-semibold"
                      : "border-transparent text-muted hover:text-deep font-medium"
                  }`}
                >
                  <span>{tab.label}</span>
                  {"count" in tab && typeof tab.count === "number" && tab.count > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[11px] font-semibold leading-none tabular-nums ${
                        active ? "bg-[#EFE7DA] text-deep" : "bg-[#FAF6F0] text-muted"
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="px-6 sm:px-7 py-5 overflow-y-auto flex-1 space-y-4">
          {activeTab === "tasks" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: "all", label: "All", count: report.tasks.length },
                      { id: "ongoing", label: "Ongoing", count: categorizedTasks.ongoing.length },
                      { id: "completed", label: "Completed", count: categorizedTasks.completed.length },
                      { id: "missed", label: "Missed", count: categorizedTasks.missed.length },
                    ] as const
                  ).map((f) => {
                    const active = taskFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTaskFilter(f.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                          active
                            ? "bg-[#FAF4EC] border-primary-600 text-deep"
                            : "bg-white border-[#E6DDD0] text-muted hover:text-deep"
                        }`}
                      >
                        {f.label}
                        {f.count > 0 ? ` · ${f.count}` : ""}
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredTasks.length > 0 ? (
                <div
                  key={taskFilter}
                  className="h-[256px] overflow-y-auto overflow-x-hidden overscroll-contain alma-thin-scroll pr-1 divide-y divide-[#EFE7DA]"
                >
                  {filteredTasks.map((task) => {
                    const isMissed = !task.completed && isTaskExpired(task.dueDate);
                    const dateLabel = task.completed
                      ? formatRelativeTaskDate(task.completedAt || task.dueDate, "done")
                      : isMissed
                      ? formatRelativeTaskDate(task.dueDate, "overdue")
                      : formatRelativeTaskDate(task.dueDate, "due");

                    return (
                      <div
                        key={task.id}
                        className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <h4
                            className={`text-sm font-medium leading-snug ${
                              task.completed ? "line-through text-muted" : "text-deep"
                            }`}
                          >
                            {task.title}
                          </h4>
                          <p
                            className={`text-xs mt-0.5 tabular-nums ${
                              isMissed ? "text-rose-700 font-medium" : "text-muted"
                            }`}
                          >
                            {dateLabel}
                            {task.pointsAwarded ? " · +20 pts" : ""}
                          </p>
                        </div>

                        <span
                          className={`text-xs font-medium shrink-0 ${
                            task.completed
                              ? "text-primary-700"
                              : isMissed
                              ? "text-rose-700"
                              : "text-muted"
                          }`}
                        >
                          {task.completed ? "Completed" : isMissed ? "Missed" : "Ongoing"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div
                  key={taskFilter}
                  className="h-[256px] flex items-center justify-center text-center text-xs text-muted"
                >
                  <p>
                    {taskFilter === "completed"
                      ? "No completed milestones yet."
                      : taskFilter === "missed"
                      ? "No missed deadlines."
                      : taskFilter === "ongoing"
                      ? "No ongoing tasks right now."
                      : "No milestones assigned to this mentee yet."}
                  </p>
                </div>
              )}
            </div>
          )}

          {activeTab === "sessions" && (
            <div className="space-y-4">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: "all", label: "All", count: report.sessions.length },
                    { id: "completed", label: "Completed", count: report.completedSessions },
                    { id: "scheduled", label: "Scheduled", count: report.scheduledSessions },
                  ] as const
                ).map((f) => {
                  const active = sessionFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSessionFilter(f.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer tabular-nums ${
                        active
                          ? "bg-[#FAF4EC] border-primary-600 text-deep"
                          : "bg-white border-[#E6DDD0] text-muted hover:text-deep"
                      }`}
                    >
                      {f.label}
                      {f.count > 0 ? ` · ${f.count}` : ""}
                    </button>
                  );
                })}
              </div>

              {filteredSessions.length > 0 ? (
                <div className="divide-y divide-[#EFE7DA]">
                  {filteredSessions.map((sess) => {
                    const formattedDate = new Date(sess.date).toLocaleDateString("en-US", {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                    });

                    return (
                      <div key={sess.id} className="py-4 first:pt-1 last:pb-1 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                          <div>
                            <h4 className="text-base font-semibold font-serif text-deep">
                              {sess.title}
                            </h4>
                            <p className="text-xs text-body mt-0.5 tabular-nums">
                              {formattedDate} &middot; {sess.time} &middot; {sess.durationMinutes} min
                              {sess.isCohort ? " · Cohort" : ""}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-medium shrink-0 ${
                              sess.status === "completed"
                                ? "text-primary-700"
                                : sess.status === "cancelled"
                                ? "text-rose-700"
                                : "text-muted"
                            }`}
                          >
                            {sess.status === "completed"
                              ? "Completed"
                              : sess.status === "cancelled"
                              ? "Cancelled"
                              : "Scheduled"}
                          </span>
                        </div>

                        {(sess.location || sess.attachedNote) && (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                            {sess.location && (
                              <button
                                type="button"
                                onClick={() => handleCopyLink(sess.id, sess.location!)}
                                className="text-primary-700 hover:text-deep font-medium cursor-pointer"
                              >
                                {copiedSessionId === sess.id ? "Link copied" : "Copy room link"}
                              </button>
                            )}

                            {sess.attachedNote?.fileUrl ? (
                              <div className="inline-flex items-center gap-2 text-body">
                                <span className="text-muted">Attachment:</span>
                                <a
                                  href={getAttachmentViewUrl(
                                    sess.attachedNote.fileUrl,
                                    sess.attachedNote.fileName
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-medium text-deep hover:text-primary-700 underline underline-offset-4 decoration-[#D8CEC0]"
                                >
                                  {sess.attachedNote.fileName}
                                </a>
                                {sess.attachedNote.fileSize && (
                                  <span className="text-muted">
                                    ({formatAttachmentBytes(sess.attachedNote.fileSize)})
                                  </span>
                                )}
                                <a
                                  href={getAttachmentDownloadUrl(
                                    sess.attachedNote.fileUrl,
                                    sess.attachedNote.fileName
                                  )}
                                  download={sess.attachedNote.fileName || "materials"}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-primary-700 hover:text-deep font-medium"
                                >
                                  Download
                                </a>
                              </div>
                            ) : sess.attachedNote ? (
                              <span className="text-muted">
                                Note: <span className="text-deep">{sess.attachedNote.title}</span>
                              </span>
                            ) : null}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-muted">
                  No sessions recorded with {mentee.name} yet.
                </p>
              )}
            </div>
          )}

          {activeTab === "snapshot" && (
            <div className="divide-y divide-[#EFE7DA]">
              <div className="pb-4 space-y-2">
                <h3 className="text-sm font-semibold text-deep">Target industries</h3>
                {mentee.careerProfile?.targetIndustries &&
                mentee.careerProfile.targetIndustries.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {mentee.careerProfile.targetIndustries.map((ind, i) => (
                      <span
                        key={i}
                        className="px-3 py-1 rounded-full bg-[#FAF6F0] border border-[#E6DDD0] text-deep text-xs font-medium"
                      >
                        {ind}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted">No target industries declared.</p>
                )}
              </div>

              <div className="py-4 space-y-2">
                <h3 className="text-sm font-semibold text-deep">Skills in progress</h3>
                {mentee.careerProfile?.skillsToDevelop &&
                mentee.careerProfile.skillsToDevelop.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {mentee.careerProfile.skillsToDevelop.map((skill, i) => (
                      <span
                        key={i}
                        className="px-3 py-1 rounded-full bg-[#FAF4EC] border border-[#E6DDD0] text-primary-700 text-xs font-medium"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted">No specific target skills listed.</p>
                )}
              </div>

              <div className="pt-4 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-deep">Reputation points</h3>
                  <p className="text-xs text-muted mt-0.5">
                    Earned through completed milestones
                  </p>
                </div>
                <span className="text-xl font-semibold font-serif text-deep tabular-nums">
                  +{mentee.careerProfile?.totalPoints || 0} pts
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Clean White Footer */}
        <div className="px-6 sm:px-7 py-4 border-t border-[#EFE7DA] bg-white flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-3 text-xs font-medium text-muted hover:text-deep transition-colors cursor-pointer"
          >
            Close
          </button>
          {onOpenAddTask && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAddTask();
              }}
              className="min-h-[40px] px-5 py-2 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              Assign milestone
            </button>
          )}
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
