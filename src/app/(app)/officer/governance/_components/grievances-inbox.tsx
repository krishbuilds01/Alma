"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquareWarning,
  RefreshCw,
  Send,
  ShieldCheck,
} from "lucide-react";
import {
  getOfficerGrievances,
  replyToGrievanceAsOfficer,
  resolveGrievanceAsOfficer,
  type GrievanceCategory,
  type GrievanceTicketItem,
} from "@/actions/governance";
import {
  PairingParticipantChip,
  ParticipantProfileModal,
  type OfficerParticipantTarget,
} from "@/app/(app)/officer/_components/participant-profile-modal";

const CATEGORY_LABELS: Record<GrievanceCategory, string> = {
  account_termination: "Termination Appeal",
  mentorship_conduct: "Mentorship Conduct",
  technical: "Technical Issue",
  other: "Other Matter",
};

interface GrievancesInboxProps {
  initialGrievances: GrievanceTicketItem[];
  onUnresolvedCountChange?: (count: number) => void;
}

export function GrievancesInbox({
  initialGrievances,
  onUnresolvedCountChange,
}: GrievancesInboxProps) {
  const [grievances, setGrievances] =
    useState<GrievanceTicketItem[]>(initialGrievances);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [filter, setFilter] = useState<"all" | "unresolved" | "resolved">(
    "unresolved"
  );
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>(
    {}
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [selectedProfile, setSelectedProfile] =
    useState<OfficerParticipantTarget | null>(null);

  const unresolvedCount = grievances.filter(
    (g) => g.status !== "resolved"
  ).length;
  const resolvedCount = grievances.length - unresolvedCount;

  const updateGrievancesState = (
    updater: (prev: GrievanceTicketItem[]) => GrievanceTicketItem[]
  ) => {
    setGrievances((prev) => {
      const next = updater(prev);
      onUnresolvedCountChange?.(
        next.filter((g) => g.status !== "resolved").length
      );
      return next;
    });
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      const res = await getOfficerGrievances();
      if (res.success && res.grievances) {
        updateGrievancesState(() => res.grievances!);
      } else {
        setFeedback({
          type: "error",
          text: res.error || "Unable to refresh grievances.",
        });
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Network error refreshing grievances.",
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const visibleGrievances = grievances.filter((g) => {
    if (filter === "unresolved") return g.status !== "resolved";
    if (filter === "resolved") return g.status === "resolved";
    return true;
  });

  const handleReply = async (ticket: GrievanceTicketItem) => {
    const draft = (replyDrafts[ticket.id] || "").trim();
    if (draft.length < 3 || busyId) return;

    setBusyId(ticket.id);
    setFeedback(null);

    try {
      const res = await replyToGrievanceAsOfficer({
        grievanceId: ticket.id,
        body: draft,
      });
      if (res.success && res.grievance) {
        updateGrievancesState((prev) =>
          prev.map((g) => (g.id === ticket.id ? res.grievance! : g))
        );
        setReplyDrafts((prev) => ({ ...prev, [ticket.id]: "" }));
        setFeedback({
          type: "success",
          text: `Official response sent to ${ticket.reporterName}.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: res.error || "Unable to send reply.",
        });
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Network error sending officer reply.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleResolve = async (ticket: GrievanceTicketItem) => {
    if (busyId) return;
    setBusyId(ticket.id);
    setFeedback(null);

    try {
      const res = await resolveGrievanceAsOfficer({
        grievanceId: ticket.id,
        resolutionNote: resolutionNotes[ticket.id],
      });
      if (res.success && res.grievance) {
        updateGrievancesState((prev) =>
          prev.map((g) => (g.id === ticket.id ? res.grievance! : g))
        );
        setFeedback({
          type: "success",
          text: `Grievance "${ticket.subject}" marked as resolved. ${ticket.reporterName} can file future tickets if needed.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: res.error || "Unable to resolve grievance.",
        });
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Network error resolving grievance.",
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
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

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap bg-white p-4 rounded-2xl border border-stone-200/90 shadow-2xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFilter("unresolved")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              filter === "unresolved"
                ? "bg-amber-600 text-white border-amber-600"
                : "bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100"
            }`}
          >
            Unresolved ({unresolvedCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter("resolved")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              filter === "resolved"
                ? "bg-emerald-600 text-white border-emerald-600"
                : "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
            }`}
          >
            Resolved ({resolvedCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              filter === "all"
                ? "bg-stone-900 text-white border-stone-900"
                : "bg-white text-stone-600 border-stone-200 hover:bg-stone-50"
            }`}
          >
            All Tickets ({grievances.length})
          </button>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-[11px] text-stone-500">
            Click any reporter name to inspect their institutional profile
          </span>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="px-3 py-1.5 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {visibleGrievances.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-3xl border border-stone-200/90 shadow-2xs space-y-2">
          <MessageSquareWarning className="w-8 h-8 text-stone-300 mx-auto" />
          <h3 className="text-sm font-bold text-stone-800">
            No grievances in this view
          </h3>
          <p className="text-xs text-stone-500">
            {filter === "unresolved"
              ? "All submitted grievances and termination appeals have been resolved."
              : "No grievance records match the selected filter."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleGrievances.map((ticket) => {
            const isResolved = ticket.status === "resolved";
            const isBusy = busyId === ticket.id;

            return (
              <section
                key={ticket.id}
                className="bg-white rounded-3xl border border-stone-200/90 shadow-xs overflow-hidden"
              >
                <div className="px-6 py-4 bg-stone-50/70 border-b border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <PairingParticipantChip
                        roleType={ticket.reporterRole}
                        name={ticket.reporterName}
                        compact
                        onClick={() =>
                          setSelectedProfile({
                            userId: ticket.reporterId,
                            name: ticket.reporterName,
                            roleType: ticket.reporterRole,
                          })
                        }
                      />
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                          isResolved
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : ticket.status === "under_review"
                            ? "bg-blue-50 text-blue-700 border-blue-200"
                            : "bg-amber-100 text-amber-900 border-amber-200"
                        }`}
                      >
                        {isResolved
                          ? "Resolved"
                          : ticket.status === "under_review"
                          ? "Under Review"
                          : "Open"}
                      </span>
                      <span className="text-[11px] font-medium text-stone-500">
                        {CATEGORY_LABELS[ticket.category]}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-stone-900">
                      {ticket.subject}
                    </h4>
                  </div>

                  <div className="text-[11px] text-stone-500 inline-flex items-center gap-1.5 shrink-0">
                    <Clock className="w-3.5 h-3.5 text-stone-400" />
                    <span>{new Date(ticket.updatedAt).toLocaleString()}</span>
                  </div>
                </div>

                {/* Thread */}
                <div className="p-5 space-y-2.5 bg-stone-50/35">
                  {ticket.messages.map((msg, idx) => {
                    const isOfficer = msg.senderRole === "officer";
                    return (
                      <div
                        key={idx}
                        className={`p-3.5 rounded-2xl border text-xs space-y-1 ${
                          isOfficer
                            ? "bg-blue-50/70 border-blue-200/80"
                            : "bg-white border-stone-200/90"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-stone-900 inline-flex items-center gap-1.5">
                            {isOfficer && (
                              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                            )}
                            <span>{msg.senderName}</span>
                            <span className="text-[10px] font-medium text-stone-500 uppercase">
                              ({isOfficer ? "Officer" : msg.senderRole === "mentor" ? "Mentor" : "Mentee"})
                            </span>
                          </span>
                          <span className="text-[10px] text-stone-400">
                            {new Date(msg.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-stone-700 whitespace-pre-wrap leading-relaxed">
                          {msg.body}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {/* Officer Reply / Resolve Controls */}
                {isResolved ? (
                  <div className="px-6 py-3.5 bg-emerald-50/50 border-t border-emerald-200/60 text-xs text-emerald-900 flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Resolved by {ticket.resolvedByName || "Officer"}
                      {ticket.resolutionNote ? ` — "${ticket.resolutionNote}"` : ""}
                    </span>
                    {ticket.resolvedAt && (
                      <span className="text-[11px] text-emerald-700">
                        {new Date(ticket.resolvedAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="p-5 bg-white border-t border-stone-200 space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <textarea
                        value={replyDrafts[ticket.id] || ""}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [ticket.id]: e.target.value,
                          }))
                        }
                        rows={2}
                        maxLength={2000}
                        placeholder={`Reply formally to ${ticket.reporterName}...`}
                        className="flex-1 bg-stone-50 border border-stone-200 rounded-xl p-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-600/15 resize-none"
                      />
                      <button
                        type="button"
                        disabled={
                          isBusy || (replyDrafts[ticket.id] || "").trim().length < 3
                        }
                        onClick={() => handleReply(ticket)}
                        className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer self-end sm:self-stretch"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>Reply in Thread</span>
                      </button>
                    </div>

                    <div className="pt-2 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <input
                        type="text"
                        value={resolutionNotes[ticket.id] || ""}
                        onChange={(e) =>
                          setResolutionNotes((prev) => ({
                            ...prev,
                            [ticket.id]: e.target.value,
                          }))
                        }
                        maxLength={1000}
                        placeholder="Optional resolution summary note..."
                        className="flex-1 bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleResolve(ticket)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Mark as Resolved</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <ParticipantProfileModal
        target={selectedProfile}
        onClose={() => setSelectedProfile(null)}
      />
    </div>
  );
}
