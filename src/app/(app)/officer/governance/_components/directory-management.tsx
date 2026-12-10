"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Clock,
  GraduationCap,
  Loader2,
  Mail,
  RotateCcw,
  Search,
  ShieldAlert,
  UserX,
  X,
} from "lucide-react";
import {
  initiateAccountTermination,
  revokeAccountTermination,
  type DirectoryAccountItem,
} from "@/actions/governance";
import { getRemainingTerminationDuration } from "@/lib/utils/account-termination-time";
import {
  PairingParticipantChip,
  ParticipantProfileModal,
  type OfficerParticipantTarget,
} from "@/app/(app)/officer/_components/participant-profile-modal";

interface DirectoryManagementProps {
  activeRole: "mentor" | "student";
  accounts: DirectoryAccountItem[];
  onUpdateAccount: (userId: string, patch: Partial<DirectoryAccountItem>) => void;
}

export function DirectoryManagement({
  activeRole,
  accounts,
  onUpdateAccount,
}: DirectoryManagementProps) {
  const [searchByRole, setSearchByRole] = useState<
    Record<"mentor" | "student", string>
  >({ mentor: "", student: "" });
  const [statusFilterByRole, setStatusFilterByRole] = useState<
    Record<"mentor" | "student", "all" | "pending_termination">
  >({ mentor: "all", student: "all" });
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [selectedProfile, setSelectedProfile] =
    useState<OfficerParticipantTarget | null>(null);
  const [terminateTarget, setTerminateTarget] =
    useState<DirectoryAccountItem | null>(null);
  const [terminateReason, setTerminateReason] = useState("");
  const [terminateError, setTerminateError] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  useEffect(() => {
    if (!terminateTarget) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submittingId) {
        setTerminateTarget(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [terminateTarget, submittingId]);

  const searchQuery = searchByRole[activeRole];
  const statusFilter = statusFilterByRole[activeRole];

  const filteredAccounts = accounts.filter((item) => {
    if (
      statusFilter === "pending_termination" &&
      item.terminationStatus !== "pending_termination"
    ) {
      return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.email.toLowerCase().includes(q) ||
      item.subtitle.toLowerCase().includes(q)
    );
  });

  const pendingTerminationCount = accounts.filter(
    (m) => m.terminationStatus === "pending_termination"
  ).length;

  const handleConfirmTerminate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!terminateTarget) return;

    const trimmed = terminateReason.trim();
    if (trimmed.length < 5) {
      setTerminateError("Please provide a clear reason (at least 5 characters).");
      return;
    }

    setSubmittingId(terminateTarget.id);
    setTerminateError(null);
    setFeedback(null);

    try {
      const res = await initiateAccountTermination({
        userId: terminateTarget.id,
        reason: trimmed,
      });
      if (res.success) {
        onUpdateAccount(terminateTarget.id, {
          terminationStatus: "pending_termination",
          terminationReason: trimmed,
          terminationRequestedAt: new Date().toISOString(),
          terminationScheduledFor: res.scheduledFor || null,
          terminationAppealSubmitted: false,
          terminationAppealText: null,
        });
        setFeedback({
          type: "success",
          text: res.message || `Termination notice initiated for ${terminateTarget.name}.`,
        });
        setTerminateTarget(null);
        setTerminateReason("");
      } else {
        setTerminateError(res.error || "Unable to initiate account termination.");
      }
    } catch {
      setTerminateError("Network error while scheduling termination.");
    } finally {
      setSubmittingId(null);
    }
  };

  const handleRevokeTermination = async (item: DirectoryAccountItem) => {
    setSubmittingId(item.id);
    setFeedback(null);

    try {
      const res = await revokeAccountTermination({ userId: item.id });
      if (res.success) {
        onUpdateAccount(item.id, {
          terminationStatus: "none",
          terminationReason: null,
          terminationRequestedAt: null,
          terminationScheduledFor: null,
          terminationAppealSubmitted: false,
          terminationAppealText: null,
        });
        setFeedback({
          type: "success",
          text: res.message || `Termination notice revoked for ${item.name}.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: res.error || "Failed to revoke termination notice.",
        });
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while revoking termination notice.",
      });
    } finally {
      setSubmittingId(null);
    }
  };

  const renderDirectorySet = (
    title: string,
    description: string,
    roleType: "student" | "mentor",
    items: DirectoryAccountItem[],
    emptyLabel: string
  ) => (
    <section className="bg-white rounded-3xl border border-stone-200/90 shadow-xs overflow-hidden">
      <div className="px-6 py-4 bg-stone-50/70 border-b border-stone-200/80 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <span
            className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
              roleType === "mentor"
                ? "bg-amber-50 border-amber-200 text-amber-800"
                : "bg-blue-50 border-blue-200 text-blue-700"
            }`}
          >
            {roleType === "mentor" ? (
              <Award className="w-4 h-4" />
            ) : (
              <GraduationCap className="w-4 h-4" />
            )}
          </span>
          <div>
            <h3 className="text-sm font-bold text-stone-900">{title}</h3>
            <p className="text-[11px] text-stone-500">{description}</p>
          </div>
        </div>
        <span className="px-3 py-1 rounded-full bg-white border border-stone-200 text-xs font-semibold text-stone-700">
          {items.length} account{items.length === 1 ? "" : "s"}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="p-10 text-center text-xs text-stone-500">{emptyLabel}</div>
      ) : (
        <div className="divide-y divide-stone-100">
          {items.map((item) => {
            const isPendingTermination =
              item.terminationStatus === "pending_termination";
            const isBusy = submittingId === item.id;
            const remaining = isPendingTermination
              ? getRemainingTerminationDuration(item.terminationScheduledFor)
              : null;

            return (
              <div
                key={item.id}
                className={`p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                  isPendingTermination
                    ? "bg-rose-50/35 hover:bg-rose-50/55"
                    : "hover:bg-stone-50/60"
                }`}
              >
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <PairingParticipantChip
                      roleType={item.roleType}
                      name={item.name}
                      onClick={() =>
                        setSelectedProfile({
                          userId: item.id,
                          name: item.name,
                          roleType: item.roleType,
                        })
                      }
                    />
                    {item.roleType === "mentor" && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border capitalize ${
                          item.isVerified
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : item.verificationStatus === "rejected"
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : "bg-amber-50 text-amber-700 border-amber-200"
                        }`}
                      >
                        {item.isVerified ? "Verified" : item.verificationStatus || "Pending"}
                      </span>
                    )}
                    {isPendingTermination && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>
                          Terminating in {remaining?.label || "7 days"}
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 flex-wrap text-xs text-stone-600">
                    <span className="font-medium text-stone-800">{item.subtitle}</span>
                    <span className="text-stone-300">&bull;</span>
                    <span className="inline-flex items-center gap-1 text-stone-500">
                      <Mail className="w-3.5 h-3.5 text-stone-400" />
                      <span>{item.email}</span>
                    </span>
                    <span className="text-stone-300">&bull;</span>
                    <span className="text-stone-500">
                      {item.roleType === "mentor"
                        ? `${item.activeMentorshipsCount}/${item.maxMentees ?? 3} active mentees`
                        : `${item.activeMentorshipsCount} active mentorship${
                            item.activeMentorshipsCount === 1 ? "" : "s"
                          }`}
                    </span>
                  </div>

                  {isPendingTermination && (
                    <div className="p-3 rounded-2xl bg-white border border-rose-200/80 space-y-1.5 max-w-2xl">
                      <p className="text-[11px] text-rose-900">
                        <strong className="font-semibold">Termination Reason:</strong>{" "}
                        {item.terminationReason}
                      </p>
                      {item.terminationAppealSubmitted && item.terminationAppealText && (
                        <p className="text-[11px] text-amber-900 bg-amber-50/80 border border-amber-200/70 rounded-lg px-2.5 py-1.5">
                          <strong className="font-semibold">One-Time Appeal Submitted:</strong>{" "}
                          &ldquo;{item.terminationAppealText}&rdquo;
                        </p>
                      )}
                      {item.terminationScheduledFor && (
                        <p className="text-[10px] text-stone-500">
                          Scheduled permanent deletion:{" "}
                          {new Date(item.terminationScheduledFor).toLocaleString()}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="shrink-0 self-start lg:self-center">
                  {isPendingTermination ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRevokeTermination(item)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="w-3.5 h-3.5" />
                      )}
                      <span>Revoke Termination</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setTerminateTarget(item);
                        setTerminateReason("");
                        setTerminateError(null);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 hover:border-rose-300 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      <span>Terminate Account</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-xs flex items-center justify-between ${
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
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-semibold underline hover:no-underline ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-stone-200/90 shadow-2xs">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) =>
              setSearchByRole((prev) => ({
                ...prev,
                [activeRole]: e.target.value,
              }))
            }
            placeholder={
              activeRole === "mentor"
                ? "Search mentors by name, email, role, or company..."
                : "Search mentees by name, email, or major..."
            }
            className="w-full bg-stone-50 border border-stone-200 rounded-xl pl-10 pr-4 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-600/15 focus:border-stone-400"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setStatusFilterByRole((prev) => ({
                ...prev,
                [activeRole]: "all",
              }))
            }
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              statusFilter === "all"
                ? "bg-stone-900 text-white border-stone-900"
                : "bg-white text-stone-600 border-stone-200 hover:bg-stone-50"
            }`}
          >
            All {activeRole === "mentor" ? "Mentors" : "Mentees"} ({accounts.length})
          </button>
          <button
            type="button"
            onClick={() =>
              setStatusFilterByRole((prev) => ({
                ...prev,
                [activeRole]: "pending_termination",
              }))
            }
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              statusFilter === "pending_termination"
                ? "bg-rose-700 text-white border-rose-700"
                : "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100"
            }`}
          >
            Pending Termination ({pendingTerminationCount})
          </button>
        </div>
      </div>

      {activeRole === "mentor"
        ? renderDirectorySet(
            "All Mentors (Alumni)",
            "Click any mentor name to inspect their alumni dossier or manage 7-day termination notices.",
            "mentor",
            filteredAccounts,
            "No alumni mentor accounts match your current filter."
          )
        : renderDirectorySet(
            "All Mentees (Students)",
            "Click any mentee name to inspect their verified student dossier or manage 7-day termination notices.",
            "student",
            filteredAccounts,
            "No student mentee accounts match your current filter."
          )}

      {/* Profile Inspection Pop-up */}
      <ParticipantProfileModal
        target={selectedProfile}
        onClose={() => setSelectedProfile(null)}
      />

      {/* Terminate Account Reason Modal */}
      {terminateTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-xs">
          <div className="relative w-full max-w-lg bg-white rounded-3xl border border-stone-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-stone-900">
                    Initiate 7-Day Account Termination
                  </h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {terminateTarget.name} ({terminateTarget.roleType === "mentor" ? "Mentor" : "Mentee"})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(submittingId)}
                onClick={() => setTerminateTarget(null)}
                className="p-1.5 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
                aria-label="Close termination modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200/80 text-xs text-amber-950 space-y-1">
              <p className="font-semibold">What happens next:</p>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-900">
                <li>An official email containing your stated reason will be sent immediately.</li>
                <li>For <strong>7 days</strong>, logging in shows only a termination countdown notice with a one-time appeal option.</li>
                <li>Unless revoked by an officer within 7 days, all account data, login email, and password are permanently deleted.</li>
              </ul>
            </div>

            <form onSubmit={handleConfirmTerminate} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1.5">
                  Reason for Termination <span className="text-rose-600">*</span>
                </label>
                <textarea
                  value={terminateReason}
                  onChange={(e) => {
                    setTerminateReason(e.target.value);
                    if (terminateError) setTerminateError(null);
                  }}
                  rows={4}
                  maxLength={1000}
                  placeholder="Provide a clear, formal governance reason for terminating this account..."
                  className="w-full bg-stone-50 border border-stone-200 rounded-2xl p-3 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400 resize-none"
                  required
                />
                <div className="flex items-center justify-between mt-1">
                  <span className="text-[11px] text-rose-600">
                    {terminateError || ""}
                  </span>
                  <span className="text-[10px] text-stone-400">
                    {terminateReason.length}/1000
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={Boolean(submittingId)}
                  onClick={() => setTerminateTarget(null)}
                  className="px-4 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(submittingId)}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                >
                  {submittingId ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Scheduling...</span>
                    </>
                  ) : (
                    <>
                      <UserX className="w-3.5 h-3.5" />
                      <span>Send 7-Day Termination Notice</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
