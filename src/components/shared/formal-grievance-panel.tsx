"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  MessageSquareWarning,
  RefreshCw,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  createFormalGrievance,
  getMyGrievances,
  replyToMyGrievance,
  type GrievanceCategory,
  type GrievanceTicketItem,
} from "@/actions/governance";
import { ModalPortal } from "./modal-portal";

const CATEGORY_LABELS: Record<GrievanceCategory, string> = {
  account_termination: "Account Termination Appeal",
  mentorship_conduct: "Mentorship Conduct",
  technical: "Platform / Technical Issue",
  other: "Other Governance Matter",
};

interface FormalGrievancePanelProps {
  compact?: boolean;
}

export function FormalGrievancePanel({ compact = false }: FormalGrievancePanelProps) {
  const [loading, setLoading] = useState(true);
  const [activeGrievance, setActiveGrievance] =
    useState<GrievanceTicketItem | null>(null);
  const [history, setHistory] = useState<GrievanceTicketItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // New Grievance Form
  const [category, setCategory] =
    useState<Exclude<GrievanceCategory, "account_termination">>(
      "mentorship_conduct"
    );
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  // Follow-up Reply Form
  const [replyBody, setReplyBody] = useState("");
  const [isReplying, setIsReplying] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await getMyGrievances();
      if (res.success) {
        setActiveGrievance(res.activeGrievance);
        setHistory(res.history);
      } else {
        setErrorMsg(res.error || "Unable to load formal grievances.");
      }
    } catch {
      setErrorMsg("Network error loading grievance channel.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating || activeGrievance) return;

    setIsCreating(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await createFormalGrievance({ category, subject, body });
      if (res.success && res.grievance) {
        setActiveGrievance(res.grievance);
        setSubject("");
        setBody("");
        setSuccessMsg(
          "Your formal grievance has been submitted to the Alumni Relations Office."
        );
      } else {
        setErrorMsg(res.error || "Unable to submit grievance.");
      }
    } catch {
      setErrorMsg("Network error submitting formal grievance.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGrievance || isReplying || activeGrievance.remainingFollowUps <= 0) {
      return;
    }

    setIsReplying(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await replyToMyGrievance({
        grievanceId: activeGrievance.id,
        body: replyBody,
      });
      if (res.success && res.grievance) {
        setActiveGrievance(res.grievance);
        setReplyBody("");
        setSuccessMsg("Follow-up statement added to your formal grievance.");
      } else {
        setErrorMsg(res.error || "Unable to send follow-up.");
      }
    } catch {
      setErrorMsg("Network error sending follow-up.");
    } finally {
      setIsReplying(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 flex flex-col items-center justify-center gap-2 text-muted">
        <Loader2 className="w-6 h-6 animate-spin text-primary-600" />
        <span className="text-xs font-medium">
          Loading formal officer grievance channel...
        </span>
      </div>
    );
  }

  return (
    <div
      className={`space-y-5 ${
        compact ? "" : "flex-1 overflow-y-auto p-4 sm:p-6 bg-[#FAF6F0]/70"
      }`}
    >
      {/* Governance Rules Banner */}
      <div className="p-4 rounded-xl bg-[#FAF4EC] border border-[#E6DDD0] flex items-start justify-between gap-3 text-xs text-deep">
        <div className="flex items-start gap-3">
          <MessageSquareWarning className="w-4 h-4 text-primary-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold">Formal Institutional Grievance Channel</p>
            <p className="text-body leading-relaxed">
              Communicate formal concerns directly with the Alumni Relations Office. You may have{" "}
              <strong className="text-deep">only one unresolved grievance active at a time</strong>, with up to{" "}
              <strong className="text-deep">1 initial statement and 2 follow-up replies</strong> per ticket. New tickets unlock once resolved.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          title="Refresh grievance thread"
          className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-[#FAF6F0] border border-[#E6DDD0] text-[11px] font-semibold text-deep inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 rounded-xl bg-[#FAF4EC] border border-[#E6DDD0] text-xs text-deep flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-primary-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {activeGrievance ? (
        /* ACTIVE GRIEVANCE THREAD + QUOTA-GATED REPLY */
        <section className="bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.04)] overflow-hidden">
          <div className="px-5 py-4 bg-[#FAF6F0] border-b border-[#E6DDD0] flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${
                    activeGrievance.status === "under_review"
                      ? "bg-deep text-parchment border-deep"
                      : "bg-[#FAF4EC] text-primary-700 border-[#E6DDD0]"
                  }`}
                >
                  {activeGrievance.status === "under_review"
                    ? "Under Officer Review"
                    : "Open Ticket"}
                </span>
                <span className="text-[11px] font-medium text-muted">
                  {CATEGORY_LABELS[activeGrievance.category]}
                </span>
              </div>
              <h3 className="text-base font-semibold font-serif text-deep">
                {activeGrievance.subject}
              </h3>
            </div>

            <span className="px-3 py-1 rounded-lg bg-white border border-[#E6DDD0] text-[11px] font-semibold text-deep tabular-nums">
              {activeGrievance.remainingFollowUps} of 2 follow-ups left
            </span>
          </div>

          <div className="p-5 space-y-3 bg-[#FAF6F0]/50 max-h-80 overflow-y-auto">
            {activeGrievance.messages.map((msg, idx) => {
              const isOfficer = msg.senderRole === "officer";
              return (
                <div
                  key={idx}
                  className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                    isOfficer
                      ? "bg-[#FAF4EC] border-[#E6DDD0] text-deep"
                      : "bg-white border-[#E6DDD0] text-deep"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold inline-flex items-center gap-1.5">
                      {isOfficer && (
                        <ShieldCheck className="w-3.5 h-3.5 text-primary-600" />
                      )}
                      <span>
                        {isOfficer
                          ? `${msg.senderName} (Alumni Officer)`
                          : `${msg.senderName} (You)`}
                      </span>
                    </span>
                    <span className="text-[10px] text-muted font-mono tabular-nums">
                      {new Date(msg.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed text-body">{msg.body}</p>
                </div>
              );
            })}
          </div>

          <div className="p-4 bg-white border-t border-[#E6DDD0]">
            {activeGrievance.remainingFollowUps > 0 ? (
              <form onSubmit={handleReply} className="space-y-2.5">
                <textarea
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder={`Write a formal follow-up statement (${activeGrievance.remainingFollowUps} remaining)...`}
                  className="w-full bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl p-3 text-xs text-deep placeholder:text-muted focus:outline-none focus:border-primary-600 resize-none"
                  required
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted">
                    New grievance locked until an officer resolves this ticket.
                  </span>
                  <button
                    type="submit"
                    disabled={isReplying || replyBody.trim().length < 3}
                    className="px-4 py-2 rounded-xl bg-deep hover:bg-plum text-parchment text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {isReplying ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Send Follow-Up</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="p-3 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] text-xs text-body flex items-center gap-2">
                <Lock className="w-4 h-4 text-muted shrink-0" />
                <span>
                  Follow-up limit reached (1 submission + 2 replies). An Alumni Relations Officer can still post updates until your grievance is resolved.
                </span>
              </div>
            )}
          </div>
        </section>
      ) : (
        /* OPEN NEW FORMAL GRIEVANCE FORM */
        <section className="bg-white rounded-2xl border border-[#E6DDD0] p-5 sm:p-6 shadow-[0_1px_2px_rgba(34,20,43,0.04)] space-y-4">
          <div>
            <h3 className="text-base font-semibold font-serif text-deep">
              File a Formal Grievance with Alumni Office
            </h3>
            <p className="text-xs text-muted mt-0.5">
              Once submitted, follow-ups are capped at 2 replies until the officer marks this matter resolved.
            </p>
          </div>

          <form onSubmit={handleCreate} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(
                      e.target.value as Exclude<
                        GrievanceCategory,
                        "account_termination"
                      >
                    )
                  }
                  className="w-full bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl px-3 py-2 text-xs text-deep focus:outline-none focus:border-primary-600"
                >
                  <option value="mentorship_conduct">Mentorship Conduct</option>
                  <option value="technical">Platform / Technical Issue</option>
                  <option value="other">Other Governance Matter</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Subject <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  minLength={5}
                  maxLength={180}
                  required
                  placeholder="Brief summary of the formal issue"
                  className="w-full bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl px-3 py-2 text-xs text-deep placeholder:text-muted focus:outline-none focus:border-primary-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-deep mb-1.5">
                Detailed Formal Statement <span className="text-rose-600">*</span>
              </label>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
                minLength={10}
                maxLength={2000}
                required
                placeholder="Describe the dates, people, or context clearly so the Alumni Relations Office can review and respond..."
                className="w-full bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl p-3 text-xs text-deep placeholder:text-muted focus:outline-none focus:border-primary-600 resize-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted tabular-nums">
                {body.length}/2000 characters
              </span>
              <button
                type="submit"
                disabled={isCreating}
                className="px-4 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer transition-colors"
              >
                {isCreating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit Formal Grievance</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Past Resolved Grievances */}
      {history.length > 0 && (
        <section className="bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.04)] overflow-hidden">
          <div className="px-5 py-3.5 bg-[#FAF6F0] border-b border-[#E6DDD0] flex items-center justify-between">
            <h4 className="text-xs font-semibold text-deep">
              Resolved Grievance Archive
            </h4>
            <span className="text-[11px] font-medium text-muted tabular-nums">
              {history.length} resolved
            </span>
          </div>
          <div className="divide-y divide-[#EFE7DA]">
            {history.map((item) => (
              <div key={item.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-semibold text-deep">{item.subject}</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#FAF4EC] text-deep border border-[#E6DDD0]">
                    <CheckCircle2 className="w-3 h-3 text-primary-600" />
                    Resolved
                  </span>
                </div>
                {item.resolutionNote && (
                  <p className="text-[11px] text-body bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl px-3 py-2">
                    <strong className="text-deep">Officer Resolution Note:</strong> {item.resolutionNote}
                  </p>
                )}
                <p className="text-[10px] text-muted inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3 h-3" />
                  <span>
                    Closed{" "}
                    {item.resolvedAt
                      ? new Date(item.resolvedAt).toLocaleDateString()
                      : new Date(item.updatedAt).toLocaleDateString()}
                  </span>
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

interface FormalGrievanceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function FormalGrievanceModal({
  isOpen,
  onClose,
}: FormalGrievanceModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "unset";
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div
        className="alma-backdrop-fade fixed inset-0 bg-deep/30 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="alma-pop-in relative z-10 w-full max-w-2xl bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 bg-white border-b border-[#EFE7DA] flex items-center justify-between">
          <div>
            <h2 className="text-xl font-semibold font-serif text-deep">
              Officer Support &amp; Formal Grievance
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Direct channel with the Alumni Relations Office
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-muted hover:text-deep hover:bg-[#FAF4EC] cursor-pointer transition-colors"
            aria-label="Close grievance modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto bg-[#FAF6F0]/45">
          <FormalGrievancePanel compact />
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

interface FormalGrievanceTriggerButtonProps {
  label?: string;
  className?: string;
}

export function FormalGrievanceTriggerButton({
  label = "Formal Grievance / Support",
  className = "",
}: FormalGrievanceTriggerButtonProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={
          className ||
          "w-full sm:w-auto px-5 py-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        }
      >
        <MessageSquareWarning className="w-4 h-4 text-rose-600" />
        <span>{label}</span>
      </button>
      <FormalGrievanceModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}
