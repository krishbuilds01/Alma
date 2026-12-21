"use client";

import React, { useEffect } from "react";
import Image from "next/image";
import { X, Loader2 } from "lucide-react";
import { StudentCareerProfileViewData } from "@/actions/profile";
import { ModalPortal } from "@/components/shared/modal-portal";

function formatExperienceDate(dateVal?: string | Date | null): string {
  if (!dateVal) return "";
  if (dateVal instanceof Date) {
    return isNaN(dateVal.getTime())
      ? ""
      : dateVal.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  }
  const str = String(dateVal).trim();
  if (!str) return "";
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    if (/^\d{4}$/.test(str)) {
      return str;
    }
    return parsed.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  }
  return str;
}

interface StudentCareerProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: StudentCareerProfileViewData;
  requestMessage?: string;
  requestCreatedAt?: string | Date;
  onAccept?: () => void;
  onDecline?: () => void;
  isProcessing?: boolean;
  isAtCapacity?: boolean;
  acceptDisabledReason?: string;
  officerContactEmail?: string;
}

export function StudentCareerProfileModal({
  isOpen,
  onClose,
  profile,
  requestMessage,
  requestCreatedAt,
  onAccept,
  onDecline,
  isProcessing = false,
  isAtCapacity = false,
  acceptDisabledReason,
  officerContactEmail,
}: StudentCareerProfileModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "hidden";
    }
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "unset";
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const initials = (profile.name || "Student")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const leetCodeProfile = profile.codingProfiles?.find(
    (c) => c.platform.toLowerCase() === "leetcode"
  ) || { platform: "LeetCode", username: "synced", synced: true };

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Career dossier for ${profile.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        className="alma-backdrop-fade fixed inset-0 bg-deep/30 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="alma-pop-in relative z-10 w-full max-w-3xl bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] overflow-hidden my-auto flex flex-col max-h-[90vh]">
        {/* Header Bar */}
        <div className="px-6 sm:px-7 py-4 border-b border-[#EFE7DA] flex items-center justify-between shrink-0">
          <p className="text-xs font-medium text-muted">
            Verified Student Career Dossier
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-full flex items-center justify-center text-muted hover:text-deep hover:bg-[#FAF4EC] transition-colors cursor-pointer"
            aria-label="Close dossier"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Editorial Sheet */}
        <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-6 space-y-6">
          {/* Profile Identity Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#EFE7DA]">
            <div className="flex items-center gap-4 min-w-0">
              <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-[#EFE7DA] border border-[#E6DDD0] shrink-0 flex items-center justify-center">
                {profile.avatarUrl ? (
                  <Image
                    src={profile.avatarUrl}
                    alt={profile.name}
                    fill
                    className="object-cover"
                    sizes="64px"
                  />
                ) : (
                  <span className="font-serif font-semibold text-lg text-deep">
                    {initials}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-2xl font-semibold font-serif text-deep tracking-tight truncate">
                  {profile.name}
                </h2>
                <p className="text-xs sm:text-sm text-body mt-0.5 truncate">
                  {profile.major || "Software Engineering"} &middot; Class of{" "}
                  {profile.graduationYear || 2028}
                </p>
                {officerContactEmail && (
                  <p className="text-xs text-muted mt-1">{officerContactEmail}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-5 shrink-0 text-left sm:text-right">
              <div>
                <span className="text-xs text-muted block">CGPA</span>
                <span className="text-lg font-semibold font-serif text-deep tabular-nums">
                  {profile.cgpa !== undefined && profile.cgpa !== null
                    ? Number(profile.cgpa).toFixed(1)
                    : "—"}
                </span>
              </div>
              {(profile.totalPoints ?? 0) > 0 && (
                <div className="pl-5 border-l border-[#EFE7DA]">
                  <span className="text-xs text-muted block">Points</span>
                  <span className="text-lg font-semibold font-serif text-primary-700 tabular-nums">
                    {profile.totalPoints} pts
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Introductory Note when viewing a mentorship request */}
          {requestMessage && (
            <div className="pl-4 border-l-2 border-primary-600 py-1 space-y-1">
              <p className="text-xs font-medium text-primary-700">
                Introduction note
              </p>
              <p className="text-sm text-deep italic leading-relaxed">
                &ldquo;{requestMessage}&rdquo;
              </p>
              {requestCreatedAt && (
                <p className="text-xs text-muted">
                  Sent{" "}
                  {new Date(requestCreatedAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </p>
              )}
            </div>
          )}

          {/* Clean Two-Column Modular Sections */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left 7 Cols: About, Experience, Projects */}
            <div className="lg:col-span-7 space-y-6">
              {profile.bio && (
                <section className="space-y-2">
                  <h3 className="text-base font-semibold font-serif text-deep">
                    About
                  </h3>
                  <p className="text-sm text-body leading-relaxed whitespace-pre-line">
                    {profile.bio}
                  </p>
                </section>
              )}

              <section className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-[#EFE7DA] pb-2">
                  <h3 className="text-base font-semibold font-serif text-deep">
                    Experience
                  </h3>
                  <span className="text-xs text-muted tabular-nums">
                    {profile.experience?.length || 0} listed
                  </span>
                </div>

                {profile.experience && profile.experience.length > 0 ? (
                  <div className="divide-y divide-[#EFE7DA]">
                    {profile.experience.map((exp, idx) => (
                      <div key={`${exp.company}-${idx}`} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h4 className="text-sm font-semibold text-deep">
                            {exp.role}
                          </h4>
                          <span className="text-xs text-muted tabular-nums">
                            {formatExperienceDate(exp.startDate) || "Date"} &ndash;{" "}
                            {exp.current
                              ? "Present"
                              : formatExperienceDate(exp.endDate) || "Present"}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-primary-700 mt-0.5">
                          {exp.company}
                        </p>
                        {exp.description && (
                          <p className="text-xs text-body mt-1.5 leading-relaxed">
                            {exp.description}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted">
                    No internships or work roles listed yet.
                  </p>
                )}
              </section>

              <section className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-[#EFE7DA] pb-2">
                  <h3 className="text-base font-semibold font-serif text-deep">
                    Featured Projects
                  </h3>
                  <span className="text-xs text-muted tabular-nums">
                    {profile.projects?.length || 0}
                  </span>
                </div>

                {profile.projects && profile.projects.length > 0 ? (
                  <div className="divide-y divide-[#EFE7DA]">
                    {profile.projects.map((proj, idx) => (
                      <div key={`${proj.title}-${idx}`} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <h4 className="text-sm font-semibold text-deep">
                            {proj.title}
                          </h4>
                          <div className="flex items-center gap-3 text-xs shrink-0">
                            {proj.liveLink && (
                              <a
                                href={proj.liveLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary-700 hover:text-deep font-medium"
                              >
                                Demo &rarr;
                              </a>
                            )}
                            {proj.githubLink && (
                              <a
                                href={proj.githubLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-body hover:text-deep font-medium"
                              >
                                Code
                              </a>
                            )}
                          </div>
                        </div>
                        {proj.description && (
                          <p className="text-xs text-body leading-relaxed">
                            {proj.description}
                          </p>
                        )}
                        {proj.techStack && proj.techStack.length > 0 && (
                          <p className="text-xs text-muted pt-0.5">
                            {proj.techStack.join(" · ")}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted">
                    No projects showcased yet.
                  </p>
                )}
              </section>
            </div>

            {/* Right 5 Cols: Skills, Links, Target Industries */}
            <div className="lg:col-span-5 space-y-6">
              <section className="space-y-2.5">
                <h3 className="text-base font-semibold font-serif text-deep border-b border-[#EFE7DA] pb-2">
                  Skills
                </h3>
                {profile.skills && profile.skills.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {profile.skills.map((skill, idx) => (
                      <span
                        key={`${skill}-${idx}`}
                        className="px-2.5 py-1 rounded-full bg-[#FAF6F0] border border-[#E6DDD0] text-deep text-xs font-medium"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted">No skills added yet.</p>
                )}
              </section>

              <section className="space-y-2.5">
                <h3 className="text-base font-semibold font-serif text-deep border-b border-[#EFE7DA] pb-2">
                  Target Focus
                </h3>
                {profile.targetIndustries && profile.targetIndustries.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {profile.targetIndustries.map((ind, idx) => (
                      <span
                        key={`${ind}-${idx}`}
                        className="px-2.5 py-1 rounded-full bg-[#FAF4EC] border border-[#E6DDD0] text-primary-700 text-xs font-medium"
                      >
                        {ind}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-body leading-relaxed">
                    Software engineering mentorship, architecture review, and technical interview preparation.
                  </p>
                )}
              </section>

              <section className="space-y-2.5">
                <h3 className="text-base font-semibold font-serif text-deep border-b border-[#EFE7DA] pb-2">
                  Profiles &amp; Links
                </h3>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between py-1">
                    <span className="font-medium text-deep">LeetCode</span>
                    <span className="text-primary-700 font-medium">
                      {leetCodeProfile.username && leetCodeProfile.username !== "synced"
                        ? `@${leetCodeProfile.username}`
                        : "Synced"}
                    </span>
                  </div>
                  {profile.socialLinks?.map((link, idx) => (
                    <a
                      key={`social-${idx}`}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between py-1 text-deep hover:text-primary-700 transition-colors"
                    >
                      <span className="font-medium">{link.platform}</span>
                      <span className="text-primary-700">Open &rarr;</span>
                    </a>
                  ))}
                  {profile.otherLinks?.map((link, idx) => (
                    <a
                      key={`other-${idx}`}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between py-1 text-deep hover:text-primary-700 transition-colors"
                    >
                      <span className="font-medium">{link.title}</span>
                      <span className="text-primary-700">Open &rarr;</span>
                    </a>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>

        {/* Clean White Footer */}
        <div className="px-6 sm:px-7 py-4 bg-white border-t border-[#EFE7DA] flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-muted">
            {onAccept
              ? "Personal contact details stay private inside Alma."
              : officerContactEmail
              ? "Officer Governance View"
              : "Active institutional mentorship"}
          </p>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            {onDecline && (
              <button
                type="button"
                disabled={isProcessing}
                onClick={onDecline}
                className="min-h-[40px] px-4 py-2 rounded-full border border-[#E6DDD0] bg-white hover:bg-rose-50 text-xs font-medium text-body hover:text-rose-700 transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isProcessing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Decline</span>
              </button>
            )}

            {onAccept ? (
              <button
                type="button"
                disabled={isProcessing || isAtCapacity}
                onClick={onAccept}
                className="min-h-[40px] px-5 py-2 rounded-full bg-primary-600 hover:bg-primary-700 disabled:bg-[#EFE7DA] disabled:text-muted disabled:cursor-not-allowed text-white text-xs font-medium transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isProcessing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isAtCapacity
                    ? acceptDisabledReason || "Capacity reached"
                    : "Accept mentorship"}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-5 py-2 rounded-full bg-deep hover:bg-plum text-white text-xs font-medium transition-colors cursor-pointer"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
