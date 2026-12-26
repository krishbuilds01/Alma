"use client";

import React, { useState, useMemo, useRef } from "react";
import {
  X,
  Loader2,
  AlertCircle,
  Paperclip,
  Trash2,
  Upload,
} from "lucide-react";
import {
  updateSessionStatusAction,
  updateSessionMaterialsAction,
} from "@/actions/mentorship";
import { ScheduleSessionModal } from "../../_components/schedule-session-modal";
import { uploadSessionAttachmentAction } from "@/actions/chat";
import {
  formatAttachmentBytes,
  getFileTypeInfo,
  getAttachmentViewUrl,
  getAttachmentDownloadUrl,
} from "@/lib/chat-attachments";
import { isSessionUpcoming, parseSessionInterval } from "@/lib/utils/session-time";
import { ModalPortal } from "@/components/shared/modal-portal";

export interface MentorMenteeOption {
  id: string; // student user id
  name: string;
  major: string;
  avatarUrl?: string;
}

export interface MentorSessionItem {
  id: string;
  menteeId?: string | null;
  menteeName?: string;
  menteeMajor?: string;
  menteeAvatarUrl?: string;
  title: string;
  date: string; // ISO date string
  time: string;
  durationMinutes: number;
  location: string;
  status: "scheduled" | "completed" | "cancelled";
  isCohort?: boolean;
  attachedNote?: {
    id: string;
    title: string;
    content: string;
    fileUrl?: string;
    fileName?: string;
    fileType?: string;
    fileSize?: number;
  };
  editCutoffTime?: string;
  canEditMaterials?: boolean;
}

interface MentorSessionsViewProps {
  initialSessions: MentorSessionItem[];
  activeMentees: MentorMenteeOption[];
  mentorId: string;
  embedded?: boolean;
}

