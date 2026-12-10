"use client";

import React, { useState, useEffect } from "react";
import { X, AlertTriangle, Loader2, LogOut, UserMinus, ShieldAlert } from "lucide-react";
import { terminateMentorshipAction } from "@/actions/mentorship";

export interface TerminateMentorshipModalProps {
  isOpen: boolean;
  onClose: () => void;
  mentorshipId: string;
  targetName: string;
  role: "student" | "mentor";
  onSuccess?: () => void;
}

export function TerminateMentorshipModal({
  isOpen,
  onClose,
  mentorshipId,
  targetName,
  role,
  onSuccess,
}: TerminateMentorshipModalProps) {
  const [reason, setReason] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Focus lock and Escape key listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen && !isSubmitting) {
        onClose();
      }
    };

    if (isOpen) {
      document.body.style.overflow = "hidden";
      window.addEventListener("keydown", handleKeyDown);
      setReason("");
      setErrorMessage(null);
      setIsSubmitting(false);
    }

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);

    const trimmedReason = reason.trim();
    if (!trimmedReason || trimmedReason.length < 5) {
      setErrorMessage("Please provide a valid reason (at least 5 characters).");
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await terminateMentorshipAction(
        mentorshipId,
        trimmedReason
      );

      if (!res.success) {
        setErrorMessage(res.error || "Unable to end mentorship. Please try again.");
        setIsSubmitting(false);
        return;
      }

      setIsSubmitting(false);
      onSuccess?.();
      onClose();
    } catch {
      setErrorMessage("Network error while ending mentorship. Please try again.");
      setIsSubmitting(false);
    }
  };

  const isStudent = role === "student";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="terminate-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div className="bg-white rounded-3xl border border-stone-200/90 shadow-2xl max-w-md w-full overflow-hidden animate-scaleIn transition-all">
        {/* Modal Top Bar */}
        <div className="flex items-center justify-between px-6 pt-6 pb-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0 shadow-2xs">
              <AlertTriangle className="w-5 h-5 text-rose-600" />
            </div>
            <div>
              <span className="uppercase tracking-widest text-[10px] font-semibold text-rose-600 font-mono">
                {isStudent ? "EXIT MENTORSHIP" : "REMOVE MENTEE"}
              </span>
              <h2
                id="terminate-modal-title"
                className="text-lg font-bold font-serif text-stone-900 leading-snug"
              >
                {isStudent
                  ? `Leave mentorship with ${targetName}?`
                  : `Remove ${targetName} from mentees?`}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-8 h-8 rounded-full border border-stone-200 hover:bg-stone-100 flex items-center justify-center text-stone-400 hover:text-stone-700 transition-colors disabled:opacity-50 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleConfirm} className="px-6 py-4 space-y-4">
          {/* Detailed Warning Card */}
          <div className="p-4 rounded-2xl bg-rose-50/70 border border-rose-100 text-rose-900 text-xs space-y-2">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <p className="font-semibold text-rose-950">
                You will lose active connection and related communication:
              </p>
            </div>
            <ul className="list-disc list-inside space-y-1 text-rose-800/90 pl-1">
              <li>Direct 1:1 live messaging will be closed and disabled.</li>
              <li>Shared meeting notes and active checklist tasks will be ended.</li>
              <li>Any upcoming scheduled sessions will be automatically cancelled.</li>
            </ul>
          </div>

          {/* Re-request notice / Capacity release highlight */}
          <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200 text-stone-600 text-xs">
            {isStudent ? (
              <p>
                <strong className="text-stone-800">Fresh re-request:</strong> If you wish to reconnect later, you can send a new introduction request to {targetName} at any time from the mentor directory.
              </p>
            ) : (
              <p>
                <strong className="text-stone-800">Capacity restored:</strong> Removing this mentee immediately frees up 1 active spot in your mentoring capacity.
              </p>
            )}
          </div>

          {/* Mandatory reason feedback */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="termination-reason"
                className="block text-xs font-semibold text-stone-800"
              >
                {isStudent ? "Reason for leaving mentorship" : "Reason for removing mentee"}{" "}
                <span className="text-rose-600 font-bold">*</span>
              </label>
              <span className="text-[10px] text-stone-400 font-mono">
                {reason.trim().length < 5 ? (
                  <span className="text-rose-500 font-medium">Min 5 chars</span>
                ) : (
                  <span className="text-emerald-600 font-medium">{reason.trim().length} chars</span>
                )}
              </span>
            </div>
            <textarea
              id="termination-reason"
              rows={2}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (errorMessage && e.target.value.trim().length >= 5) {
                  setErrorMessage(null);
                }
              }}
              disabled={isSubmitting}
              required
              placeholder={
                isStudent
                  ? "Required: Please let us know why you are leaving (e.g. goals achieved, scheduling conflicts, graduation)..."
                  : "Required: Reason for removal (e.g. program completed, inactive mentee, topic pivot)..."
              }
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all resize-none disabled:bg-stone-50 ${
                reason.trim().length > 0 && reason.trim().length < 5
                  ? "border-rose-300 bg-rose-50/20"
                  : "border-stone-200"
              }`}
            />
            <p className="text-[10px] text-stone-400 mt-1">
              This reason will be logged for the Placement &amp; Alumni Relations Officer audit trail.
            </p>
          </div>

          {/* Error Message */}
          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Modal Action Buttons */}
          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
            >
              Keep Mentorship
            </button>
            <button
              type="submit"
              disabled={isSubmitting || reason.trim().length < 5}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs hover:shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Processing...</span>
                </>
              ) : isStudent ? (
                <>
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Yes, Leave Mentorship</span>
                </>
              ) : (
                <>
                  <UserMinus className="w-3.5 h-3.5" />
                  <span>Yes, Remove Mentee</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
