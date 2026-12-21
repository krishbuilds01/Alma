"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  MessageSquare,
  FileText,
  CheckCircle2,
  Circle,
  Compass,
  ShieldCheck,
  ArrowRight,
  Calendar,
  Clock,
  Video,
  Download,
  ExternalLink,
  X,
  Copy,
  Check,
  LogOut,
  Volume2,
  Star,
  Loader2,
  AlertCircle,
  MessageSquareWarning,
  Megaphone,
} from "lucide-react";
import { StudentBroadcastFeed } from "./student-broadcast-feed";
import { FormalGrievanceModal } from "@/components/shared/formal-grievance-panel";
import { ModalPortal } from "@/components/shared/modal-portal";
import {
  countUnreadAnnouncements,
  OfficerAnnouncementsPanel,
} from "@/components/shared/officer-announcements-strip";
import type { OfficerBroadcastItem } from "@/actions/governance";
import {
  getFileTypeInfo,
  getAttachmentDownloadUrl,
  getAttachmentViewUrl,
  formatAttachmentBytes,
} from "@/lib/chat-attachments";
import { TerminateMentorshipModal } from "@/components/shared/terminate-mentorship-modal";
import { useChatDrawer } from "@/components/shared/chat-drawer";
import { isTaskExpired } from "@/lib/utils/tasks";
import { toggleActionCompletion } from "@/actions/tasks";
import { submitSessionRatingAction } from "@/actions/feedback";
import {
  evaluateSessionRatingWindow,
  formatRemainingRatingTime,
  type SessionRatingStatus,
} from "@/lib/utils/session-rating";

export interface MentorshipSessionItem {
  id: string;
  title: string;
  date: string;
  rawDate: string;
  time: string;
  durationMinutes: number;
  location?: string | null;
  status: "scheduled" | "completed" | "cancelled";
  isCohort?: boolean;
  endTimeIso?: string;
  ratingStatus?: SessionRatingStatus;
  ratingDeadlineIso?: string;
  userRating?: {
    rating: number;
    comments?: string;
    submittedAt: string;
  };
  attachedNote?: {
    id: string;
    title: string;
    fileUrl?: string;
    fileName?: string;
    fileType?: string;
    fileSize?: number;
  };
}

export interface MentorshipSharedNoteItem {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  sessionId?: string;
}

export interface ActiveMentorshipData {
  mentorshipId: string;
  mentorId: string;
  mentorName: string;
  mentorRole: string;
  mentorCompany: string;
  mentorAvatarUrl?: string;
  startDate: string;
  sharedNotes: MentorshipSharedNoteItem[];
  completedTasks: Array<{
    id: string;
    title: string;
    completedAt?: string;
    addedBy: string;
  }>;
  activeTasks?: Array<{
    id: string;
    title: string;
    dueDate?: string;
    addedBy: string;
  }>;
  sessions: MentorshipSessionItem[];
}

function resolveSessionRatingEval(sess: MentorshipSessionItem) {
  if (sess.endTimeIso) {
    return evaluateSessionRatingWindow({
      sessionStatus: sess.status,
      endTimeMs: new Date(sess.endTimeIso).getTime(),
      hasUserRated: Boolean(sess.userRating),
    });
  }
  return {
    status:
      sess.ratingStatus ||
      (sess.status === "completed" ? ("open" as const) : ("upcoming" as const)),
    deadlineMs: 0,
    deadlineIso: sess.ratingDeadlineIso || "",
    remainingMs: 0,
  };
}

interface StudentMentorshipHubViewProps {
  mentorships: ActiveMentorshipData[];
  initialOfficerBroadcasts?: OfficerBroadcastItem[];
  embedded?: boolean;
}

