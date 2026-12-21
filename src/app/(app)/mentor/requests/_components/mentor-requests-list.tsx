"use client";

import React, { useState, useTransition } from "react";
import Image from "next/image";
import {
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  AlertCircle,
  Loader2,
  ArrowRight,
  GraduationCap,
  Lock,
  ShieldAlert,
} from "lucide-react";
import {
  acceptMentorshipRequest,
  declineMentorshipRequest,
} from "@/actions/mentorship";
import { StudentCareerProfileViewData } from "@/actions/profile";
import { StudentCareerProfileModal } from "./student-career-profile-modal";

export interface PendingRequestItem {
  id: string;
  studentId: string;
  studentName: string;
  studentAvatarUrl?: string;
  studentMajor: string;
  studentBio?: string;
  message: string;
  createdAt: string;
  careerProfile: StudentCareerProfileViewData;
}

interface MentorRequestsListProps {
  initialRequests: PendingRequestItem[];
  activeMenteesCount: number;
  maxMenteesLimit: number;
  isIntakePaused?: boolean;
  intakeLock?: {
    stoppedByOfficer: boolean;
    reason?: string;
    stoppedByName?: string;
    stoppedAt?: string;
  };
}

export function MentorRequestsList({
  initialRequests,
  activeMenteesCount,
  maxMenteesLimit,
  isIntakePaused = false,
  intakeLock,
}: MentorRequestsListProps) {
  const [requests, setRequests] = useState<PendingRequestItem[]>(initialRequests);
  const [activeCount, setActiveCount] = useState(activeMenteesCount);
  const [isPending, startTransition] = useTransition();
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [selectedRequestForProfile, setSelectedRequestForProfile] =
    useState<PendingRequestItem | null>(null);
  const [notification, setNotification] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const isAtCapacity = activeCount >= maxMenteesLimit;
  const isStoppedByOfficer = Boolean(intakeLock?.stoppedByOfficer);
  const acceptDisabled = isAtCapacity || isIntakePaused || isStoppedByOfficer;
  const acceptDisabledLabel = isStoppedByOfficer
    ? "Stopped by Officer"
    : isIntakePaused
    ? "Intake Paused"
    : "Capacity Reached";

  const handleAccept = (requestId: string) => {
    if (isPending || activeActionId) return;
    setActiveActionId(requestId);
    setNotification(null);

    startTransition(async () => {
      try {
        const result = await acceptMentorshipRequest(requestId);
        if (result.success) {
          setNotification({
            type: "success",
            message: result.message || "Mentorship request accepted!",
          });
          setRequests((prev) => prev.filter((r) => r.id !== requestId));
          setActiveCount((c) => c + 1);
        } else {
          setNotification({
            type: "error",
            message: result.error || "Failed to accept request.",
          });
        }
      } catch {
        setNotification({
          type: "error",
          message: "Network error while accepting request.",
        });
      } finally {
        setActiveActionId(null);
      }
    });
  };

  const handleDecline = (requestId: string) => {
    if (isPending || activeActionId) return;
    setActiveActionId(requestId);
    setNotification(null);

    startTransition(async () => {
      try {
        const result = await declineMentorshipRequest(requestId);
        if (result.success) {
          setNotification({
            type: "success",
            message: "Mentorship request declined.",
          });
          setRequests((prev) => prev.filter((r) => r.id !== requestId));
        } else {
          setNotification({
            type: "error",
            message: result.error || "Failed to decline request.",
          });
        }
      } catch {
        setNotification({
          type: "error",
          message: "Network error while declining request.",
        });
      } finally {
        setActiveActionId(null);
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Capacity Status Banner */}
      <div className="alma-enter p-4 sm:p-5 rounded-2xl bg-white border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-deep tabular-nums">
              Active Capacity: {activeCount} / {maxMenteesLimit} Mentees
            </h2>
            <div className="hidden sm:flex items-center gap-1" aria-hidden="true">
              {Array.from({ length: Math.min(Math.max(maxMenteesLimit, 1), 8) }).map((_, i) => (
                <span
                  key={i}
                  className={`w-2 h-2 rounded-[2px] ${
                    i < activeCount
                      ? "bg-deep"
                      : "bg-[#EFE7DA] border border-[#D8CEC0]"
                  }`}
                />
              ))}
            </div>
          </div>
          <p className="text-xs text-muted mt-0.5 tabular-nums">
            {isAtCapacity
              ? "You have reached your declared capacity limit. Acceptances are locked until a mentorship completes."
              : `${maxMenteesLimit - activeCount} seats open for new mentee pairings.`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border ${
              isStoppedByOfficer
                ? "bg-rose-50 text-rose-700 border-rose-200"
                : isIntakePaused
                ? "bg-[#FAF4EC] text-deep border-[#E6DDD0]"
                : isAtCapacity
                ? "bg-rose-50 text-rose-700 border-rose-200"
                : "bg-[#FAF4EC] text-deep border-[#E6DDD0]"
            }`}
          >
            {isStoppedByOfficer && <Lock className="w-3 h-3" />}
            <span>
              {isStoppedByOfficer
                ? "Stopped by Officer"
                : isIntakePaused
                ? "Intake Paused"
                : isAtCapacity
                ? "Full Capacity"
                : "Accepting Intros"}
            </span>
          </span>
        </div>
      </div>

      {/* Officer Intake Stop Banner */}
      {isStoppedByOfficer && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-950 space-y-2">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1 flex-1">
              <p className="font-semibold text-rose-950">
                Intake Stopped by Alumni Relations Officer
                {intakeLock?.stoppedByName ? ` (${intakeLock.stoppedByName})` : ""}
              </p>
              <p className="text-rose-900 leading-relaxed">
                Accepting new mentorship requests is locked until an Alumni Relations Officer revokes this hold. You can still review incoming profiles or decline requests.
              </p>
            </div>
          </div>
          {intakeLock?.reason && (
            <div className="p-3 rounded-xl bg-white border border-rose-200">
              <span className="font-semibold text-rose-900">Officer note: </span>
              <span className="text-deep">{intakeLock.reason}</span>
            </div>
          )}
        </div>
      )}

      {/* Action Notification Alert */}
      {notification && (
        <div
          className={`alma-step-enter p-4 rounded-xl text-xs flex items-start gap-2.5 ${
            notification.type === "success"
              ? "bg-[#FAF4EC] text-deep border border-[#E6DDD0]"
              : "bg-rose-50 text-rose-800 border border-rose-200"
          }`}
        >
          {notification.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-primary-600 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          )}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Requests List */}
      {requests.length > 0 ? (
        <div className="space-y-4">
          {requests.map((req, idx) => {
            const isProcessingThis = isPending && activeActionId === req.id;

            return (
              <div
                key={req.id}
                onClick={() => setSelectedRequestForProfile(req)}
                className="alma-enter alma-card-interactive bg-white rounded-2xl border border-[#E6DDD0] p-6 shadow-[0_1px_2px_rgba(34,20,43,0.04)] flex flex-col md:flex-row md:items-start justify-between gap-6 cursor-pointer group"
                style={{ "--stagger": `${idx * 50}ms` } as React.CSSProperties}
              >
                {/* Left: Student Identity & Note */}
                <div className="flex items-start gap-4 flex-1">
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#EFE7DA] border border-[#E6DDD0] relative shrink-0">
                    {req.studentAvatarUrl ? (
                      <Image
                        src={req.studentAvatarUrl}
                        alt={req.studentName}
                        fill
                        className="object-cover"
                        sizes="48px"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center font-serif font-semibold text-deep text-sm bg-[#EFE7DA]">
                        {req.studentName
                          .split(" ")
                          .map((n) => n[0])
                          .join("")
                          .slice(0, 2)}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 flex-1">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold font-serif text-deep text-base group-hover:text-primary-600 transition-colors">
                          {req.studentName}
                        </h3>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#FAF4EC] text-deep border border-[#E6DDD0]">
                          <ShieldCheck className="w-3 h-3 text-primary-600" />
                          Verified Student
                        </span>
                      </div>
                      <p className="text-xs text-body font-medium mt-0.5">
                        {req.studentMajor}
                      </p>
                    </div>

                    {/* Introductory Note Quote Box */}
                    <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] text-xs text-deep leading-relaxed italic">
                      &ldquo;{req.message}&rdquo;
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2 text-[11px] text-muted tabular-nums">
                        <Clock className="w-3 h-3" />
                        <span>
                          Received{" "}
                          {new Date(req.createdAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </span>
                      </div>

                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-600 group-hover:underline">
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>View Career Profile</span>
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right: Actions */}
                <div
                  className="flex sm:flex-col md:flex-row items-center gap-2.5 shrink-0 self-end md:self-center"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDecline(req.id);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] hover:bg-[#FAF4EC] disabled:opacity-50 text-xs font-semibold text-body hover:text-deep transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    {isProcessingThis ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-muted" />
                    )}
                    <span>Decline</span>
                  </button>

                  <button
                    type="button"
                    disabled={isPending || acceptDisabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAccept(req.id);
                    }}
                    className="px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:bg-[#EFE7DA] disabled:text-muted disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    {isProcessingThis ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>{acceptDisabled ? acceptDisabledLabel : "Accept Intro"}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="alma-enter bg-white rounded-2xl border border-[#E6DDD0] p-8 sm:p-10 text-center space-y-2 shadow-[0_1px_2px_rgba(34,20,43,0.03)]">
          <h3 className="text-lg font-semibold font-serif text-deep">
            Your introduction queue is clear
          </h3>
          <p className="text-xs text-body max-w-md mx-auto leading-relaxed">
            When students discover your profile and send an introduction note, you can review their career goals and accept or decline here.
          </p>
        </div>
      )}

      {/* Student Career Profile Modal */}
      {selectedRequestForProfile && (
        <StudentCareerProfileModal
          isOpen={Boolean(selectedRequestForProfile)}
          onClose={() => setSelectedRequestForProfile(null)}
          profile={selectedRequestForProfile.careerProfile}
          requestMessage={selectedRequestForProfile.message}
          requestCreatedAt={selectedRequestForProfile.createdAt}
          onAccept={() => {
            const reqId = selectedRequestForProfile.id;
            handleAccept(reqId);
            setSelectedRequestForProfile(null);
          }}
          onDecline={() => {
            const reqId = selectedRequestForProfile.id;
            handleDecline(reqId);
            setSelectedRequestForProfile(null);
          }}
          isProcessing={isPending && activeActionId === selectedRequestForProfile.id}
          isAtCapacity={acceptDisabled}
          acceptDisabledReason={acceptDisabled ? acceptDisabledLabel : undefined}
        />
      )}
    </div>
  );
}
