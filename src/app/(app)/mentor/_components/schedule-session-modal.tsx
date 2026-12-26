"use client";

import React, { useState, useRef, useEffect } from "react";
import { Paperclip, Trash2, Upload } from "lucide-react";
import { scheduleMentorshipSession } from "@/actions/mentorship";
import { uploadSessionAttachmentAction } from "@/actions/chat";
import { formatAttachmentBytes } from "@/lib/chat-attachments";
import { MultiStepModal } from "@/components/shared/multi-step-modal";
import { CircularClockPicker } from "@/components/shared/circular-clock-picker";
import { localDateString } from "@/lib/utils/local-date";

export interface ActiveMenteeOption {
  id: string;
  name: string;
  major: string;
  avatarUrl?: string;
}

interface ScheduleSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  mentorId: string;
  activeMentees?: ActiveMenteeOption[];
  initialMenteeId?: string;
  onSuccess?: (session?: {
    id: string;
    title: string;
    date: string;
    time: string;
    durationMinutes: number;
    location: string;
    menteeId: string;
    isCohort: boolean;
  }) => void;
}

const SESSION_STEPS = [
  { id: "audience-topic", label: "Participant & Topic" },
  { id: "schedule-clock", label: "Date & Clock" },
  { id: "room-notes", label: "Room & Notes" },
];

function getRelativeDateIso(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return localDateString(d);
}

function isPastDateTime(date: string, time: string): boolean {
  const start = new Date(`${date}T${time || "00:00"}`);
  return Number.isNaN(start.getTime()) || start.getTime() <= Date.now();
}