export function StudentMentorshipHubView({
  mentorships: initialMentorships,
  initialOfficerBroadcasts,
  embedded = false,
}: StudentMentorshipHubViewProps) {
  const router = useRouter();
  const chatDrawer = useChatDrawer();
  const [mentorshipList, setMentorshipList] = useState(initialMentorships);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<
    "overview" | "broadcasts" | "office_announcements" | "notes" | "timeline" | "sessions"
  >("overview");
  const [officerBroadcasts, setOfficerBroadcasts] = useState<OfficerBroadcastItem[]>(
    initialOfficerBroadcasts ?? []
  );
  useEffect(() => {
    setOfficerBroadcasts(initialOfficerBroadcasts ?? []);
  }, [initialOfficerBroadcasts]);
  const unreadAnnouncementCount = countUnreadAnnouncements(officerBroadcasts);
  const [sessionFilter, setSessionFilter] = useState<"all" | "completed" | "scheduled">("all");
  const [viewingNote, setViewingNote] = useState<MentorshipSharedNoteItem | null>(null);
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);
  const [isTerminateModalOpen, setIsTerminateModalOpen] = useState(false);
  const [isGrievanceModalOpen, setIsGrievanceModalOpen] = useState(false);
  const [isMentorMenuOpen, setIsMentorMenuOpen] = useState(false);
  const mentorMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMentorMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (mentorMenuRef.current && !mentorMenuRef.current.contains(e.target as Node)) {
        setIsMentorMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMentorMenuOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMentorMenuOpen]);

  // Post-Session 24h Rating Modal State
  const [ratingTargetSession, setRatingTargetSession] = useState<MentorshipSessionItem | null>(null);
  const [selectedStars, setSelectedStars] = useState<number>(5);
  const [hoveredStar, setHoveredStar] = useState<number>(0);
  const [ratingComments, setRatingComments] = useState("");
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
  const [taskFeedback, setTaskFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    setMentorshipList(initialMentorships);
  }, [initialMentorships]);

  const current = mentorshipList[selectedIdx] || mentorshipList[0];

  const handleOpenRatingModal = (sess: MentorshipSessionItem) => {
    setRatingTargetSession(sess);
    setSelectedStars(5);
    setHoveredStar(0);
    setRatingComments("");
    setRatingError(null);
  };

  const handleSubmitSessionRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || !ratingTargetSession || isSubmittingRating) return;

    setIsSubmittingRating(true);
    setRatingError(null);

    try {
      const res = await submitSessionRatingAction({
        mentorshipId: current.mentorshipId,
        sessionId: ratingTargetSession.id,
        rating: selectedStars,
        comments: ratingComments.trim() || undefined,
      });

      if (!res.success) {
        setRatingError(res.error || "Unable to submit rating.");
        setIsSubmittingRating(false);
        return;
      }

      // Optimistically update session rating state in list
      setMentorshipList((prev) =>
        prev.map((m) =>
          m.mentorshipId === current.mentorshipId
            ? {
                ...m,
                sessions: m.sessions.map((s) =>
                  s.id === ratingTargetSession.id
                    ? {
                        ...s,
                        ratingStatus: "rated",
                        userRating: res.rating,
                      }
                    : s
                ),
              }
            : m
        )
      );

      setRatingTargetSession(null);
      router.refresh();
    } catch {
      setRatingError("Network error submitting rating. Please try again.");
    } finally {
      setIsSubmittingRating(false);
    }
  };

  const handleCompleteOverviewTask = async (task: {
    id: string;
    title: string;
    dueDate?: string;
    addedBy: string;
  }) => {
    if (!current || togglingTaskId) return;
    setTogglingTaskId(task.id);
    setTaskFeedback(null);

    try {
      const res = await toggleActionCompletion(task.id, true);
      if (!res.success) {
        setTaskFeedback({
          type: "error",
          message: res.error || "Unable to update milestone status.",
        });
        return;
      }

      const completedDate = new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });

      setMentorshipList((prev) =>
        prev.map((m) =>
          m.mentorshipId === current.mentorshipId
            ? {
                ...m,
                activeTasks: (m.activeTasks || []).filter((t) => t.id !== task.id),
                completedTasks: [
                  {
                    id: task.id,
                    title: task.title,
                    completedAt: completedDate,
                    addedBy: task.addedBy,
                  },
                  ...m.completedTasks,
                ],
              }
            : m
        )
      );

      setTaskFeedback({
        type: "success",
        message:
          res.pointsAwardedThisToggle && res.pointsAwardedThisToggle > 0
            ? `Completed "${task.title}" (+${res.pointsAwardedThisToggle} pts).`
            : `Marked "${task.title}" complete.`,
      });
      router.refresh();
    } catch {
      setTaskFeedback({
        type: "error",
        message: "Network error saving milestone completion.",
      });
    } finally {
      setTogglingTaskId(null);
    }
  };

  const handleTerminationSuccess = () => {
    if (!current) return;
    const remaining = mentorshipList.filter((m) => m.mentorshipId !== current.mentorshipId);
    setMentorshipList(remaining);
    setSelectedIdx(0);
    router.refresh();
  };

  const handleDownloadTextNote = (note: MentorshipSharedNoteItem) => {
    const textContent = `${note.title}\nAuthored by: ${current?.mentorName || "Mentor"}\nDate: ${new Date(note.createdAt).toLocaleDateString()}\n\n${note.content || ""}`;
    const blob = new Blob([textContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(note.title || "note").replace(/[^a-zA-Z0-9_-]/g, "_")}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopyNoteContent = async (note: MentorshipSharedNoteItem) => {
    try {
      await navigator.clipboard.writeText(note.content || note.title);
      setCopiedNoteId(note.id);
      setTimeout(() => setCopiedNoteId(null), 2500);
    } catch {
      // Fallback
    }
  };

  if (!current) {
    return (
      <div className="alma-enter max-w-4xl mx-auto px-4 py-16 text-center space-y-5">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FAF4EC] text-primary-600 flex items-center justify-center border border-[#E6DDD0]">
          <Compass className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h2 className="text-2xl sm:text-3xl font-semibold font-serif text-deep">
            No Active Mentorship Pairing
          </h2>
          <p className="text-sm text-body max-w-md mx-auto leading-relaxed">
            You do not currently have an active alumni mentorship workspace. Explore our verified alumni directory to discover a mentor aligned with your career goals.
          </p>
        </div>
        <div className="pt-2 flex items-center justify-center gap-3 flex-wrap">
          <Link
            href="/student/mentors"
            prefetch={true}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-sm font-semibold transition-colors"
          >
            <span>Discover Alumni Mentors</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
          <button
            type="button"
            onClick={() => setIsGrievanceModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-rose-50 text-rose-800 border border-rose-200 rounded-xl text-sm font-semibold transition-colors cursor-pointer"
          >
            <MessageSquareWarning className="w-4 h-4 text-rose-600" />
            <span>Formal Grievance / Support</span>
          </button>
        </div>
        <FormalGrievanceModal
          isOpen={isGrievanceModalOpen}
          onClose={() => setIsGrievanceModalOpen(false)}
        />
      </div>
    );
  }

  const initials = current.mentorName
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const allSessions = current.sessions || [];
  const scheduledSessions = allSessions
    .filter((s) => s.status === "scheduled")
    .sort((a, b) => new Date(a.rawDate).getTime() - new Date(b.rawDate).getTime());
  const completedSessions = allSessions.filter((s) => s.status === "completed");
  const nextScheduledSession = scheduledSessions[0] || null;
  const pendingRatingSession =
    completedSessions.find((s) => resolveSessionRatingEval(s).status === "open") || null;

  const activeTasks = current.activeTasks || [];
  const missedTasksCount = activeTasks.filter((t) =>
    Boolean(t.dueDate && isTaskExpired(t.dueDate))
  ).length;
  const ongoingTasksCount = activeTasks.length - missedTasksCount;
  const totalTasksCount = current.completedTasks.length + activeTasks.length;
  const taskCompletionPct =
    totalTasksCount > 0
      ? Math.round((current.completedTasks.length / totalTasksCount) * 100)
      : 0;

  return (
    <div
      className={
        embedded
          ? "space-y-6"
          : "max-w-[1440px] mx-auto space-y-6"
      }
    >
      {/* =====================================================================
          HEADER HERO WITH MENTOR SWITCHER & REAL-TIME CHAT CTA
      ====================================================================== */}
      <section className="alma-enter bg-white rounded-2xl border border-[#E6DDD0] p-6 sm:p-8 shadow-[0_1px_2px_rgba(34,20,43,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-6 border-b border-[#EFE7DA]">
          <div className="flex items-center gap-4">
            {current.mentorAvatarUrl ? (
              <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-[#E6DDD0]">
                <Image
                  src={current.mentorAvatarUrl}
                  alt={current.mentorName}
                  fill
                  className="object-cover"
                  sizes="56px"
                />
              </div>
            ) : (
              <div className="w-14 h-14 rounded-xl bg-[#EFE7DA] border border-[#E6DDD0] text-deep font-serif font-semibold text-lg flex items-center justify-center">
                {initials}
              </div>
            )}

            <div>
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className="inline-flex items-center gap-1 text-[11px] text-deep bg-[#FAF4EC] border border-[#E6DDD0] px-2 py-0.5 rounded-md font-medium">
                  <ShieldCheck className="w-3 h-3 text-primary-600" />
                  Verified Alumnus
                </span>
              </div>

              {/* Custom Context Switcher Dropdown (if multiple mentors) */}
              {mentorshipList.length > 1 ? (
                <div ref={mentorMenuRef} className="relative inline-block mt-1">
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={isMentorMenuOpen}
                    onClick={() => setIsMentorMenuOpen((prev) => !prev)}
                    className={`group inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-1.5 text-base font-semibold font-serif text-deep transition-all cursor-pointer focus:outline-none ${
                      isMentorMenuOpen
                        ? "border-primary-500 bg-white ring-2 ring-primary-500/20 shadow-2xs"
                        : "border-[#E6DDD0] bg-[#FAF6F0] hover:border-[#D4C7B8] hover:bg-white shadow-2xs"
                    }`}
                  >
                    <span>{current.mentorName}</span>
                    <span className="px-1.5 py-0.5 rounded-md bg-stone-200/70 text-[10px] font-mono font-semibold text-stone-600">
                      {selectedIdx + 1}/{mentorshipList.length}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-stone-400 transition-transform duration-200 ${
                        isMentorMenuOpen ? "rotate-180 text-primary-600" : "group-hover:text-stone-600"
                      }`}
                    />
                  </button>

                  {isMentorMenuOpen && (
                    <div
                      role="listbox"
                      aria-label="Switch active mentor"
                      className="absolute left-0 z-50 mt-2 w-72 sm:w-80 rounded-2xl border border-stone-200/90 bg-white p-1.5 shadow-xl shadow-stone-900/10 backdrop-blur-md animate-in fade-in zoom-in-95 duration-100"
                    >
                      <div className="px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wider text-stone-400">
                        Active Mentorships ({mentorshipList.length})
                      </div>
                      <div className="space-y-0.5 max-h-64 overflow-y-auto scrollbar-none">
                        {mentorshipList.map((m, idx) => {
                          const isSelected = idx === selectedIdx;
                          const itemInitials = m.mentorName
                            .split(" ")
                            .map((n) => n[0])
                            .join("")
                            .slice(0, 2)
                            .toUpperCase();

                          return (
                            <button
                              key={m.mentorshipId}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                setSelectedIdx(idx);
                                setIsMentorMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                                isSelected
                                  ? "bg-primary-50/90 text-primary-700 border border-primary-200/70"
                                  : "text-stone-700 hover:bg-stone-50 border border-transparent"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {m.mentorAvatarUrl ? (
                                  <div className="relative w-8 h-8 rounded-lg overflow-hidden border border-stone-200 shrink-0">
                                    <Image
                                      src={m.mentorAvatarUrl}
                                      alt={m.mentorName}
                                      fill
                                      sizes="32px"
                                      className="object-cover"
                                    />
                                  </div>
                                ) : (
                                  <div
                                    className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                                      isSelected
                                        ? "bg-primary-100 text-primary-700 border border-primary-200"
                                        : "bg-stone-100 text-stone-600 border border-stone-200"
                                    }`}
                                  >
                                    {itemInitials}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-stone-900 truncate">
                                    {m.mentorName}
                                  </p>
                                </div>
                              </div>

                              {isSelected && (
                                <Check className="w-4 h-4 text-primary-600 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <h1 className="text-xl sm:text-2xl font-semibold font-serif text-deep mt-0.5">
                  {current.mentorName}
                </h1>
              )}

              <p className="text-xs sm:text-sm text-muted mt-0.5">
                {current.mentorRole} &bull; <strong className="text-deep font-semibold">{current.mentorCompany}</strong>
              </p>
            </div>
          </div>

          {/* Primary CTA: Launch Full-Screen Chat Room, Office Announcements, Formal Grievance & Leave Mentorship */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {unreadAnnouncementCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab("office_announcements")}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#E6DDD0] bg-[#FAF4EC] hover:bg-[#F3E9DA] text-deep text-xs sm:text-sm font-medium transition-all cursor-pointer"
                title="View official Alumni Office announcements"
              >
                <Megaphone className="w-4 h-4 text-primary-700" />
                <span>
                  {unreadAnnouncementCount} official announcement
                  {unreadAnnouncementCount === 1 ? "" : "s"}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsGrievanceModalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100/80 text-rose-800 text-xs sm:text-sm font-semibold shadow-2xs transition-all cursor-pointer"
              title="Open formal officer grievance channel"
            >
              <MessageSquareWarning className="w-4 h-4 text-rose-600" />
              <span>Formal Grievance</span>
            </button>

            <button
              type="button"
              onClick={() => setIsTerminateModalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-stone-200 hover:border-rose-300 hover:bg-rose-50/60 text-stone-600 hover:text-rose-700 text-xs sm:text-sm font-semibold shadow-2xs transition-all cursor-pointer group"
              title={`Leave mentorship with ${current.mentorName}`}
            >
              <LogOut className="w-4 h-4 text-stone-400 group-hover:text-rose-600 transition-colors" />
              <span>Leave Mentorship</span>
            </button>

            <Link
              href={`/student/mentorship/${current.mentorId}/chat`}
              onClick={(e) => {
                if (
                  chatDrawer &&
                  !e.metaKey &&
                  !e.ctrlKey &&
                  !e.shiftKey &&
                  !e.altKey
                ) {
                  e.preventDefault();
                  chatDrawer.openChat({
                    mentorId: current.mentorId,
                    mentorshipId: current.mentorshipId,
                  });
                }
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs sm:text-sm font-medium transition-colors"
            >
              <span>Open messages</span>
            </Link>
          </div>
        </div>

        {/* Quick Relationship Highlights */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6">
          <div className="p-4 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
            <p className="text-xs text-muted">Paired Date</p>
            <p className="text-sm font-semibold text-deep mt-1 tabular-nums">{current.startDate}</p>
          </div>
          <div className="p-4 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
            <p className="text-xs text-muted">Sessions Held</p>
            <p className="text-sm font-semibold text-deep mt-1 tabular-nums">
              {completedSessions.length} completed
              {scheduledSessions.length > 0 && (
                <span className="text-xs font-normal text-muted">
                  {" "}&bull; {scheduledSessions.length} upcoming
                </span>
              )}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
            <p className="text-xs text-muted">Shared Notes</p>
            <p className="text-sm font-semibold text-deep mt-1 tabular-nums">
              {current.sharedNotes.length} {current.sharedNotes.length === 1 ? "note" : "notes"}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#FAF4EC] border border-[#E6DDD0]">
            <p className="text-xs text-muted">Milestones</p>
            <p className="text-sm font-semibold text-primary-700 mt-1 tabular-nums">
              {current.completedTasks.length} of {totalTasksCount} done
            </p>
          </div>
        </div>
      </section>

      {/* =====================================================================
          NAVIGATION TABS (OVERVIEW / SHARED NOTES / TASK TIMELINE / PREVIOUS SESSIONS)
      ====================================================================== */}
      <div className="flex items-center gap-2 border-b border-[#E6DDD0] pb-px overflow-x-auto scrollbar-none">
        <button
          type="button"
          onClick={() => setActiveTab("overview")}
          className={`px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-semibold transition-colors border-b-2 flex items-center gap-2 shrink-0 cursor-pointer ${
            activeTab === "overview"
              ? "border-primary-600 text-deep bg-white"
              : "border-transparent text-muted hover:text-deep"
          }`}
        >
          <Compass className="w-4 h-4 text-primary-600" />
          <span>Workspace Overview</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("broadcasts")}
          className={`px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-semibold transition-colors border-b-2 flex items-center gap-2 shrink-0 cursor-pointer ${
            activeTab === "broadcasts"
              ? "border-primary-600 text-deep bg-white"
              : "border-transparent text-muted hover:text-deep"
          }`}
        >
          <Volume2 className="w-4 h-4 text-primary-600" />
          <span>Announcements &amp; Polls</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("office_announcements")}
          className={`px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-semibold transition-colors border-b-2 flex items-center gap-2 shrink-0 cursor-pointer ${
            activeTab === "office_announcements"
              ? "border-deep text-deep bg-white"
              : "border-transparent text-muted hover:text-deep"
          }`}
        >
          <Megaphone className="w-4 h-4 text-deep" />
          <span>Office Announcements</span>
          {unreadAnnouncementCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200/80">
              {unreadAnnouncementCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("sessions")}
          className={`px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-semibold transition-all border-b-2 flex items-center gap-2 shrink-0 ${
            activeTab === "sessions"
              ? "border-primary-600 text-primary-600 bg-white shadow-2xs"
              : "border-transparent text-stone-500 hover:text-stone-900"
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>Sessions ({(current.sessions || []).length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("notes")}
          className={`px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-semibold transition-all border-b-2 flex items-center gap-2 shrink-0 ${
            activeTab === "notes"
              ? "border-primary-600 text-primary-600 bg-white shadow-2xs"
              : "border-transparent text-stone-500 hover:text-stone-900"
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Shared Notes ({current.sharedNotes.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("timeline")}
          className={`px-4 py-2.5 rounded-t-xl text-xs sm:text-sm font-semibold transition-all border-b-2 flex items-center gap-2 shrink-0 ${
            activeTab === "timeline"
              ? "border-primary-600 text-primary-600 bg-white shadow-2xs"
              : "border-transparent text-stone-500 hover:text-stone-900"
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Task Timeline ({totalTasksCount})</span>
        </button>
      </div>

      {/* =====================================================================
          TAB CONTENT PANELS
      ====================================================================== */}
      {/* 1. WORKSPACE OVERVIEW */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column (7 cols): Next Session Spotlight, Recent Shared Notes, Channels */}
          <div className="lg:col-span-7 space-y-5">
            {/* Next Session & Feedback Card */}
            <div className="bg-white rounded-3xl border border-stone-200/90 p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-primary-600" />
                  <span>Next Session</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab("sessions")}
                  className="text-xs font-semibold text-primary-600 hover:underline cursor-pointer"
                >
                  All sessions ({allSessions.length})
                </button>
              </div>

              {nextScheduledSession ? (
                <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                    <div className="space-y-1 min-w-0">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                          nextScheduledSession.isCohort
                            ? "bg-purple-50 text-purple-700 border-purple-200"
                            : "bg-blue-50 text-blue-700 border-blue-200"
                        }`}
                      >
                        {nextScheduledSession.isCohort ? "Cohort Session" : "1-on-1 Session"}
                      </span>
                      <h4 className="text-sm font-bold text-stone-900 leading-snug">
                        {nextScheduledSession.title}
                      </h4>
                    </div>
                    <div className="text-xs text-stone-600 bg-white px-3 py-1.5 rounded-xl border border-stone-200/90 shrink-0 tabular-nums self-start">
                      <span className="font-semibold text-stone-900">
                        {nextScheduledSession.date}
                      </span>{" "}
                      &bull; {nextScheduledSession.time} &bull;{" "}
                      {nextScheduledSession.durationMinutes}m
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-stone-200/70 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 text-xs text-stone-600">
                      <Video className="w-4 h-4 text-primary-600 shrink-0" />
                      {nextScheduledSession.location ? (
                        <span className="font-medium text-emerald-700">
                          Video room open now
                        </span>
                      ) : (
                        <span className="text-stone-500">
                          Room link unlocks 15 min before start
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {nextScheduledSession.attachedNote && (
                        <button
                          type="button"
                          onClick={() => {
                            const match = current.sharedNotes.find(
                              (n) =>
                                n.sessionId === nextScheduledSession.id ||
                                n.id === nextScheduledSession.attachedNote?.id
                            );
                            if (match) {
                              setViewingNote(match);
                            } else {
                              setViewingNote({
                                id: nextScheduledSession.attachedNote!.id,
                                title: nextScheduledSession.attachedNote!.title,
                                content: `Preparation materials for ${nextScheduledSession.title}.`,
                                createdAt: nextScheduledSession.rawDate,
                                fileUrl: nextScheduledSession.attachedNote!.fileUrl,
                                fileName: nextScheduledSession.attachedNote!.fileName,
                                fileType: nextScheduledSession.attachedNote!.fileType,
                                fileSize: nextScheduledSession.attachedNote!.fileSize,
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 cursor-pointer transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5 text-stone-500" />
                          <span>Prep Note</span>
                        </button>
                      )}
                      {nextScheduledSession.location && (
                        <a
                          href={nextScheduledSession.location}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition-colors"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>Join Video Room</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-stone-500">
                    No upcoming sessions scheduled with {current.mentorName} yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("sessions")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 shrink-0 self-start sm:self-auto cursor-pointer"
                  >
                    <span>View Session Log</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {pendingRatingSession && (
                <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Star className="w-4 h-4 text-amber-500 fill-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-stone-900 truncate">
                        Feedback requested: {pendingRatingSession.title}
                      </p>
                      <p className="text-[11px] text-amber-800">
                        24-hour post-session rating window is open
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenRatingModal(pendingRatingSession)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold shadow-2xs shrink-0 self-start sm:self-auto cursor-pointer transition-colors"
                  >
                    <Star className="w-3.5 h-3.5 fill-white" />
                    <span>Rate Session</span>
                  </button>
                </div>
              )}
            </div>

            {/* Recent Shared Notes Preview */}
            <div className="bg-white rounded-3xl border border-stone-200/90 p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <span>Recent Shared Notes</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab("notes")}
                  className="text-xs font-semibold text-primary-600 hover:underline cursor-pointer"
                >
                  View all ({current.sharedNotes.length})
                </button>
              </div>

              {current.sharedNotes.length > 0 ? (
                <div className="space-y-2.5">
                  {current.sharedNotes.slice(0, 2).map((note) => {
                    const fileInfo = note.fileUrl
                      ? getFileTypeInfo(note.fileName || undefined, note.fileType || undefined)
                      : null;
                    return (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => setViewingNote(note)}
                        className="w-full text-left p-4 rounded-2xl bg-stone-50 hover:bg-stone-100/80 border border-stone-200/70 transition-colors cursor-pointer group"
                      >
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <div className="flex items-center gap-2 min-w-0">
                            {fileInfo && (
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${fileInfo.badgeBg} ${fileInfo.badgeText}`}
                              >
                                {fileInfo.badge}
                              </span>
                            )}
                            <h4 className="text-xs sm:text-sm font-bold text-stone-900 truncate group-hover:text-primary-700">
                              {note.title}
                            </h4>
                          </div>
                          <span className="text-[11px] text-stone-400 shrink-0 tabular-nums">
                            {new Date(note.createdAt).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                            })}
                          </span>
                        </div>
                        <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">
                          {note.content || note.fileName || "Attached session resource"}
                        </p>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-stone-500 py-4 text-center bg-stone-50 rounded-2xl border border-stone-100">
                  No notes shared yet since your mentorship started on {current.startDate}.
                </p>
              )}
            </div>

            {/* Communication & Support Channels */}
            <div className="bg-white rounded-3xl border border-stone-200/90 p-5 sm:p-6 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-stone-900">
                Mentorship Channels &amp; Support
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Link
                  href={`/student/mentorship/${current.mentorId}/chat`}
                  className="p-3.5 rounded-2xl bg-stone-50 hover:bg-primary-50/60 border border-stone-200/80 hover:border-primary-300/70 flex items-center justify-between gap-3 transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-primary-600/10 border border-primary-600/20 text-primary-600 flex items-center justify-center shrink-0">
                      <MessageSquare className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-stone-900">1-on-1 Live Chat</p>
                      <p className="text-[11px] text-stone-500 truncate">
                        Message {current.mentorName}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-primary-600 shrink-0" />
                </Link>

                <button
                  type="button"
                  onClick={() => setActiveTab("broadcasts")}
                  className="p-3.5 rounded-2xl bg-stone-50 hover:bg-amber-50/70 border border-stone-200/80 hover:border-amber-200 flex items-center justify-between gap-3 transition-colors text-left cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                      <Volume2 className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-stone-900">Announcements &amp; Polls</p>
                      <p className="text-[11px] text-stone-500 truncate">
                        Mentor group updates
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-amber-700 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("office_announcements")}
                  className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 transition-colors text-left cursor-pointer group ${
                    unreadAnnouncementCount > 0
                      ? "bg-indigo-50/60 hover:bg-indigo-100/70 border-indigo-200"
                      : "bg-stone-50 hover:bg-indigo-50/40 border-stone-200/80 hover:border-indigo-200"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-indigo-100 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
                      <Megaphone className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-stone-900">Office Announcements</p>
                      <p className="text-[11px] text-stone-500 truncate">
                        {unreadAnnouncementCount > 0
                          ? `${unreadAnnouncementCount} unread institutional notice${unreadAnnouncementCount === 1 ? "" : "s"}`
                          : "Alumni Office updates"}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-indigo-700 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setIsGrievanceModalOpen(true)}
                  className="p-3.5 rounded-2xl bg-stone-50 hover:bg-rose-50/60 border border-stone-200/80 hover:border-rose-200 flex items-center justify-between gap-3 transition-colors text-left cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                      <MessageSquareWarning className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-stone-900">Formal Grievance</p>
                      <p className="text-[11px] text-stone-500 truncate">
                        Contact Alumni Office
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-rose-600 shrink-0" />
                </button>
              </div>
            </div>
          </div>

          {/* Right Column (5 cols): Mentorship Momentum & Action Checklist */}
          <div className="lg:col-span-5 bg-white rounded-3xl border border-stone-200/90 p-5 sm:p-6 shadow-xs flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Milestones &amp; Action Items</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab("timeline")}
                  className="text-xs font-semibold text-primary-600 hover:underline cursor-pointer"
                >
                  Full timeline
                </button>
              </div>

              {/* Momentum Progress Bar */}
              <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-stone-700">Milestone Progress</span>
                  <span className="font-bold text-stone-900 tabular-nums">
                    {taskCompletionPct}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-stone-200/80 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      taskCompletionPct >= 75
                        ? "bg-emerald-500"
                        : taskCompletionPct >= 40
                          ? "bg-amber-500"
                          : "bg-primary-600"
                    }`}
                    style={{ width: `${taskCompletionPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-stone-500 tabular-nums flex-wrap gap-1">
                  <span>
                    {current.completedTasks.length} of {totalTasksCount} completed
                  </span>
                  <span className="flex items-center gap-2">
                    {ongoingTasksCount > 0 && (
                      <span className="text-blue-700 font-medium">
                        {ongoingTasksCount} active
                      </span>
                    )}
                    {missedTasksCount > 0 && (
                      <span className="text-rose-700 font-semibold">
                        {missedTasksCount} overdue
                      </span>
                    )}
                  </span>
                </div>
              </div>

              {taskFeedback && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                    taskFeedback.type === "success"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-rose-50 border-rose-200 text-rose-800"
                  }`}
                >
                  <span>{taskFeedback.message}</span>
                  <button
                    type="button"
                    onClick={() => setTaskFeedback(null)}
                    className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
                    aria-label="Dismiss notification"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Pending Tasks Shown First */}
              {activeTasks.length > 0 || current.completedTasks.length > 0 ? (
                <div className="h-[288px] overflow-y-auto overflow-x-hidden overscroll-contain alma-thin-scroll pr-1 space-y-2.5">
                  {activeTasks.map((task) => {
                    const isMissed = task.dueDate ? isTaskExpired(task.dueDate) : false;
                    const isSaving = togglingTaskId === task.id;
                    return (
                      <div
                        key={task.id}
                        className={`p-3 rounded-2xl border flex items-start gap-2.5 ${
                          isMissed
                            ? "bg-rose-50/50 border-rose-200/80"
                            : "bg-blue-50/40 border-blue-200/70"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleCompleteOverviewTask(task)}
                          disabled={Boolean(togglingTaskId)}
                          className="mt-0.5 text-stone-400 hover:text-emerald-600 disabled:opacity-60 shrink-0 cursor-pointer"
                          aria-label={`Mark "${task.title}" complete`}
                          title="Mark complete"
                        >
                          {isSaving ? (
                            <Loader2 className="w-4 h-4 animate-spin text-primary-600" />
                          ) : (
                            <Circle
                              className={`w-4 h-4 ${
                                isMissed ? "text-rose-500" : "text-blue-600"
                              }`}
                            />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-stone-900 line-clamp-2">
                            {task.title}
                          </p>
                          <p
                            className={`text-[11px] mt-0.5 tabular-nums ${
                              isMissed ? "text-rose-700 font-semibold" : "text-blue-700"
                            }`}
                          >
                            {isMissed ? "Overdue" : "Due"} &bull; {task.dueDate || "Upcoming"}
                          </p>
                        </div>
                      </div>
                    );
                  })}

                  {current.completedTasks.map((task) => (
                    <div
                      key={task.id}
                      className="p-3 rounded-2xl bg-emerald-50/45 border border-emerald-200/60 flex items-start gap-2.5"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-stone-700 line-clamp-1">
                          {task.title}
                        </p>
                        <p className="text-[11px] text-emerald-700 mt-0.5 tabular-nums">
                          Completed &bull; {task.completedAt || "Finished"}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="h-[288px] flex items-center justify-center text-center bg-stone-50 rounded-2xl border border-stone-100 px-4">
                  <p className="text-xs text-stone-500">
                    No milestones assigned yet by {current.mentorName}.
                  </p>
                </div>
              )}
            </div>

            <Link
              href="/student/dashboard"
              className="w-full py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold text-center transition-colors inline-flex items-center justify-center gap-1.5"
            >
              <span>Manage on Action Checklist</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* 2. MENTOR ANNOUNCEMENTS & POLLS */}
      {activeTab === "broadcasts" && (
        <StudentBroadcastFeed
          mentorId={current.mentorId}
          mentorName={current.mentorName}
        />
      )}

      {/* 2B. SEPARATE OFFICER ANNOUNCEMENTS TAB */}
      {activeTab === "office_announcements" && (
        <div className="bg-white rounded-3xl border border-stone-200/90 p-5 sm:p-6 shadow-2xs">
          <OfficerAnnouncementsPanel
            compact
            initialBroadcasts={officerBroadcasts}
            onBroadcastsChange={setOfficerBroadcasts}
          />
        </div>
      )}

      {/* 3. SHARED NOTES FEED */}
      {activeTab === "notes" && (
        <div className="bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-stone-100">
            <div>
              <h3 className="text-base font-bold text-stone-900">
                Shared Guidance Notes from {current.mentorName}
              </h3>
              <p className="text-xs text-stone-500 mt-0.5">
                Filtered strictly to notes authored after your pairing date ({current.startDate}).
              </p>
            </div>
            <span className="text-xs font-mono text-stone-400">
              {current.sharedNotes.length} notes available
            </span>
          </div>

          {current.sharedNotes.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {current.sharedNotes.map((note) => {
                const hasFile = Boolean(note.fileUrl);
                const fileInfo = getFileTypeInfo(note.fileName || undefined, note.fileType || undefined);
                const downloadUrl = note.fileUrl
                  ? getAttachmentDownloadUrl(note.fileUrl, note.fileName || undefined)
                  : "";
                const viewUrl = note.fileUrl
                  ? getAttachmentViewUrl(note.fileUrl, note.fileName || undefined)
                  : "";

                return (
                  <div
                    key={note.id}
                    className="p-5 rounded-2xl bg-stone-50 border border-stone-200/80 flex flex-col justify-between hover:border-stone-300 transition-colors shadow-2xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <h4 className="text-sm font-bold text-stone-900">{note.title}</h4>
                        <span className="text-[10px] font-mono text-stone-400 shrink-0">
                          {new Date(note.createdAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </span>
                      </div>
                      {note.content && (
                        <p className="text-xs text-stone-700 whitespace-pre-wrap leading-relaxed line-clamp-4">
                          {note.content}
                        </p>
                      )}

                      {/* File Attachment Card if note has attached file */}
                      {hasFile && (
                        <div className="mt-3.5 p-3 rounded-xl bg-white border border-stone-200/90 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-3 overflow-hidden min-w-0">
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border text-[10px] font-black tracking-wider ${fileInfo.badgeBg} ${fileInfo.badgeText}`}
                            >
                              {fileInfo.badge}
                            </div>
                            <div className="overflow-hidden min-w-0">
                              <p
                                className="text-xs font-bold text-stone-900 truncate leading-tight"
                                title={note.fileName || "Attachment"}
                              >
                                {note.fileName || "Attached Document"}
                              </p>
                              <p className="text-[10px] font-mono text-stone-400 mt-0.5 truncate">
                                {fileInfo.label} &bull; {formatAttachmentBytes(note.fileSize || undefined) || "File Ready"}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                            <a
                              href={viewUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold transition-colors border border-stone-200/80 cursor-pointer"
                              title="See / View document in new tab"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>See</span>
                            </a>
                            <a
                              href={downloadUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              download={note.fileName || "document"}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold transition-colors shadow-2xs cursor-pointer"
                              title="Download to computer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </a>
                          </div>
                        </div>
                      )}

                      {/* Action Bar if note has NO binary file attachment (Text-only note) */}
                      {!hasFile && (
                        <div className="mt-3.5 pt-2.5 border-t border-stone-200/50 flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setViewingNote(note)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold transition-colors border border-stone-200/80 cursor-pointer"
                            title="See / Read note"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>See</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadTextNote(note)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold transition-colors shadow-2xs cursor-pointer"
                            title="Download note text"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 mt-4 border-t border-stone-200/60 flex items-center justify-between text-[11px] text-stone-500">
                      <span>Authored by {current.mentorName}</span>
                      <span className="font-mono text-emerald-600 font-medium">
                        {note.sessionId ? "Session Materials" : "Workspace Note"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-stone-400 space-y-2">
              <FileText className="w-10 h-10 mx-auto text-stone-300" />
              <p className="text-sm font-semibold text-stone-700">No shared notes recorded yet</p>
              <p className="text-xs text-stone-500 max-w-sm mx-auto">
                {current.mentorName} hasn&apos;t published shared workspace notes since your mentorship started on {current.startDate}.
              </p>
            </div>
          )}
        </div>
      )}

      {/* 4. PREVIOUS SESSIONS FEED */}
      {activeTab === "sessions" && (
        <div className="bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-stone-100">
            <div>
              <h3 className="text-base font-bold text-stone-900">
                Mentoring Sessions with {current.mentorName}
              </h3>
              <p className="text-xs text-stone-500 mt-0.5">
                Complete log of 1-on-1 consultations and group cohort workshops with this mentor.
              </p>
            </div>

            {/* Filter pills */}
            <div className="flex items-center gap-1.5 bg-stone-100/80 p-1 rounded-xl self-start sm:self-center">
              {(["all", "completed", "scheduled"] as const).map((filterKey) => {
                const count =
                  filterKey === "all"
                    ? (current.sessions || []).length
                    : (current.sessions || []).filter((s) => s.status === filterKey).length;

                return (
                  <button
                    key={filterKey}
                    type="button"
                    onClick={() => setSessionFilter(filterKey)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition-all cursor-pointer ${
                      sessionFilter === filterKey
                        ? "bg-white text-stone-900 shadow-2xs"
                        : "text-stone-500 hover:text-stone-900"
                    }`}
                  >
                    {filterKey} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {(() => {
            const allSessions = current.sessions || [];
            const filtered =
              sessionFilter === "all"
                ? allSessions
                : allSessions.filter((s) => s.status === sessionFilter);

            if (filtered.length === 0) {
              return (
                <div className="py-12 text-center text-stone-400 space-y-2">
                  <Calendar className="w-10 h-10 mx-auto text-stone-300" />
                  <p className="text-sm font-semibold text-stone-700">No sessions match this filter</p>
                  <p className="text-xs text-stone-500 max-w-sm mx-auto">
                    {sessionFilter === "completed"
                      ? "No completed sessions have been recorded yet with this mentor."
                      : sessionFilter === "scheduled"
                      ? "No upcoming sessions currently on your schedule with this mentor."
                      : `You don't have any sessions scheduled with ${current.mentorName} yet.`}
                  </p>
                </div>
              );
            }

            return (
              <div className="space-y-4">
                {filtered.map((sess) => {
                  const isCompleted = sess.status === "completed";
                  const isCancelled = sess.status === "cancelled";
                  const isScheduled = sess.status === "scheduled";

                  return (
                    <div
                      key={sess.id}
                      className="p-5 rounded-2xl bg-stone-50 border border-stone-200/80 hover:border-stone-300 transition-colors flex flex-col gap-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold uppercase tracking-wider ${
                                sess.isCohort
                                  ? "bg-purple-50 text-purple-700 border border-purple-200"
                                  : "bg-blue-50 text-blue-700 border border-blue-200"
                              }`}
                            >
                              {sess.isCohort ? "Cohort Session (All Mentees)" : "1-on-1 Consultation"}
                            </span>

                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold uppercase tracking-wider ${
                                isCompleted
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : isCancelled
                                  ? "bg-stone-200 text-stone-600 border border-stone-300"
                                  : "bg-amber-50 text-amber-700 border border-amber-200"
                              }`}
                            >
                              {isCompleted ? "Completed" : isCancelled ? "Cancelled" : "Scheduled"}
                            </span>
                          </div>

                          <h4 className="text-sm sm:text-base font-bold text-stone-900 pt-1">
                            {sess.title}
                          </h4>
                        </div>

                        {/* Date & Time pill */}
                        <div className="flex items-center gap-2.5 text-xs text-stone-600 font-mono bg-white px-3 py-1.5 rounded-xl border border-stone-200 self-start">
                          <div className="flex items-center gap-1.5 text-stone-800 font-semibold">
                            <Calendar className="w-3.5 h-3.5 text-primary-600" />
                            <span>{sess.date}</span>
                          </div>
                          <span className="text-stone-300">•</span>
                          <div className="flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-stone-400" />
                            <span>{sess.time}</span>
                          </div>
                          <span className="text-stone-300">•</span>
                          <span className="text-stone-500 font-sans font-medium">{sess.durationMinutes}m</span>
                        </div>
                      </div>

                      {/* Attached Note / PDF Pill if available */}
                      {sess.attachedNote && (() => {
                        const fileInfo = getFileTypeInfo(
                          sess.attachedNote.fileName,
                          sess.attachedNote.fileType
                        );
                        const hasFile = Boolean(sess.attachedNote.fileUrl);

                        return (
                          <div className="p-3.5 rounded-xl bg-white border border-stone-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                            <div className="flex items-center gap-3 overflow-hidden min-w-0">
                              <div
                                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border text-[10px] font-black tracking-wider ${
                                  hasFile
                                    ? `${fileInfo.badgeBg} ${fileInfo.badgeText}`
                                    : "bg-amber-50 text-amber-700 border-amber-200"
                                }`}
                              >
                                {hasFile ? fileInfo.badge : "NOTE"}
                              </div>
                              <div className="overflow-hidden min-w-0">
                                <p className="text-xs font-bold text-stone-900 truncate">
                                  {sess.attachedNote.title}
                                </p>
                                <p className="text-[10px] font-mono text-stone-400 mt-0.5 truncate">
                                  {hasFile
                                    ? `${sess.attachedNote.fileName || "Preparation File"} • ${
                                        formatAttachmentBytes(sess.attachedNote.fileSize) || fileInfo.label
                                      }`
                                    : "Session Preparation Notes"}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                              {hasFile ? (
                                <>
                                  <a
                                    href={getAttachmentViewUrl(
                                      sess.attachedNote.fileUrl!,
                                      sess.attachedNote.fileName
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer border border-stone-200/80"
                                    title="Open / View document in new tab"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    <span>See</span>
                                  </a>
                                  <a
                                    href={getAttachmentDownloadUrl(
                                      sess.attachedNote.fileUrl!,
                                      sess.attachedNote.fileName
                                    )}
                                    download={sess.attachedNote.fileName || "session_materials"}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-3 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-2xs cursor-pointer"
                                    title="Download file to computer"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Download</span>
                                  </a>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const matchingNote = current.sharedNotes.find(
                                      (n) => n.sessionId === sess.id || n.id === sess.attachedNote?.id
                                    );
                                    if (matchingNote) setViewingNote(matchingNote);
                                    else {
                                      setViewingNote({
                                        id: sess.attachedNote!.id,
                                        title: sess.attachedNote!.title,
                                        content: `Notes for session: ${sess.title}`,
                                        createdAt: sess.rawDate,
                                      });
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer border border-stone-200/80"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span>See</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Video Room link for scheduled session */}
                      {isScheduled && (
                        <div className="pt-2 border-t border-stone-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 text-stone-600">
                            <Video className="w-4 h-4 text-primary-600" />
                            {sess.location ? (
                              <span className="font-mono text-stone-700 truncate max-w-sm">
                                {sess.location}
                              </span>
                            ) : (
                              <span className="text-stone-400 italic">
                                Video room link unlocks 15 minutes before start
                              </span>
                            )}
                          </div>

                          {sess.location && (
                            <a
                              href={sess.location}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs self-start sm:self-center transition-colors"
                            >
                              <Video className="w-3.5 h-3.5" />
                              <span>Join Video Room</span>
                            </a>
                          )}
                        </div>
                      )}

                      {/* Post-Session 24-Hour Student Rating Footer */}
                      {!isCancelled && (() => {
                        const evalResult = resolveSessionRatingEval(sess);

                        if (evalResult.status === "rated" && sess.userRating) {
                          return (
                            <div className="pt-2.5 border-t border-stone-200/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                                <div className="flex items-center gap-0.5">
                                  {[1, 2, 3, 4, 5].map((star) => (
                                    <Star
                                      key={star}
                                      className={`w-3.5 h-3.5 ${
                                        star <= sess.userRating!.rating
                                          ? "fill-amber-400 text-amber-400"
                                          : "text-stone-300"
                                      }`}
                                    />
                                  ))}
                                </div>
                                <span>Rated {sess.userRating.rating}/5</span>
                              </div>
                              {sess.userRating.comments && (
                                <span className="text-[11px] text-stone-500 italic truncate max-w-md">
                                  &ldquo;{sess.userRating.comments}&rdquo;
                                </span>
                              )}
                            </div>
                          );
                        }

                        if (evalResult.status === "open") {
                          return (
                            <div className="pt-2.5 border-t border-stone-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 text-stone-600">
                                <Star className="w-4 h-4 text-amber-500" />
                                <span>
                                  How was this session? Rate within 24h{" "}
                                  {evalResult.remainingMs > 0 && (
                                    <span className="font-mono text-[11px] text-amber-700 font-semibold">
                                      ({formatRemainingRatingTime(evalResult.remainingMs)})
                                    </span>
                                  )}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleOpenRatingModal(sess)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold shadow-xs self-start sm:self-center transition-colors cursor-pointer"
                              >
                                <Star className="w-3.5 h-3.5 fill-white" />
                                <span>Rate Session</span>
                              </button>
                            </div>
                          );
                        }

                        if (evalResult.status === "expired") {
                          return (
                            <div className="pt-2.5 border-t border-stone-200/60 flex items-center justify-between gap-2 text-xs">
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-100 text-stone-500 border border-stone-200 text-[11px] font-medium">
                                <Clock className="w-3 h-3" />
                                <span>Rating window closed (24h limit passed)</span>
                              </span>
                            </div>
                          );
                        }

                        return null;
                      })()}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* 3. TASK TIMELINE */}
      {activeTab === "timeline" && (
        <div className="bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 shadow-xs space-y-6">
          <div className="pb-4 border-b border-stone-100">
            <h3 className="text-base font-bold text-stone-900">
              Milestones with {current.mentorName}
            </h3>
            <p className="text-xs text-stone-500 mt-0.5">
              Ledger of milestones and action items assigned by {current.mentorName} for your mentorship.
            </p>
          </div>

          {current.completedTasks.length > 0 || (current.activeTasks && current.activeTasks.length > 0) ? (
            <div className="relative pl-6 space-y-6 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-stone-200">
              {current.completedTasks.map((task) => (
                <div key={task.id} className="relative">
                  {/* Timeline dot */}
                  <div className="absolute -left-6 top-1 w-4 h-4 rounded-full bg-emerald-500 border-2 border-white shadow-xs flex items-center justify-center" />

                  <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-stone-900">
                          {task.title}
                        </h4>
                        <p className="text-[11px] text-stone-500 mt-0.5">
                          Assigned by: <strong className="capitalize">{current.mentorName}</strong>
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-mono font-semibold">
                        COMPLETED (+20 PTS)
                      </span>
                    </div>
                    {task.completedAt && (
                      <div className="mt-2 text-[10px] font-mono text-stone-400">
                        Finished on: {task.completedAt}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {current.activeTasks && current.activeTasks.map((task) => {
                const isMissed = task.dueDate ? isTaskExpired(task.dueDate) : false;
                return (
                  <div key={task.id} className="relative">
                    {/* Timeline dot */}
                    <div
                      className={`absolute -left-6 top-1 w-4 h-4 rounded-full border-2 border-white shadow-xs flex items-center justify-center ${
                        isMissed ? "bg-rose-500" : "bg-blue-500"
                      }`}
                    />

                    <div
                      className={`p-4 rounded-2xl border ${
                        isMissed
                          ? "bg-rose-50/40 border-rose-200/60"
                          : "bg-blue-50/40 border-blue-200/60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-xs sm:text-sm font-bold text-stone-900">
                            {task.title}
                          </h4>
                          <p className="text-[11px] text-stone-500 mt-0.5">
                            Assigned by: <strong className="capitalize">{current.mentorName}</strong>
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border ${
                            isMissed
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-blue-50 text-blue-700 border-blue-200"
                          }`}
                        >
                          {isMissed ? "MISSED" : "ONGOING"}
                        </span>
                      </div>
                      {task.dueDate && (
                        <div
                          className={`mt-2 text-[10px] font-mono ${
                            isMissed ? "text-rose-600 font-semibold" : "text-blue-600"
                          }`}
                        >
                          {isMissed ? "Missed Deadline" : "Target due"}: {task.dueDate}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-stone-400 space-y-2">
              <CheckCircle2 className="w-10 h-10 mx-auto text-stone-300" />
              <p className="text-sm font-semibold text-stone-700">No tasks assigned yet</p>
              <p className="text-xs text-stone-500 max-w-sm mx-auto">
                Tasks assigned to you by {current.mentorName} will appear here along with your completion history.
              </p>
              <Link
                href="/student/dashboard"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-medium transition-colors mt-2"
              >
                <span>View Dashboard Actions</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Note View / Reading Modal */}
      {viewingNote && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-deep/35 backdrop-blur-sm">
          <div className="alma-pop-in bg-white rounded-2xl border border-[#E6DDD0] max-w-xl w-full p-6 sm:p-7 shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] space-y-5">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EFE7DA]">
              <div className="space-y-1">
                <h3 className="text-xl font-semibold font-serif text-deep leading-tight">
                  {viewingNote.title}
                </h3>
                <p className="text-xs text-muted">
                  Authored by {current.mentorName} &middot;{" "}
                  {new Date(viewingNote.createdAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setViewingNote(null)}
                className="p-1.5 rounded-full text-muted hover:text-deep hover:bg-[#FAF4EC] transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Note text content */}
            <div className="max-h-80 overflow-y-auto pr-1 space-y-3">
              {viewingNote.content ? (
                <p className="text-sm text-body whitespace-pre-wrap leading-relaxed">
                  {viewingNote.content}
                </p>
              ) : (
                <p className="text-xs text-muted italic">
                  No additional text notes were attached.
                </p>
              )}
            </div>

            {/* Attached file if present in note */}
            {viewingNote.fileUrl && (() => {
              const fileInfo = getFileTypeInfo(viewingNote.fileName, viewingNote.fileType);
              const downloadUrl = getAttachmentDownloadUrl(viewingNote.fileUrl, viewingNote.fileName);
              const viewUrl = getAttachmentViewUrl(viewingNote.fileUrl, viewingNote.fileName);

              return (
                <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 overflow-hidden min-w-0">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border text-[10px] font-bold tracking-wider ${fileInfo.badgeBg} ${fileInfo.badgeText}`}
                    >
                      {fileInfo.badge}
                    </div>
                    <div className="overflow-hidden min-w-0">
                      <p className="text-xs font-semibold text-deep truncate">
                        {viewingNote.fileName || "Attached Document"}
                      </p>
                      <p className="text-[11px] font-mono text-muted mt-0.5">
                        {fileInfo.label} &middot; {formatAttachmentBytes(viewingNote.fileSize) || "Ready"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={viewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-full bg-white hover:bg-[#FAF4EC] text-deep text-xs font-medium transition-colors border border-[#E6DDD0] cursor-pointer flex items-center gap-1.5"
                      title="Open document in new tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open</span>
                    </a>
                    <a
                      href={downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={viewingNote.fileName || "document"}
                      className="px-3.5 py-1.5 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5"
                      title="Download to computer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </a>
                  </div>
                </div>
              );
            })()}

            {/* Modal actions */}
            <div className="pt-4 border-t border-[#EFE7DA] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyNoteContent(viewingNote)}
                  className="px-3 py-1.5 rounded-full border border-[#E6DDD0] text-xs font-medium text-body hover:bg-[#FAF4EC] hover:text-deep transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedNoteId === viewingNote.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700 font-semibold">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-muted" />
                      <span>Copy text</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTextNote(viewingNote)}
                  className="px-3 py-1.5 rounded-full border border-[#E6DDD0] text-xs font-medium text-body hover:bg-[#FAF4EC] hover:text-deep transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-muted" />
                  <span>Save .txt</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setViewingNote(null)}
                className="px-5 py-2 rounded-full bg-deep hover:bg-deep/90 text-white text-xs font-medium transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Post-Session Rating Modal (24-Hour Window) */}
      {ratingTargetSession && current && (
        <ModalPortal>
          <div
            role="dialog"
          aria-modal="true"
          aria-labelledby="rate-session-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-deep/35 backdrop-blur-sm"
        >
          <div className="alma-pop-in bg-white rounded-2xl border border-[#E6DDD0] max-w-md w-full p-6 sm:p-7 shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] space-y-5">
            <div className="flex items-start justify-between border-b border-[#EFE7DA] pb-4">
              <div>
                <h3
                  id="rate-session-modal-title"
                  className="text-xl font-semibold font-serif text-deep leading-tight"
                >
                  Rate your session
                </h3>
                <p className="text-xs text-muted mt-1 truncate max-w-xs">
                  {ratingTargetSession.title} &middot; {current.mentorName}
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmittingRating}
                onClick={() => setRatingTargetSession(null)}
                className="p-1.5 text-muted hover:text-deep rounded-full hover:bg-[#FAF4EC] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitSessionRating} className="space-y-5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-deep">
                    How valuable was this session?
                  </label>
                  <span className="text-xs font-medium text-primary-700">
                    {["Needs work", "Fair", "Helpful", "Great", "Exceptional"][
                      Math.max(0, Math.min(4, (hoveredStar || selectedStars) - 1))
                    ]}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = (hoveredStar || selectedStars) >= star;
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setSelectedStars(star)}
                          onMouseEnter={() => setHoveredStar(star)}
                          onMouseLeave={() => setHoveredStar(0)}
                          aria-label={`Rate ${star} star${star > 1 ? "s" : ""}`}
                          className="p-1.5 rounded-full hover:bg-white transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                        >
                          <Star
                            className={`w-6 h-6 transition-colors ${
                              active ? "fill-primary-600 text-primary-600" : "text-[#D8CEC0]"
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-xs font-mono font-semibold text-deep tabular-nums pr-1">
                    {hoveredStar || selectedStars} / 5
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="session-rating-comments"
                  className="block text-xs font-semibold text-deep"
                >
                  Feedback <span className="text-muted font-normal">(Optional)</span>
                </label>
                <textarea
                  id="session-rating-comments"
                  rows={3}
                  maxLength={1000}
                  value={ratingComments}
                  onChange={(e) => setRatingComments(e.target.value)}
                  placeholder="Share what helped or what you discussed..."
                  className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-deep placeholder:text-muted/70 focus:bg-white focus:outline-none focus:border-primary-600 resize-none"
                />
              </div>

              {ratingError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{ratingError}</span>
                </div>
              )}

              <div className="pt-3 border-t border-[#EFE7DA] flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={isSubmittingRating}
                  onClick={() => setRatingTargetSession(null)}
                  className="px-3 py-2 text-xs font-medium text-muted hover:text-deep cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingRating}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer transition-colors"
                >
                  {isSubmittingRating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <span>Submit rating</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Terminate Mentorship Confirmation Modal */}
      {current && (
        <TerminateMentorshipModal
          isOpen={isTerminateModalOpen}
          onClose={() => setIsTerminateModalOpen(false)}
          mentorshipId={current.mentorshipId}
          targetName={current.mentorName}
          role="student"
          onSuccess={handleTerminationSuccess}
        />
      )}

      <FormalGrievanceModal
        isOpen={isGrievanceModalOpen}
        onClose={() => setIsGrievanceModalOpen(false)}
      />
    </div>
  );
}