export function MentorSessionsView({
  initialSessions,
  activeMentees,
  mentorId,
  embedded = false,
}: MentorSessionsViewProps) {
  const [sessions, setSessions] = useState<MentorSessionItem[]>(initialSessions);
  const [activeTab, setActiveTab] = useState<"upcoming" | "past" | "all">("upcoming");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [updatingSessionId, setUpdatingSessionId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Edit Materials Modal State (Editable up to 1 hr post-session)
  const [editingSession, setEditingSession] = useState<MentorSessionItem | null>(null);
  const [editNoteTitle, setEditNoteTitle] = useState("");
  const [editNoteContent, setEditNoteContent] = useState("");
  const [editNoteFile, setEditNoteFile] = useState<File | null>(null);
  const [editRemoveCurrentFile, setEditRemoveCurrentFile] = useState(false);
  const [isSavingMaterials, setIsSavingMaterials] = useState(false);
  const [materialsModalError, setMaterialsModalError] = useState<string | null>(null);
  const editFileInputRef = useRef<HTMLInputElement>(null);

  const handleOpenEditMaterials = (session: MentorSessionItem) => {
    setEditingSession(session);
    setEditNoteTitle(session.attachedNote?.title || "");
    setEditNoteContent(session.attachedNote?.content || "");
    setEditNoteFile(null);
    setEditRemoveCurrentFile(false);
    setMaterialsModalError(null);
  };

  const handleSaveMaterials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSession) return;

    setIsSavingMaterials(true);
    setMaterialsModalError(null);

    try {
      let fileData: {
        fileUrl?: string;
        fileName?: string;
        fileType?: string;
        fileSize?: number;
      } | undefined = undefined;

      // 1. If mentor uploaded a new replacement file, upload to Cloudinary
      if (editNoteFile) {
        const formData = new FormData();
        formData.append("file", editNoteFile);
        const uploadRes = await uploadSessionAttachmentAction(formData);

        if (!uploadRes.success || !uploadRes.fileUrl) {
          setMaterialsModalError(uploadRes.error || "Failed to upload file. Please try again.");
          setIsSavingMaterials(false);
          return;
        }

        fileData = {
          fileUrl: uploadRes.fileUrl,
          fileName: uploadRes.fileName,
          fileType: uploadRes.fileType,
          fileSize: uploadRes.fileSize,
        };
      }

      // 2. Call updateSessionMaterialsAction
      const updateRes = await updateSessionMaterialsAction({
        sessionId: editingSession.id,
        title: editNoteTitle.trim(),
        content: editNoteContent.trim(),
        removeFile: editRemoveCurrentFile && !editNoteFile,
        fileUrl: fileData?.fileUrl,
        fileName: fileData?.fileName,
        fileType: fileData?.fileType,
        fileSize: fileData?.fileSize,
      });

      if (!updateRes.success || !updateRes.note) {
        setMaterialsModalError(updateRes.error || "Failed to update materials.");
        setIsSavingMaterials(false);
        return;
      }

      // 3. Update in-memory session item so UI updates instantly
      const updatedNoteData = {
        id: updateRes.note.id,
        title: updateRes.note.title,
        content: updateRes.note.content,
        fileUrl: updateRes.note.fileUrl || undefined,
        fileName: updateRes.note.fileName || undefined,
        fileType: updateRes.note.fileType || undefined,
        fileSize: updateRes.note.fileSize || undefined,
      };

      setSessions((prev) =>
        prev.map((s) =>
          s.id === editingSession.id
            ? { ...s, attachedNote: updatedNoteData }
            : s
        )
      );

      setSuccessBanner(
        `✓ Preparation materials updated successfully for "${editingSession.title}"!`
      );
      setTimeout(() => setSuccessBanner(null), 5000);
      setEditingSession(null);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "Failed to update materials.";
      setMaterialsModalError(errMsg);
    } finally {
      setIsSavingMaterials(false);
    }
  };

  // Copy meeting link helper
  const handleCopy = (sessionId: string, url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(sessionId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Open shared multi-step schedule modal
  const handleOpenModal = () => {
    setIsModalOpen(true);
  };

  // Mark Session Status (Supports both Session and MentorSession collections)
  const handleUpdateStatus = async (
    sessionId: string,
    newStatus: "completed" | "cancelled"
  ) => {
    if (updatingSessionId) return;
    setUpdatingSessionId(sessionId);
    setStatusError(null);
    try {
      if (newStatus === "cancelled") {
        const patchRes = await fetch(`/api/sessions/${sessionId}/cancel`, {
          method: "PATCH",
        });
        if (patchRes.ok) {
          setSessions((prev) =>
            prev.map((s) => (s.id === sessionId ? { ...s, status: newStatus } : s))
          );
          setSuccessBanner("Session cancelled.");
          setTimeout(() => setSuccessBanner(null), 4000);
          return;
        }
      }

      const res = await updateSessionStatusAction(sessionId, newStatus);
      if (res.success) {
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionId ? { ...s, status: newStatus } : s))
        );
        setSuccessBanner(
          newStatus === "completed" ? "Session marked as completed." : "Session updated."
        );
        setTimeout(() => setSuccessBanner(null), 4000);
      } else {
        setStatusError(res.error || "Failed to update session status. Please try again.");
      }
    } catch {
      setStatusError("Network error while updating session status. Please try again.");
    } finally {
      setUpdatingSessionId(null);
    }
  };

  // Filtered Sessions
  const sortedUpcoming = useMemo(() => {
    const nowMs = Date.now();
    return sessions
      .filter((s) => isSessionUpcoming(s, nowMs))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [sessions]);

  const sortedPast = useMemo(() => {
    const nowMs = Date.now();
    return sessions
      .filter((s) => !isSessionUpcoming(s, nowMs))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [sessions]);

  const displayedSessions =
    activeTab === "upcoming"
      ? sortedUpcoming
      : activeTab === "past"
      ? sortedPast
      : sessions;

  return (
    <div className={embedded ? "space-y-6" : "max-w-[1440px] mx-auto space-y-8"}>
      {/* HEADER BAR & ACTIONS */}
      {!embedded && (
        <div className="alma-enter flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E6DDD0]">
          <div>
            <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
              Mentoring Sessions
            </h1>
            <p className="text-sm text-body mt-1.5">
              Coordinate 1-on-1 check-ins, portfolio reviews, and mock interviews with your active mentees.
            </p>
          </div>

          {/* Schedule Session Button */}
          <button
            type="button"
            onClick={handleOpenModal}
            className="px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded-full transition-colors cursor-pointer self-start sm:self-auto"
          >
            Schedule session
          </button>
        </div>
      )}

      {/* Success Notification */}
      {successBanner && (
        <div className="alma-step-enter p-4 rounded-xl bg-[#FAF4EC] border border-[#E6DDD0] text-deep text-xs font-semibold flex items-center justify-between">
          <span>{successBanner}</span>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="text-muted hover:text-deep cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {statusError && (
        <div className="alma-step-enter p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{statusError}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusError(null)}
            className="text-rose-600 hover:text-rose-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter Underline Tabs */}
      <div className="flex items-center justify-between gap-4 border-b border-[#E6DDD0]">
        <div className="flex items-center gap-6 overflow-x-auto scrollbar-none">
          {(
            [
              { id: "upcoming", label: "Upcoming", count: sortedUpcoming.length },
              { id: "past", label: "Past", count: sortedPast.length },
              { id: "all", label: "All", count: sessions.length },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] py-2.5 text-sm whitespace-nowrap shrink-0 flex items-center gap-2 border-b-2 -mb-px transition-colors cursor-pointer ${
                  active
                    ? "border-primary-600 text-deep font-semibold"
                    : "border-transparent text-muted hover:text-deep font-medium"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-semibold leading-none tabular-nums ${
                      active
                        ? "bg-[#EFE7DA] text-deep"
                        : "bg-[#EFE7DA]/75 text-body"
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

      {/* SESSIONS LIST (Unified Editorial Surface) */}
      {displayedSessions.length > 0 ? (
        <div
          key={activeTab}
          className="alma-step-enter bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.03)] divide-y divide-[#EFE7DA] overflow-hidden"
        >
          {displayedSessions.map((session) => {
            const sessionDate = new Date(session.date);
            const isCompleted = session.status === "completed";
            const isCancelled = session.status === "cancelled";
            const sessionIsUpcoming = isSessionUpcoming(session);
            const needsWrapUp = !sessionIsUpcoming && session.status === "scheduled";
            const hasStarted =
              parseSessionInterval(session.date, session.time, session.durationMinutes)
                .start.getTime() <= Date.now();

            const dayName = sessionDate.toLocaleDateString("en-US", { weekday: "short" });
            const dayNumber = sessionDate.toLocaleDateString("en-US", { day: "numeric" });
            const monthName = sessionDate.toLocaleDateString("en-US", { month: "short" });

            return (
              <div
                key={session.id}
                className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5 hover:bg-[#FAF6F0]/35 transition-colors"
              >
                {/* Left: Date Slip + Typography Details */}
                <div className="flex items-start gap-4 sm:gap-5 min-w-0 flex-1">
                  {/* Editorial Date Slip */}
                  <div className="w-16 py-2.5 px-2 rounded-xl bg-[#FAF6F0] flex flex-col items-center justify-center shrink-0 text-center">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-primary-700 leading-tight">
                      {monthName}
                    </span>
                    <span className="text-2xl font-semibold font-serif text-deep leading-tight tabular-nums my-0.5">
                      {dayNumber}
                    </span>
                    <span className="text-[11px] text-muted leading-tight">
                      {dayName}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <h3 className="text-lg font-semibold font-serif text-deep leading-snug">
                        {session.title}
                      </h3>

                      {isCompleted && (
                        <span className="text-xs font-medium text-primary-700">
                          Completed
                        </span>
                      )}
                      {isCancelled && (
                        <span className="text-xs font-medium text-rose-700">
                          Cancelled
                        </span>
                      )}
                      {needsWrapUp && (
                        <span className="text-xs font-medium text-primary-700">
                          Needs wrap-up
                        </span>
                      )}
                      {session.isCohort && (
                        <span className="text-xs text-muted">
                          &middot; Cohort
                        </span>
                      )}
                    </div>

                    {/* Clean Single Metadata Row */}
                    <p className="text-xs text-body leading-relaxed">
                      <span className="font-medium text-deep tabular-nums">
                        {session.time}
                      </span>
                      <span className="text-muted"> &middot; {session.durationMinutes} min</span>
                      {session.isCohort ? (
                        <span className="text-muted"> &middot; All active mentees</span>
                      ) : session.menteeName ? (
                        <>
                          <span className="text-muted"> &middot; With </span>
                          <span className="font-medium text-deep">{session.menteeName}</span>
                          {session.menteeMajor && (
                            <span className="text-muted"> ({session.menteeMajor})</span>
                          )}
                        </>
                      ) : null}
                    </p>

                    {/* Concise Materials & Links Row */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs">
                      {session.location && sessionIsUpcoming && (
                        <button
                          type="button"
                          onClick={() => handleCopy(session.id, session.location)}
                          className="min-h-[36px] inline-flex items-center gap-1.5 text-primary-700 hover:text-deep font-medium transition-colors cursor-pointer"
                        >
                          {copiedId === session.id ? (
                            <span>Link copied</span>
                          ) : (
                            <span>Copy room link</span>
                          )}
                        </button>
                      )}

                      {session.attachedNote ? (
                        session.attachedNote.fileUrl ? (
                          <div className="inline-flex items-center gap-2 text-body">
                            <span className="text-muted">Notes:</span>
                            <a
                              href={getAttachmentViewUrl(
                                session.attachedNote.fileUrl,
                                session.attachedNote.fileName
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[36px] inline-flex items-center font-medium text-deep hover:text-primary-700 underline underline-offset-4 decoration-[#D8CEC0] truncate max-w-[220px]"
                            >
                              {session.attachedNote.fileName}
                            </a>
                            <a
                              href={getAttachmentDownloadUrl(
                                session.attachedNote.fileUrl,
                                session.attachedNote.fileName
                              )}
                              download={session.attachedNote.fileName || "document"}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[36px] inline-flex items-center text-muted hover:text-deep"
                            >
                              Download
                            </a>
                          </div>
                        ) : (
                          <span className="text-muted">
                            Note: <span className="text-deep">{session.attachedNote.title}</span>
                          </span>
                        )
                      ) : null}

                      {session.canEditMaterials ? (
                        <button
                          type="button"
                          onClick={() => handleOpenEditMaterials(session)}
                          className="min-h-[36px] inline-flex items-center font-medium text-primary-700 hover:text-deep transition-colors cursor-pointer"
                        >
                          {session.attachedNote ? "Edit notes" : "+ Add prep notes"}
                        </button>
                      ) : (
                        <span className="text-muted/80">Notes locked</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Clean Actions */}
                <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-center shrink-0">
                  {sessionIsUpcoming && (
                    <>
                      <a
                        href={session.location}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-4 py-2 rounded-full bg-deep hover:bg-plum text-white text-xs font-medium inline-flex items-center transition-colors"
                      >
                        Join video room
                      </a>

                      {hasStarted && (
                        <button
                          type="button"
                          disabled={updatingSessionId === session.id}
                          onClick={() => handleUpdateStatus(session.id, "completed")}
                          className="min-h-[44px] px-4 py-2 rounded-full border border-[#E6DDD0] bg-white hover:bg-[#FAF6F0] disabled:opacity-50 text-xs font-medium text-deep transition-colors cursor-pointer"
                        >
                          {updatingSessionId === session.id ? "Saving..." : "Mark completed"}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={updatingSessionId === session.id}
                        onClick={() => {
                          if (window.confirm(`Cancel "${session.title}"?`)) {
                            handleUpdateStatus(session.id, "cancelled");
                          }
                        }}
                        className="min-h-[44px] px-4 py-2 rounded-full border border-rose-200 bg-white hover:bg-rose-50 disabled:opacity-50 text-xs font-medium text-rose-700 transition-colors cursor-pointer"
                      >
                        {updatingSessionId === session.id ? "Saving..." : "Cancel session"}
                      </button>
                    </>
                  )}

                  {needsWrapUp && (
                    <button
                      type="button"
                      disabled={updatingSessionId === session.id}
                      onClick={() => handleUpdateStatus(session.id, "completed")}
                      className="min-h-[44px] px-4 py-2 rounded-full border border-[#E6DDD0] bg-white hover:bg-[#FAF6F0] disabled:opacity-50 text-xs font-medium text-deep transition-colors cursor-pointer"
                    >
                      {updatingSessionId === session.id ? "Saving..." : "Mark completed"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Quiet Empty State */
        <div className="bg-white rounded-2xl border border-[#E6DDD0] p-8 sm:p-10 text-center space-y-2.5 shadow-[0_1px_2px_rgba(34,20,43,0.03)]">
          <h3 className="text-lg font-semibold font-serif text-deep">
            {activeTab === "upcoming"
              ? "No upcoming sessions scheduled"
              : "No sessions in this view"}
          </h3>
          <p className="text-xs text-body max-w-md mx-auto leading-relaxed">
            {activeTab === "upcoming"
              ? "Coordinate 1-on-1 check-ins or cohort reviews when you and a mentee are ready."
              : "Sessions you schedule or finish appear here automatically."}
          </p>
          <div className="pt-2 flex items-center justify-center gap-4">
            {activeTab === "upcoming" && sortedPast.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab("past")}
                className="min-h-[44px] px-3 text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 decoration-primary-700/40 cursor-pointer"
              >
                View past sessions ({sortedPast.length}) &rarr;
              </button>
            )}
            {!embedded && (
              <button
                type="button"
                onClick={handleOpenModal}
                className="min-h-[44px] px-5 py-2.5 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors cursor-pointer"
              >
                Schedule session
              </button>
            )}
          </div>
        </div>
      )}

      {/* Shared Multi-Step Schedule Session Modal */}
      <ScheduleSessionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        mentorId={mentorId}
        activeMentees={activeMentees}
        onSuccess={(created) => {
          if (created) {
            const mentee = activeMentees.find((m) => m.id === created.menteeId);
            const startMs = new Date(created.date).getTime();
            const safeStartMs = Number.isNaN(startMs) ? Date.now() : startMs;
            const editCutoffIso = new Date(
              safeStartMs + (created.durationMinutes + 60) * 60 * 1000
            ).toISOString();
            const newSessionItem: MentorSessionItem = {
              id: created.id,
              menteeId: created.isCohort ? "all" : created.menteeId || null,
              menteeName: created.isCohort
                ? "All Active Mentees (Cohort)"
                : mentee?.name || "Mentee Check-In",
              menteeMajor: created.isCohort
                ? `All Active Cohort (${activeMentees.length} Mentees)`
                : mentee?.major || "Student",
              menteeAvatarUrl: created.isCohort ? undefined : mentee?.avatarUrl,
              title: created.title,
              date: created.date,
              time: created.time,
              durationMinutes: created.durationMinutes,
              location: created.location,
              status: "scheduled",
              isCohort: created.isCohort,
              editCutoffTime: editCutoffIso,
              canEditMaterials: true,
            };
            setSessions((prev) => [newSessionItem, ...prev]);
            setSuccessBanner(`Scheduled "${created.title}".`);
            setTimeout(() => setSuccessBanner(null), 5000);
          } else {
            window.location.reload();
          }
        }}
      />

      {/* MANAGE SESSION MATERIALS & PREPARATION NOTES MODAL */}
      {editingSession && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-deep/35 backdrop-blur-sm">
          <div className="alma-pop-in bg-white rounded-2xl border border-[#E6DDD0] max-w-lg w-full p-6 sm:p-7 shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EFE7DA]">
              <div className="space-y-1">
                <h3 className="text-xl font-semibold font-serif text-deep leading-tight">
                  {editingSession.title}
                </h3>
                <p className="text-xs text-muted">
                  {editingSession.isCohort
                    ? "Cohort Check-in (All Active Mentees)"
                    : `1-on-1 with ${editingSession.menteeName || "Mentee"}`}{" "}
                  &middot; {editingSession.time}
                </p>
                <p className="text-[11px] text-primary-700 pt-0.5">
                  Editable until{" "}
                  {editingSession.editCutoffTime
                    ? new Date(editingSession.editCutoffTime).toLocaleTimeString("en-US", {
                        hour: "numeric",
                        minute: "2-digit",
                        hour12: true,
                      })
                    : "1 hour after the session ends"}
                  .
                </p>
              </div>

              <button
                type="button"
                disabled={isSavingMaterials}
                onClick={() => setEditingSession(null)}
                className="p-1.5 rounded-full text-muted hover:text-deep hover:bg-[#FAF4EC] transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Error Message */}
            {materialsModalError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{materialsModalError}</span>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSaveMaterials} className="space-y-4">
              {/* Note Title */}
              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Materials title
                </label>
                <input
                  type="text"
                  value={editNoteTitle}
                  onChange={(e) => setEditNoteTitle(e.target.value)}
                  placeholder={`[Session Notes] ${editingSession.title}`}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600 transition-colors"
                />
              </div>

              {/* Note Content */}
              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Preparation guidance
                </label>
                <textarea
                  rows={3}
                  value={editNoteContent}
                  onChange={(e) => setEditNoteContent(e.target.value)}
                  placeholder="Provide preparation reading, agenda, or topics to review..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600 transition-colors resize-none"
                />
              </div>

              {/* File Attachment Section */}
              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Attachment
                </label>

                {/* Hidden File Input */}
                <input
                  ref={editFileInputRef}
                  type="file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      if (file.size > 10 * 1024 * 1024) {
                        setMaterialsModalError("Attached file exceeds 10MB limit.");
                        return;
                      }
                      setEditNoteFile(file);
                      setEditRemoveCurrentFile(false);
                      setMaterialsModalError(null);
                    }
                  }}
                  className="hidden"
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip,.png,.jpg,.jpeg"
                />

                {/* Case 1: New file selected */}
                {editNoteFile ? (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
                    <div className="flex items-center gap-2.5 overflow-hidden">
                      <Paperclip className="w-4 h-4 text-primary-700 shrink-0" />
                      <div className="overflow-hidden">
                        <p className="text-xs font-semibold text-deep truncate">
                          {editNoteFile.name} (New file)
                        </p>
                        <p className="text-[11px] text-muted font-mono">
                          {formatAttachmentBytes(editNoteFile.size)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditNoteFile(null);
                        if (editFileInputRef.current) editFileInputRef.current.value = "";
                      }}
                      className="p-1.5 text-muted hover:text-rose-600 rounded-full hover:bg-rose-50 transition-colors cursor-pointer"
                      aria-label="Cancel replacement file"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : editingSession.attachedNote?.fileUrl && !editRemoveCurrentFile ? (
                  /* Case 2: Existing file attached */
                  <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
                    <div className="flex items-center gap-2.5 overflow-hidden">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border text-[10px] font-bold tracking-wider ${
                          getFileTypeInfo(
                            editingSession.attachedNote.fileName,
                            editingSession.attachedNote.fileType
                          ).badgeBg
                        } ${
                          getFileTypeInfo(
                            editingSession.attachedNote.fileName,
                            editingSession.attachedNote.fileType
                          ).badgeText
                        }`}
                      >
                        {
                          getFileTypeInfo(
                            editingSession.attachedNote.fileName,
                            editingSession.attachedNote.fileType
                          ).badge
                        }
                      </div>
                      <div className="overflow-hidden">
                        <p className="text-xs font-semibold text-deep truncate">
                          {editingSession.attachedNote.fileName || "Attached Document"}
                        </p>
                        <p className="text-[11px] text-muted font-mono">
                          {formatAttachmentBytes(editingSession.attachedNote.fileSize) || "Active File"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => editFileInputRef.current?.click()}
                        className="px-3 py-1.5 text-xs font-medium text-deep bg-white hover:bg-[#FAF4EC] border border-[#E6DDD0] rounded-full transition-colors cursor-pointer"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditRemoveCurrentFile(true)}
                        className="p-1.5 text-muted hover:text-rose-600 rounded-full hover:bg-rose-50 transition-colors cursor-pointer"
                        aria-label="Remove attached file"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Case 3: No file attached or existing removed */
                  <button
                    type="button"
                    onClick={() => editFileInputRef.current?.click()}
                    className="w-full py-4 px-4 border border-dashed border-[#D8CEC0] hover:border-primary-600/70 bg-[#FAF6F0]/60 hover:bg-[#FAF6F0] rounded-xl text-center flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer group"
                  >
                    <Upload className="w-4 h-4 text-muted group-hover:text-primary-600 transition-colors" />
                    <span className="text-xs font-medium text-deep">
                      Attach PDF, slides, or document
                    </span>
                    <span className="text-[11px] text-muted">
                      Up to 10MB
                    </span>
                  </button>
                )}
              </div>

              {/* Modal Buttons */}
              <div className="pt-4 border-t border-[#EFE7DA] flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={isSavingMaterials}
                  onClick={() => setEditingSession(null)}
                  className="px-3 py-2 text-xs font-medium text-muted hover:text-deep transition-colors cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSavingMaterials}
                  className="px-5 py-2.5 rounded-full bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingMaterials ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save materials</span>
                  )}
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