function formatTime12Label(hhmm: string): string {
  const [hRaw, mRaw] = (hhmm || "15:00").split(":").map((v) => parseInt(v, 10));
  const h24 = Number.isFinite(hRaw) ? hRaw : 15;
  const mins = Number.isFinite(mRaw) ? mRaw : 0;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, "0")} ${period}`;
}

export function ScheduleSessionModal({
  isOpen,
  onClose,
  mentorId,
  activeMentees = [],
  initialMenteeId,
  onSuccess,
}: ScheduleSessionModalProps) {
  const datePresets = [
    { label: "Tomorrow", value: getRelativeDateIso(1) },
    { label: "In 3 days", value: getRelativeDateIso(3) },
    { label: "Next week", value: getRelativeDateIso(7) },
  ];

  const [step, setStep] = useState(0);
  const [selectedMenteeId, setSelectedMenteeId] = useState<string>(
    activeMentees[0]?.id || "all"
  );
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => getRelativeDateIso(1));
  const [time, setTime] = useState("15:00");
  const [durationMinutes, setDurationMinutes] = useState<number>(45);
  const [isDurationValid, setIsDurationValid] = useState(true);
  const [location, setLocation] = useState("");

  const [showNotesSection, setShowNotesSection] = useState(false);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [noteFile, setNoteFile] = useState<File | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (justOpened) {
      setStep(0);
      setTitle("");
      setDate(getRelativeDateIso(1));
      setTime("15:00");
      setDurationMinutes(45);
      setLocation("");
      setShowNotesSection(false);
      setNoteTitle("");
      setNoteContent("");
      setNoteFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setIsSubmitting(false);
      setFormError(null);
      setIsDurationValid(true);
      const matched =
        initialMenteeId === "all"
          ? "all"
          : initialMenteeId && activeMentees.some((m) => m.id === initialMenteeId)
          ? initialMenteeId
          : activeMentees.length > 1
          ? "all"
          : activeMentees[0]?.id || "all";
      setSelectedMenteeId(matched);
    }
  }, [isOpen, activeMentees, initialMenteeId]);

  const handleStepChange = (nextStep: number) => {
    setFormError(null);
    if (nextStep > step) {
      if (step === 0) {
        if (activeMentees.length === 0) {
          setFormError(
            "You currently have no active mentees to schedule a session with."
          );
          return;
        }
        if (!title.trim()) {
          setFormError("Enter a session topic to continue.");
          return;
        }
      }
      if (step === 1) {
        if (!date) {
          setFormError("Choose a session date to continue.");
          return;
        }
        if (isPastDateTime(date, time)) {
          setFormError("Choose a future date and time for the session.");
          return;
        }
        if (
          !isDurationValid ||
          !Number.isInteger(durationMinutes) ||
          durationMinutes < 15 ||
          durationMinutes > 240
        ) {
          setFormError("Enter a session duration between 15 and 240 minutes.");
          return;
        }
      }
    }
    setStep(nextStep);
  };

  const handleScheduleSubmit = async () => {
    if (isSubmitting) return;
    if (activeMentees.length === 0) {
      setFormError("You currently have no active mentees to schedule with.");
      return;
    }
    if (!title.trim() || !date || !time.trim() || !location.trim()) {
      setFormError("Please complete the topic, date, time, and room URL.");
      return;
    }
    if (isPastDateTime(date, time.trim())) {
      setFormError("Choose a future date and time for the session.");
      return;
    }
    if (
      !isDurationValid ||
      !Number.isInteger(durationMinutes) ||
      durationMinutes < 15 ||
      durationMinutes > 240
    ) {
      setFormError("Enter a session duration between 15 and 240 minutes.");
      return;
    }

    setFormError(null);
    setIsSubmitting(true);

    try {
      const isAll = selectedMenteeId === "all";

      let fileUploadData:
        | {
            fileUrl?: string;
            fileName?: string;
            fileType?: string;
            fileSize?: number;
          }
        | undefined = undefined;

      if (noteFile) {
        const formData = new FormData();
        formData.append("file", noteFile);
        const uploadRes = await uploadSessionAttachmentAction(formData);

        if (!uploadRes.success || !uploadRes.fileUrl) {
          setFormError(
            uploadRes.error ||
              "Failed to upload attached file. Please try again."
          );
          setIsSubmitting(false);
          return;
        }

        fileUploadData = {
          fileUrl: uploadRes.fileUrl,
          fileName: uploadRes.fileName,
          fileType: uploadRes.fileType,
          fileSize: uploadRes.fileSize,
        };
      }

      const hasSharedNote = Boolean(
        fileUploadData || noteTitle.trim() || noteContent.trim()
      );

      const res = await scheduleMentorshipSession({
        mentorId,
        menteeId: isAll ? "all" : selectedMenteeId || null,
        title: title.trim(),
        date,
        time: time.trim(),
        durationMinutes,
        location: location.trim(),
        sharedNote: hasSharedNote
          ? {
              title: noteTitle.trim() || `[Session Notes] ${title.trim()}`,
              content: noteContent.trim(),
              ...fileUploadData,
            }
          : undefined,
      });

      if (res.success) {
        onClose();
        if (onSuccess) {
          onSuccess(
            res.session
              ? {
                  id: res.session.id,
                  title: res.session.title,
                  date: res.session.date,
                  time: res.session.time,
                  durationMinutes: res.session.durationMinutes,
                  location: res.session.location,
                  menteeId: isAll ? "all" : selectedMenteeId,
                  isCohort: isAll,
                }
              : undefined
          );
        } else {
          window.location.reload();
        }
      } else {
        setFormError(
          res.error ||
            "Failed to schedule session. Check for schedule overlaps."
        );
      }
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error ? err.message : "Failed to schedule session.";
      setFormError(errMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedMenteeLabel =
    selectedMenteeId === "all"
      ? `All Active Mentees (${activeMentees.length})`
      : activeMentees.find((m) => m.id === selectedMenteeId)?.name || "Mentee";

  return (
    <MultiStepModal
      isOpen={isOpen}
      onClose={onClose}
      title="Schedule a session"
      subtitle={
        selectedMenteeId === "all"
          ? "Cohort call with all active mentees"
          : `1:1 consultation with ${selectedMenteeLabel}`
      }
      steps={SESSION_STEPS}
      currentStep={step}
      onStepChange={handleStepChange}
      canProceed={activeMentees.length > 0}
      isSubmitting={isSubmitting}
      submitLabel="Send invitation"
      onSubmit={handleScheduleSubmit}
      error={formError}
      maxWidthClass="max-w-xl"
    >
      {/* STEP 1: PARTICIPANT & TOPIC */}
      {step === 0 && (
        <div className="space-y-5">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-deep">
              Who is this session with?
            </label>
            {activeMentees.length > 0 ? (
              <div className="divide-y divide-[#EFE7DA] rounded-xl border border-[#E6DDD0] overflow-hidden max-h-56 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => setSelectedMenteeId("all")}
                  className={`w-full px-4 py-3 text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                    selectedMenteeId === "all"
                      ? "bg-[#FAF4EC]"
                      : "bg-white hover:bg-[#FAF6F0]/60"
                  }`}
                >
                  <div>
                    <p className="text-sm font-medium text-deep">
                      All mentees
                    </p>
                    <p className="text-xs text-muted">
                      Schedule one group session for all {activeMentees.length} active{" "}
                      {activeMentees.length === 1 ? "mentee" : "mentees"}
                    </p>
                  </div>
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      selectedMenteeId === "all"
                        ? "border-primary-600 bg-primary-600"
                        : "border-[#D8CEC0]"
                    }`}
                  >
                    {selectedMenteeId === "all" && (
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                    )}
                  </span>
                </button>

                {activeMentees.map((mentee) => {
                  const active = selectedMenteeId === mentee.id;
                  return (
                    <button
                      key={mentee.id}
                      type="button"
                      onClick={() => setSelectedMenteeId(mentee.id)}
                      className={`w-full px-4 py-3 text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                        active
                          ? "bg-[#FAF4EC]"
                          : "bg-white hover:bg-[#FAF6F0]/60"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-deep truncate">
                          {mentee.name}
                        </p>
                        <p className="text-xs text-muted truncate">
                          {mentee.major}
                        </p>
                      </div>
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          active
                            ? "border-primary-600 bg-primary-600"
                            : "border-[#D8CEC0]"
                        }`}
                      >
                        {active && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="p-3.5 rounded-xl bg-[#FAF4EC] border border-[#E6DDD0] text-xs text-body">
                No active mentees yet. Accept an introduction request to schedule a call.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-deep">
              Session topic *
            </label>
            <input
              type="text"
              placeholder="e.g., System Architecture Review & Portfolio Check-in"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] text-sm text-deep placeholder:text-muted focus:outline-none focus:bg-white focus:border-deep"
            />
          </div>
        </div>
      )}

      {/* STEP 2: DATE & INTERACTIVE CIRCULAR CLOCK */}
      {step === 1 && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#EFE7DA]">
            <div className="flex flex-wrap items-center gap-1.5">
              {datePresets.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setDate(preset.value)}
                  className={`px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer ${
                    date === preset.value
                      ? "bg-deep text-parchment border-deep font-medium"
                      : "bg-[#FAF6F0] border-[#E6DDD0] text-body hover:text-deep"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <input
              type="date"
              required
              min={localDateString()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] text-xs font-mono text-deep focus:outline-none focus:bg-white focus:border-deep"
            />
          </div>

          <CircularClockPicker
            value={time}
            onChange={setTime}
            durationMinutes={durationMinutes}
            onDurationChange={setDurationMinutes}
            onDurationValidityChange={setIsDurationValid}
          />
        </div>
      )}

      {/* STEP 3: VIDEO LINK & PREP NOTES */}
      {step === 2 && (
        <div className="space-y-5">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-deep">
              Video consultation room URL *
            </label>
            <input
              type="url"
              required
              placeholder="Paste your Google Meet or Zoom link"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] text-xs font-mono text-deep focus:outline-none focus:bg-white focus:border-deep"
            />
          </div>

          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-deep">
                Preparation notes or slides
              </span>
              <button
                type="button"
                onClick={() => setShowNotesSection((prev) => !prev)}
                className="text-xs font-medium text-primary-700 hover:text-deep cursor-pointer"
              >
                {showNotesSection ? "Remove notes" : "+ Add notes or file"}
              </button>
            </div>

            {showNotesSection && (
              <div className="space-y-3 p-4 rounded-xl bg-[#FAF6F0]/75 border border-[#E6DDD0]">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder={
                    title ? `[Session Notes] ${title}` : "Note title (optional)"
                  }
                  className="w-full bg-white border border-[#E6DDD0] rounded-xl px-3 py-2 text-xs text-deep focus:outline-none focus:border-deep"
                />
                <textarea
                  rows={2}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Talking points or questions to prepare..."
                  className="w-full bg-white border border-[#E6DDD0] rounded-xl px-3 py-2 text-xs text-deep focus:outline-none focus:border-deep resize-none"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      if (file.size > 10 * 1024 * 1024) {
                        setFormError("Attached file exceeds 10MB limit.");
                        return;
                      }
                      setNoteFile(file);
                      setFormError(null);
                    }
                  }}
                  className="hidden"
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.zip,.png,.jpg,.jpeg"
                />

                {noteFile ? (
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-[#E6DDD0]">
                    <div className="flex items-center gap-2 overflow-hidden">
                      <Paperclip className="w-3.5 h-3.5 text-primary-600 shrink-0" />
                      <div className="overflow-hidden">
                        <p className="text-xs font-medium text-deep truncate">
                          {noteFile.name}
                        </p>
                        <p className="text-[10px] text-muted font-mono">
                          {formatAttachmentBytes(noteFile.size)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNoteFile(null);
                        if (fileInputRef.current)
                          fileInputRef.current.value = "";
                      }}
                      className="p-1 text-muted hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2.5 px-4 border border-dashed border-[#D8CEC0] hover:border-deep bg-white rounded-xl text-center flex items-center justify-center gap-2 text-xs text-body hover:text-deep transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-primary-600" />
                    <span>Attach PDF or slides (max 10MB)</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <p className="text-xs text-body pt-3 border-t border-[#EFE7DA] tabular-nums">
            Sending invitation for{" "}
            <strong className="font-medium text-deep">{title}</strong> with{" "}
            <strong className="font-medium text-deep">
              {selectedMenteeLabel}
            </strong>{" "}
            on{" "}
            {date
              ? new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })
              : ""}{" "}
            at {formatTime12Label(time)} ({durationMinutes}m).
          </p>
        </div>
      )}
    </MultiStepModal>
  );
}

export default ScheduleSessionModal;
