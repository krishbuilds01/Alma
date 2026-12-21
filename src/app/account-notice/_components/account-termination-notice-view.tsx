"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  MessageSquareWarning,
  Send,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { submitOneTimeTerminationAppeal } from "@/actions/governance";
import { performClientLogout } from "@/lib/client-logout";
import { getRemainingTerminationDuration } from "@/lib/utils/account-termination-time";

interface AccountTerminationNoticeViewProps {
  userName: string;
  roleLabel: "Mentor" | "Mentee";
  institutionName: string;
  terminationReason: string;
  scheduledFor: string | null;
  requestedAt: string | null;
  initialAppealSubmitted: boolean;
  initialAppealText: string | null;
  initialAppealAt: string | null;
  officerReplies?: Array<{
    senderName: string;
    body: string;
    createdAt: string;
  }>;
}

export function AccountTerminationNoticeView({
  userName,
  roleLabel,
  institutionName,
  terminationReason,
  scheduledFor,
  requestedAt,
  initialAppealSubmitted,
  initialAppealText,
  initialAppealAt,
  officerReplies = [],
}: AccountTerminationNoticeViewProps) {
  const [appealSubmitted, setAppealSubmitted] = useState(initialAppealSubmitted);
  const [submittedText, setSubmittedText] = useState(initialAppealText || "");
  const [submittedAt, setSubmittedAt] = useState(initialAppealAt);
  const [appealInput, setAppealInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(() =>
    getRemainingTerminationDuration(scheduledFor)
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setRemaining(getRemainingTerminationDuration(scheduledFor));
    }, 60000);
    return () => clearInterval(timer);
  }, [scheduledFor]);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    await performClientLogout("/login");
  };

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (appealSubmitted || isSubmitting) return;

    const trimmed = appealInput.trim();
    if (trimmed.length < 10) {
      setErrorMsg("Please write at least 10 characters explaining your formal grievance.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await submitOneTimeTerminationAppeal(trimmed);
      if (res.success) {
        setAppealSubmitted(true);
        setSubmittedText(trimmed);
        setSubmittedAt(res.submittedAt || new Date().toISOString());
        setAppealInput("");
        setSuccessMsg(
          res.message ||
            "Your one-time appeal has been forwarded to the Alumni Relations Office."
        );
      } else {
        setErrorMsg(res.error || "Unable to submit appeal.");
      }
    } catch {
      setErrorMsg("Network error while submitting your appeal.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 flex flex-col">
      {/* Isolated Notice Header (No Portal Navigation) */}
      <header className="bg-white border-b border-stone-200/80 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Image
              src="/modern-alumni-logo.png"
              alt="Alma · Alumni Mentorship Network"
              width={140}
              height={46}
              priority
              loading="eager"
              className="h-9 w-auto object-contain mix-blend-multiply"
            />
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isLoggingOut ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <LogOut className="w-3.5 h-3.5 text-stone-500" />
            )}
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Main Single-Page Termination Notice */}
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-2xl space-y-6">
          <section className="bg-white rounded-3xl border border-rose-200/90 shadow-sm overflow-hidden">
            <div className="bg-gradient-to-r from-rose-50 via-amber-50/40 to-rose-50 px-6 sm:px-8 py-6 border-b border-rose-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <span className="w-11 h-11 rounded-2xl bg-rose-100 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </span>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                    7-Day Account Termination Notice
                  </span>
                  <h1 className="text-xl font-bold font-serif text-stone-900 mt-0.5">
                    Your {roleLabel} Account Is Scheduled for Deletion
                  </h1>
                  <p className="text-xs text-stone-600 mt-0.5">
                    {userName} &bull; {institutionName}
                  </p>
                </div>
              </div>

              <div className="px-4 py-2.5 rounded-2xl bg-white border border-rose-200 text-center shrink-0 shadow-2xs">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-rose-600">
                  Time Remaining
                </span>
                <span className="text-base font-bold text-stone-900 inline-flex items-center gap-1.5 mt-0.5">
                  <Clock className="w-4 h-4 text-rose-600" />
                  <span>{remaining.label}</span>
                </span>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-5 text-xs sm:text-sm text-stone-700">
              <div className="p-4 rounded-2xl bg-rose-50/70 border-l-4 border-rose-500 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-rose-900">
                  Reason Provided by Alumni Relations Officer
                </p>
                <p className="text-xs sm:text-sm text-rose-950 font-medium leading-relaxed">
                  {terminationReason}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                    Notice Issued
                  </span>
                  <span className="font-semibold text-stone-900 mt-0.5 block">
                    {requestedAt ? new Date(requestedAt).toLocaleString() : "Recently"}
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                    Permanent Deletion Date
                  </span>
                  <span className="font-semibold text-rose-700 mt-0.5 block">
                    {scheduledFor ? new Date(scheduledFor).toLocaleString() : "In 7 days"}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200/80 flex items-start gap-2.5 text-xs text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  During this 7-day grace window, normal portal access is restricted. If an
                  Alumni Relations Officer revokes this action before the countdown ends, your
                  account will return to normal immediately. Otherwise, all account data, login
                  credentials, and password will be permanently deleted.
                </p>
              </div>
            </div>
          </section>

          {/* One-Time Formal Grievance / Appeal Box */}
          <section className="bg-white rounded-3xl border border-stone-200/90 shadow-xs p-6 sm:p-8 space-y-4">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                <MessageSquareWarning className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-stone-900">
                  One-Time Formal Grievance / Appeal
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Submit a single formal explanation to the Alumni Relations Office requesting review or reinstatement within your 7-day notice period.
                </p>
              </div>
            </div>

            {successMsg && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {appealSubmitted ? (
              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    One-Time Appeal Submitted &bull; Under Officer Review
                  </span>
                  {submittedAt && (
                    <span className="text-[11px] text-stone-500">
                      Submitted {new Date(submittedAt).toLocaleString()}
                    </span>
                  )}
                </div>
                <p className="text-xs text-stone-700 bg-white border border-stone-200/80 rounded-xl p-3 leading-relaxed">
                  &ldquo;{submittedText}&rdquo;
                </p>
                {officerReplies.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {officerReplies.map((reply, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-blue-50/80 border border-blue-200/80 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-stone-900 inline-flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                            <span>{reply.senderName} (Alumni Officer)</span>
                          </span>
                          <span className="text-[10px] text-stone-500">
                            {new Date(reply.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-stone-800 whitespace-pre-wrap leading-relaxed">
                          {reply.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-stone-500">
                  Your one-time appeal option for this termination notice has been used. An officer can review this statement in the Governance Hub.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmitAppeal} className="space-y-3">
                <textarea
                  value={appealInput}
                  onChange={(e) => {
                    setAppealInput(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  rows={4}
                  maxLength={1500}
                  placeholder="Write your formal grievance / explanation clearly. This one-time submission cannot be edited or submitted again..."
                  className="w-full bg-stone-50 border border-stone-200 rounded-2xl p-3.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-600/15 focus:border-stone-400 resize-none"
                  required
                />
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-[11px] text-rose-600">
                    {errorMsg || ""}
                  </span>
                  <div className="flex items-center gap-3 ml-auto">
                    <span className="text-[11px] text-stone-400">
                      {appealInput.length}/1500
                    </span>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Submitting...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>Submit One-Time Appeal</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
