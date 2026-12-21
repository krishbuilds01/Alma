"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { StudentCareerProfileViewData } from "@/actions/profile";
import { StudentCareerProfileModal } from "../../requests/_components/student-career-profile-modal";
import { AddMenteeTaskModal } from "./add-mentee-task-modal";
import {
  MenteeReportModal,
  MenteeReportData,
} from "./mentee-report-modal";
import { TerminateMentorshipModal } from "@/components/shared/terminate-mentorship-modal";
import { useChatDrawer } from "@/components/shared/chat-drawer";

export interface ActiveMenteeItem {
  id: string; // student user id
  mentorshipId: string;
  name: string;
  email?: string;
  avatarUrl?: string;
  major?: string;
  graduationYear?: number;
  startDate: string; // ISO
  careerProfile: StudentCareerProfileViewData;
  report: MenteeReportData;
}

interface MentorMenteesViewProps {
  mentees: ActiveMenteeItem[];
  embedded?: boolean;
  onGoToRequests?: () => void;
}

export function MentorMenteesView({
  mentees: initialMentees,
  embedded = false,
  onGoToRequests,
}: MentorMenteesViewProps) {
  const router = useRouter();
  const chatDrawer = useChatDrawer();
  const [menteesList, setMenteesList] = useState(initialMentees);
  // Modal states
  const [selectedMenteeForProfile, setSelectedMenteeForProfile] =
    useState<ActiveMenteeItem | null>(null);
  const [selectedMenteeForTask, setSelectedMenteeForTask] =
    useState<ActiveMenteeItem | null>(null);
  const [selectedMenteeForReport, setSelectedMenteeForReport] =
    useState<ActiveMenteeItem | null>(null);
  const [selectedMenteeForRemoval, setSelectedMenteeForRemoval] =
    useState<ActiveMenteeItem | null>(null);
  const [toastNotification, setToastNotification] = useState<string | null>(null);

  useEffect(() => {
    setMenteesList(initialMentees);
  }, [initialMentees]);

  const handleTaskSuccess = (taskTitle: string) => {
    if (selectedMenteeForTask) {
      setToastNotification(
        `✓ Assigned "${taskTitle}" to ${selectedMenteeForTask.name}! It is now active on their dashboard.`
      );
      setTimeout(() => setToastNotification(null), 5000);
    }
  };

  const handleRemovalSuccess = () => {
    if (!selectedMenteeForRemoval) return;
    const removedName = selectedMenteeForRemoval.name;
    const removedId = selectedMenteeForRemoval.mentorshipId;
    setMenteesList((prev) => prev.filter((m) => m.mentorshipId !== removedId));
    setToastNotification(`✓ Removed ${removedName} from your mentees. Your capacity spot has been restored.`);
    setTimeout(() => setToastNotification(null), 5000);
    setSelectedMenteeForRemoval(null);
    router.refresh();
  };

  return (
    <div className={embedded ? "space-y-6" : "max-w-[1440px] mx-auto space-y-8"}>
      {/* Page Header */}
      {!embedded && (
        <div className="alma-enter pb-6 border-b border-[#E6DDD0]">
          <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
            Your Mentees
          </h1>
          <p className="text-sm text-body mt-1.5">
            Manage your ongoing student mentorships, assign structured sub-tasks, and review student career dossiers.
          </p>
        </div>
      )}

      {/* Floating Success Banner */}
      {toastNotification && (
        <div className="alma-step-enter p-4 rounded-xl bg-[#FAF4EC] border border-[#E6DDD0] text-deep text-xs flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-primary-600 shrink-0" />
            <span className="font-semibold">{toastNotification}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastNotification(null)}
            className="text-muted hover:text-deep font-bold ml-3 cursor-pointer"
          >
            &times;
          </button>
        </div>
      )}

      {menteesList.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {menteesList.map((m, idx) => {
            const initials = m.name
              .split(" ")
              .map((p) => p[0])
              .join("")
              .slice(0, 2)
              .toUpperCase();

            const pairedDate = new Date(m.startDate).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            });

            return (
              <article
                key={m.id}
                className="alma-enter alma-card-interactive bg-white rounded-2xl border border-[#E6DDD0] p-6 sm:p-7 shadow-[0_1px_2px_rgba(34,20,43,0.03)] flex flex-col justify-between gap-5"
                style={{ "--stagger": `${idx * 45}ms` } as React.CSSProperties}
              >
                {/* Header: Identity + Quick Dossier Trigger */}
                <div className="flex items-start justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => setSelectedMenteeForProfile(m)}
                    className="flex items-center gap-4 min-w-0 flex-1 text-left group cursor-pointer"
                    title="Open career profile"
                  >
                    <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-[#EFE7DA] text-deep font-serif font-semibold flex items-center justify-center text-sm border border-[#E6DDD0] shrink-0">
                      {m.avatarUrl ? (
                        <Image
                          src={m.avatarUrl}
                          alt={m.name}
                          fill
                          className="object-cover"
                          sizes="48px"
                        />
                      ) : (
                        <span>{initials}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold font-serif text-deep leading-snug truncate group-hover:text-primary-700 transition-colors">
                        {m.name}
                      </h3>
                      <p className="text-xs text-body truncate mt-0.5">
                        {m.major || "Computer Science"} &middot; Class of{" "}
                        {m.graduationYear || 2026}
                      </p>
                      <p className="text-[11px] text-muted mt-0.5 tabular-nums">
                        Paired {pairedDate}
                      </p>
                    </div>
                  </button>

                  <Link
                    href={`/mentor/chat?mentorshipId=${m.mentorshipId}&menteeId=${m.id}`}
                    onClick={(e) => {
                      if (
                        chatDrawer &&
                        !e.metaKey &&
                        !e.ctrlKey &&
                        !e.shiftKey &&
                        !e.altKey
                      ) {
                        e.preventDefault();
                        chatDrawer.openChat({
                          mentorshipId: m.mentorshipId,
                          menteeId: m.id,
                        });
                      }
                    }}
                    className="min-h-[40px] px-4 py-1.5 rounded-full bg-deep hover:bg-plum text-white text-xs font-medium inline-flex items-center transition-colors shrink-0"
                  >
                    Chat
                  </Link>
                </div>

                {/* Slim Progress Strip */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted tabular-nums">
                      {m.report.completedTasks}/{m.report.totalTasks} milestones &middot;{" "}
                      {m.report.completedSessions}{" "}
                      {m.report.completedSessions === 1 ? "session" : "sessions"}
                    </span>
                    <span className="font-medium text-deep tabular-nums">
                      {m.report.completionRate}%
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-[#EFE7DA] overflow-hidden">
                    <div
                      className="h-full bg-primary-600 rounded-full transition-[width] duration-500 ease-out"
                      style={{ width: `${m.report.completionRate}%` }}
                    />
                  </div>
                </div>

                {/* Calm Editorial Action Bar */}
                <div className="pt-4 border-t border-[#EFE7DA] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setSelectedMenteeForProfile(m)}
                      className="min-h-[40px] inline-flex items-center font-medium text-primary-700 hover:text-deep transition-colors cursor-pointer"
                    >
                      Career profile
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedMenteeForReport(m)}
                      className="min-h-[40px] inline-flex items-center font-medium text-primary-700 hover:text-deep transition-colors cursor-pointer"
                    >
                      Progress report
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedMenteeForTask(m)}
                      className="min-h-[40px] inline-flex items-center font-medium text-deep hover:text-primary-700 transition-colors cursor-pointer"
                    >
                      + Assign task
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedMenteeForRemoval(m)}
                    className="min-h-[40px] inline-flex items-center text-muted hover:text-rose-700 font-medium transition-colors cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* Empty State */
        <div className="alma-enter bg-white rounded-2xl border border-[#E6DDD0] p-8 sm:p-10 text-center space-y-3 shadow-[0_1px_2px_rgba(34,20,43,0.03)]">
          <h3 className="text-lg font-semibold font-serif text-deep">
            No active mentees yet
          </h3>
          <p className="text-xs text-body max-w-md mx-auto leading-relaxed">
            When students send intro requests and you accept them, their profiles, task checklists, and mentorship timelines will appear here.
          </p>
          <div className="pt-2">
            {onGoToRequests ? (
              <button
                type="button"
                onClick={onGoToRequests}
                className="px-5 py-2.5 bg-primary-600 text-white text-xs font-medium rounded-full hover:bg-primary-700 transition-colors cursor-pointer"
              >
                Check pending requests
              </button>
            ) : (
              <Link
                href="/mentor/requests"
                className="inline-block px-5 py-2.5 bg-primary-600 text-white text-xs font-medium rounded-full hover:bg-primary-700 transition-colors"
              >
                Check pending requests
              </Link>
            )}
          </div>
        </div>
      )}

      {/* 1. Add Sub-Task Modal (Matches user's reference screenshot) */}
      <AddMenteeTaskModal
        isOpen={Boolean(selectedMenteeForTask)}
        onClose={() => setSelectedMenteeForTask(null)}
        mentee={
          selectedMenteeForTask
            ? {
                id: selectedMenteeForTask.id,
                name: selectedMenteeForTask.name,
                mentorshipId: selectedMenteeForTask.mentorshipId,
              }
            : null
        }
        onSuccess={handleTaskSuccess}
      />

      {/* 2. Student Career Profile Modal (Same view as in mentor requests) */}
      {selectedMenteeForProfile && (
        <StudentCareerProfileModal
          isOpen={Boolean(selectedMenteeForProfile)}
          onClose={() => setSelectedMenteeForProfile(null)}
          profile={selectedMenteeForProfile.careerProfile}
        />
      )}

      {/* 3. Mentee Analytics & Performance Report Modal */}
      {selectedMenteeForReport && (
        <MenteeReportModal
          isOpen={Boolean(selectedMenteeForReport)}
          onClose={() => setSelectedMenteeForReport(null)}
          mentee={selectedMenteeForReport}
          onOpenAddTask={() => {
            const m = selectedMenteeForReport;
            setSelectedMenteeForReport(null);
            setSelectedMenteeForTask(m);
          }}
        />
      )}

      {/* 4. Remove Mentee Confirmation Modal */}
      {selectedMenteeForRemoval && (
        <TerminateMentorshipModal
          isOpen={Boolean(selectedMenteeForRemoval)}
          onClose={() => setSelectedMenteeForRemoval(null)}
          mentorshipId={selectedMenteeForRemoval.mentorshipId}
          targetName={selectedMenteeForRemoval.name}
          role="mentor"
          onSuccess={handleRemovalSuccess}
        />
      )}
    </div>
  );
}
