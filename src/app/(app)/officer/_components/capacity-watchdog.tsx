"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import {
  Users,
  AlertCircle,
  CheckCircle2,
  PauseCircle,
  PlayCircle,
  Loader2,
  Building2,
  Briefcase,
  Search,
  Lock,
  X,
  Mail,
} from "lucide-react";
import { toggleMentorAcceptance } from "@/actions/officer";

export interface MentorCapacityItem {
  id: string;
  mentorId: string;
  name: string;
  avatarUrl?: string;
  company: string;
  jobTitle: string;
  industry: string;
  maxMentees: number;
  activeMentees: number;
  saturationPercentage: number;
  isAtCapacity: boolean;
  acceptingRequests: boolean;
  status: string;
  pauseSource?: "officer" | "mentor" | null;
  pauseReason?: string;
  pausedAt?: string;
  pausedByName?: string;
}

interface CapacityWatchdogProps {
  initialMentors: MentorCapacityItem[];
}

export function CapacityWatchdog({ initialMentors }: CapacityWatchdogProps) {
  const [mentors, setMentors] = useState<MentorCapacityItem[]>(initialMentors);
  const [searchTerm, setSearchTerm] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Officer Pause Reason Modal state
  const [pauseModalMentor, setPauseModalMentor] = useState<MentorCapacityItem | null>(null);
  const [pauseReason, setPauseReason] = useState("");
  const [pauseModalError, setPauseModalError] = useState<string | null>(null);

  useEffect(() => {
    setMentors(initialMentors);
  }, [initialMentors]);

  useEffect(() => {
    if (!pauseModalMentor) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !togglingId) {
        setPauseModalMentor(null);
        setPauseReason("");
        setPauseModalError(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pauseModalMentor, togglingId]);

  const filteredMentors = mentors.filter((m) => {
    const q = searchTerm.toLowerCase();
    return (
      m.name.toLowerCase().includes(q) ||
      m.company.toLowerCase().includes(q) ||
      m.jobTitle.toLowerCase().includes(q) ||
      m.industry.toLowerCase().includes(q)
    );
  });

  const totalCapacity = mentors.reduce((acc, m) => acc + m.maxMentees, 0);
  const totalActive = mentors.reduce((acc, m) => acc + m.activeMentees, 0);
  const saturatedMentorsCount = mentors.filter((m) => m.isAtCapacity).length;
  const overallUtilization = totalCapacity > 0 ? Math.round((totalActive / totalCapacity) * 100) : 0;

  const openPauseModal = (mentor: MentorCapacityItem) => {
    setFeedback(null);
    setPauseModalError(null);
    setPauseReason("");
    setPauseModalMentor(mentor);
  };

  const closePauseModal = () => {
    if (togglingId) return;
    setPauseModalMentor(null);
    setPauseReason("");
    setPauseModalError(null);
  };

  const handleConfirmPause = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pauseModalMentor) return;

    const trimmed = pauseReason.trim();
    if (trimmed.length < 5) {
      setPauseModalError("Please provide a clear reason (at least 5 characters) for stopping intake.");
      return;
    }

    const mentor = pauseModalMentor;
    setTogglingId(mentor.mentorId);
    setPauseModalError(null);
    setFeedback(null);

    try {
      const res = await toggleMentorAcceptance(mentor.mentorId, false, trimmed);
      if (res.success) {
        setMentors((prev) =>
          prev.map((m) =>
            m.mentorId === mentor.mentorId
              ? {
                  ...m,
                  acceptingRequests: false,
                  status: "paused",
                  pauseSource: "officer",
                  pauseReason: res.pauseState?.pauseReason ?? trimmed,
                  pausedAt: res.pauseState?.pausedAt ?? new Date().toISOString(),
                  pausedByName: res.pauseState?.pausedByName,
                }
              : m
          )
        );
        setPauseModalMentor(null);
        setPauseReason("");
        setFeedback({
          type: "success",
          text:
            res.message ||
            `Mentor intake for ${mentor.name} has been stopped and the alumni has been notified.`,
        });
      } else {
        setPauseModalError(res.error || "Failed to stop mentor intake.");
      }
    } catch {
      setPauseModalError("Network error occurred while pausing intake.");
    } finally {
      setTogglingId(null);
    }
  };

  const handleResume = async (mentor: MentorCapacityItem) => {
    setTogglingId(mentor.mentorId);
    setFeedback(null);

    try {
      const res = await toggleMentorAcceptance(mentor.mentorId, true);
      if (res.success) {
        setMentors((prev) =>
          prev.map((m) =>
            m.mentorId === mentor.mentorId
              ? {
                  ...m,
                  acceptingRequests: true,
                  status: m.isAtCapacity ? "at_capacity" : "available",
                  pauseSource: null,
                  pauseReason: undefined,
                  pausedAt: undefined,
                  pausedByName: undefined,
                }
              : m
          )
        );
        setFeedback({
          type: "success",
          text: res.message || `Mentor intake for ${mentor.name} is now resumed.`,
        });
      } else {
        setFeedback({ type: "error", text: res.error || "Failed to resume intake." });
      }
    } catch {
      setFeedback({ type: "error", text: "Network error occurred." });
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-center justify-between transition-all ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="text-[11px] font-semibold underline hover:no-underline ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Aggregate Saturation Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white border border-stone-200/80 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-600">Total Program Slots</span>
            <Users className="w-4 h-4 text-stone-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-stone-900">{totalActive}</span>
            <span className="text-xs text-stone-400">/ {totalCapacity} slots filled</span>
          </div>
          {/* Global Progress Bar */}
          <div className="w-full bg-stone-100 rounded-full h-2 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                overallUtilization > 85 ? "bg-amber-500" : "bg-primary-600"
              }`}
              style={{ width: `${Math.min(100, overallUtilization)}%` }}
            />
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-stone-200/80 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-600">Overall Utilization</span>
            <span className="text-xs font-semibold text-primary-600">{overallUtilization}%</span>
          </div>
          <p className="text-2xl font-bold text-stone-900">{overallUtilization}%</p>
          <p className="text-[11px] text-stone-500">
            {overallUtilization > 90
              ? "High capacity demand. Consider onboarding new alumni mentors."
              : "Healthy mentor capacity balance across all active departments."}
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-stone-200/80 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-600">Mentors at 100% Limit</span>
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
          </div>
          <p className="text-2xl font-bold text-stone-900">{saturatedMentorsCount}</p>
          <p className="text-[11px] text-stone-500">
            Invariant 1 strictly enforced: No student can request intro past declared limit.
          </p>
        </div>
      </div>

      {/* Search Input */}
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-stone-400 absolute left-3.5 pointer-events-none" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Filter by mentor name, company, title, or industry..."
          className="w-full bg-white border border-stone-200/80 rounded-xl pl-10 pr-4 py-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-600/15 focus:border-stone-400 transition-all shadow-2xs"
        />
      </div>

      {/* Mentors Capacity Listing */}
      <div className="space-y-3">
        {filteredMentors.length === 0 ? (
          <div className="p-12 text-center bg-white border border-stone-200/80 rounded-2xl shadow-xs">
            <Users className="w-10 h-10 text-stone-300 mx-auto mb-3" />
            <h4 className="font-semibold text-stone-800 text-sm">No mentors match your search</h4>
            <p className="text-xs text-stone-500 mt-1">Try another search term or clear the filter.</p>
          </div>
        ) : (
          filteredMentors.map((m) => {
            const isToggling = togglingId === m.mentorId;
            const isOfficerPaused = !m.acceptingRequests && m.pauseSource === "officer";
            const isSelfPaused = !m.acceptingRequests && m.pauseSource !== "officer";
            const initials = m.name
              .split(/\s+/)
              .map((p) => p[0])
              .join("")
              .slice(0, 2)
              .toUpperCase();

            return (
              <div
                key={m.id}
                className={`p-5 bg-white rounded-2xl border shadow-2xs transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  isOfficerPaused
                    ? "border-rose-200/90 bg-rose-50/15 hover:border-rose-300"
                    : "border-stone-200/80 hover:border-stone-300"
                }`}
              >
                {/* Left: Mentor Details */}
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  {m.avatarUrl ? (
                    <span className="relative w-10 h-10 rounded-xl overflow-hidden shrink-0 mt-0.5">
                      <Image
                        src={m.avatarUrl}
                        alt={m.name}
                        fill
                        sizes="40px"
                        className="object-cover"
                      />
                    </span>
                  ) : (
                    <span className="w-10 h-10 rounded-xl bg-stone-100 text-stone-700 font-semibold text-sm flex items-center justify-center shrink-0 mt-0.5">
                      {initials}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-semibold text-stone-900 text-sm truncate">{m.name}</h4>

                      {/* Status Badges */}
                      {m.isAtCapacity && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800">
                          At Capacity (100%)
                        </span>
                      )}
                      {isOfficerPaused && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 border border-rose-200/80">
                          <Lock className="w-2.5 h-2.5" />
                          <span>Stopped by Officer</span>
                        </span>
                      )}
                      {isSelfPaused && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200/80">
                          Self-Paused by Mentor
                        </span>
                      )}
                      {m.acceptingRequests && !m.isAtCapacity && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                          Accepting
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 mt-1 text-xs text-stone-500 flex-wrap">
                      <span className="flex items-center gap-1">
                        <Briefcase className="w-3.5 h-3.5 text-stone-400" />
                        <span>{m.jobTitle}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        <Building2 className="w-3.5 h-3.5 text-stone-400" />
                        <span>{m.company}</span>
                      </span>
                      <span className="text-stone-400 text-[11px]">• {m.industry}</span>
                    </div>

                    {isOfficerPaused && m.pauseReason && (
                      <div className="mt-2.5 px-3 py-2 rounded-xl bg-rose-50/80 border border-rose-200/70 text-[11px] text-rose-900 max-w-2xl">
                        <span className="font-semibold text-rose-800">Officer Reason: </span>
                        <span className="text-stone-700">{m.pauseReason}</span>
                        {m.pausedByName && (
                          <span className="text-stone-400 ml-1.5">— {m.pausedByName}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Saturation Gauge & Intake Switch */}
                <div className="flex items-center gap-6 self-end md:self-center shrink-0">
                  {/* Saturation Bar */}
                  <div className="w-36 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-stone-800">
                        {m.activeMentees} / {m.maxMentees}
                      </span>
                      <span className="text-stone-400">{m.saturationPercentage}%</span>
                    </div>
                    <div className="w-full bg-stone-100 rounded-full h-2 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          m.isAtCapacity
                            ? "bg-rose-500"
                            : m.saturationPercentage >= 75
                            ? "bg-amber-500"
                            : "bg-primary-600"
                        }`}
                        style={{ width: `${Math.min(100, m.saturationPercentage)}%` }}
                      />
                    </div>
                  </div>

                  {/* Action Button */}
                  {isOfficerPaused ? (
                    <button
                      type="button"
                      onClick={() => handleResume(m)}
                      disabled={isToggling}
                      title="Revoke officer stop and reopen mentor intake"
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 disabled:opacity-50 bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs cursor-pointer"
                    >
                      {isToggling ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <PlayCircle className="w-3.5 h-3.5" />
                      )}
                      <span>Resume Intake</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openPauseModal(m)}
                      disabled={isToggling}
                      title={
                        isSelfPaused
                          ? "Mentor self-paused intake — click to lock and record an officer reason"
                          : "Click to pause incoming requests with an officer reason"
                      }
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 disabled:opacity-50 bg-stone-100 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 border border-stone-200/80 text-stone-700 cursor-pointer"
                    >
                      {isToggling ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <PauseCircle className="w-3.5 h-3.5 text-stone-500" />
                      )}
                      <span>{isSelfPaused ? "Lock & Pause Intake" : "Pause Intake"}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Officer Pause Reason Modal */}
      {pauseModalMentor && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-intake-modal-title"
          onClick={closePauseModal}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-white border border-stone-200 shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-stone-100 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                  <PauseCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="pause-intake-modal-title"
                    className="text-base font-bold font-serif text-stone-900"
                  >
                    Pause Mentor Intake
                  </h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {pauseModalMentor.name} &bull; {pauseModalMentor.jobTitle} at{" "}
                    {pauseModalMentor.company}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closePauseModal}
                disabled={Boolean(togglingId)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors disabled:opacity-50"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPause} className="p-6 space-y-4">
              {pauseModalError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{pauseModalError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="officer-pause-reason"
                  className="block text-xs font-semibold text-stone-800 mb-1.5"
                >
                  Reason for stopping mentorship intake <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="officer-pause-reason"
                  rows={4}
                  required
                  maxLength={1000}
                  value={pauseReason}
                  onChange={(e) => {
                    setPauseReason(e.target.value);
                    if (pauseModalError) setPauseModalError(null);
                  }}
                  placeholder="Provide a clear reason (e.g., High active workload, temporary administrative review, or scheduled break requested by department)..."
                  className="w-full rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400 transition-all"
                  autoFocus
                />
                <div className="flex items-center justify-between mt-1.5 text-[11px] text-stone-400">
                  <span>Minimum 5 characters. Visible to the alumni mentor.</span>
                  <span className="font-mono">{pauseReason.trim().length} / 1000</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200/80 text-[11px] text-amber-900 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-amber-700" />
                  <span>What happens when you confirm:</span>
                </p>
                <ul className="list-disc list-inside space-y-0.5 text-amber-800">
                  <li>Mentor profile availability switches to <strong>Stopped</strong> and locks against mentor self-toggling.</li>
                  <li>This reason is displayed on the mentor&apos;s Profile, Dashboard, and Requests pages.</li>
                  <li>An official email containing this reason is sent to the alumni mentor.</li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closePauseModal}
                  disabled={Boolean(togglingId)}
                  className="px-4 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(togglingId) || pauseReason.trim().length < 5}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-2xs transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {togglingId === pauseModalMentor.mentorId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <PauseCircle className="w-3.5 h-3.5" />
                  )}
                  <span>Confirm &amp; Pause Intake</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
