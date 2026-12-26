"use client";

import React, { useState, useEffect, useRef } from "react";
import { X, AlertTriangle, Loader2 } from "lucide-react";
import { terminateMentorshipAction } from "@/actions/mentorship";
import { ModalPortal } from "./modal-portal";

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

  // Reset the form only when the modal transitions closed -> open, so
  // isSubmitting/onClose identity changes don't wipe a typed reason.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setReason("");
      setErrorMessage(null);
      setIsSubmitting(false);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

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
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
      aria-labelledby="terminate-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-deep/35 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div className="alma-pop-in bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] max-w-md w-full overflow-hidden">
        {/* Modal Top Bar */}
        <div className="flex items-start justify-between px-6 sm:px-7 pt-6 pb-4 border-b border-[#EFE7DA]">
          <div>
            <h2
              id="terminate-modal-title"
              className="text-xl font-semibold font-serif text-deep leading-snug"
            >
              {isStudent
                ? `Leave mentorship with ${targetName}?`
                : `Remove ${targetName} from mentees?`}
            </h2>
            <p className="text-xs text-muted mt-1">
              {isStudent
                ? "You can always send a new request later."
                : "This immediately restores 1 mentorship capacity spot."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-full hover:bg-[#FAF4EC] text-muted hover:text-deep transition-colors disabled:opacity-50 cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleConfirm} className="px-6 sm:px-7 py-5 space-y-4">
          <div className="pl-3.5 border-l-2 border-rose-400 text-xs text-body space-y-1">
            <p className="font-medium text-deep">
              What changes immediately
            </p>
            <p className="text-muted leading-relaxed">
              Direct messaging closes, shared workspace milestones stop syncing, and upcoming sessions with {targetName} are cancelled.
            </p>
          </div>

          {/* Mandatory reason feedback */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="termination-reason"
                className="block text-xs font-semibold text-deep"
              >
                {isStudent ? "Reason for leaving" : "Reason for removal"} *
              </label>
              <span className="text-[11px] font-mono">
                {reason.trim().length < 5 ? (
                  <span className="text-muted">Min 5 chars</span>
                ) : (
                  <span className="text-emerald-700 font-medium">{reason.trim().length} chars</span>
                )}
              </span>
            </div>
            <textarea
              id="termination-reason"
              rows={3}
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
                  ? "Share why you are leaving (e.g. goals completed, schedule shift)..."
                  : "Reason for ending the pairing (e.g. program completed, schedule mismatch)..."
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] text-sm text-deep placeholder:text-muted/70 focus:bg-white focus:outline-none focus:border-primary-600 transition-colors resize-none disabled:opacity-60"
            />
            <p className="text-[11px] text-muted mt-1">
              Logged privately for your institutional program audit trail.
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
          <div className="pt-3 border-t border-[#EFE7DA] flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3 py-2 text-xs font-medium text-muted hover:text-deep transition-colors disabled:opacity-50 cursor-pointer"
            >
              Keep mentorship
            </button>
            <button
              type="submit"
              disabled={isSubmitting || reason.trim().length < 5}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Processing...</span>
                </>
              ) : isStudent ? (
                <span>Leave mentorship</span>
              ) : (
                <span>Remove mentee</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
    </ModalPortal>
  );
}
