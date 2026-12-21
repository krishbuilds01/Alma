"use client";

import React, { useState, useTransition } from "react";
import Image from "next/image";
import {
  Send,
  Check,
  Clock,
  AlertCircle,
  Loader2,
  X,
  ShieldCheck,
} from "lucide-react";
import { requestMentorship } from "@/actions/mentorship";

export interface Mentor {
  id: string;
  mentorId: string;
  name: string;
  avatarUrl?: string;
  company: string;
  jobTitle: string;
  industry: string;
  expertiseTags: string[];
  capacity?: {
    maxMentees: number;
    activeMentees: number;
    remainingSpots: number;
  };
  matchScore: number;
  matchRationale: string;
  hasPendingRequest?: boolean;
  isPaired?: boolean;
}

function maskName(fullName: string): string {
  if (!fullName) return "Alumni Mentor";
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return parts[0];
  const first = parts[0];
  const lastInitial = parts[parts.length - 1][0].toUpperCase();
  return `${first} ${lastInitial}.`;
}

function getInitials(name: string): string {
  if (!name) return "AM";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function MentorCard({
  mentor,
  onViewProfile,
}: {
  mentor: Mentor;
  onViewProfile?: (mentor: Mentor) => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [sentNow, setSentNow] = useState(false);
  const isSent = sentNow || Boolean(mentor.hasPendingRequest);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

  const showAvatarImage = Boolean(mentor.avatarUrl && failedAvatarUrl !== mentor.avatarUrl);
  const displayName = maskName(mentor.name);
  const initials = getInitials(mentor.name);
  const visibleTags = mentor.expertiseTags.slice(0, 3);
  const extraTagsCount = Math.max(0, mentor.expertiseTags.length - 3);
  const remainingSpots = mentor.capacity?.remainingSpots ?? 1;
  const isAtCapacity = remainingSpots <= 0;

  const handleSendRequest = () => {
    setError(null);
    const trimmed = message.trim();
    if (!trimmed) {
      setError("Please write a short note for the mentor.");
      return;
    }

    startTransition(async () => {
      const result = await requestMentorship(mentor.mentorId, trimmed);
      if (result.success) {
        setSentNow(true);
        setIsExpanded(false);
      } else {
        setError(result.error || "Unable to send request. Please try again.");
      }
    });
  };

  const maxSeats = mentor.capacity?.maxMentees ?? Math.max(remainingSpots, 1);
  const occupiedSeats = mentor.capacity?.activeMentees ?? Math.max(0, maxSeats - remainingSpots);

  return (
    <div className="alma-card-interactive bg-white rounded-2xl border border-[#E6DDD0] p-5 shadow-[0_1px_2px_rgba(34,20,43,0.04)] flex flex-col justify-between group relative">
      <div>
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-3">
            {onViewProfile ? (
              <button
                type="button"
                onClick={() => onViewProfile(mentor)}
                className="relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-[#E6DDD0] bg-[#EFE7DA] text-sm font-serif font-semibold text-deep transition-colors hover:border-primary-500 hover:bg-[#FAF4EC]"
                title={`View ${mentor.name}'s full profile`}
              >
                {showAvatarImage ? (
                  <Image
                    src={mentor.avatarUrl as string}
                    alt={mentor.name}
                    fill
                    sizes="44px"
                    unoptimized={Boolean(mentor.avatarUrl?.startsWith("data:"))}
                    className="object-cover"
                    onError={() => setFailedAvatarUrl(mentor.avatarUrl ?? null)}
                  />
                ) : (
                  initials
                )}
              </button>
            ) : (
              <div className="relative w-11 h-11 rounded-xl bg-[#EFE7DA] border border-[#E6DDD0] overflow-hidden flex items-center justify-center text-deep font-serif font-semibold text-sm shrink-0">
                {showAvatarImage ? (
                  <Image
                    src={mentor.avatarUrl as string}
                    alt={mentor.name}
                    fill
                    sizes="44px"
                    unoptimized={Boolean(mentor.avatarUrl?.startsWith("data:"))}
                    className="object-cover"
                    onError={() => setFailedAvatarUrl(mentor.avatarUrl ?? null)}
                  />
                ) : (
                  initials
                )}
              </div>
            )}

            <div>
              <div className="flex items-center gap-1.5">
                {onViewProfile ? (
                  <button
                    type="button"
                    onClick={() => onViewProfile(mentor)}
                    className="cursor-pointer text-left text-base font-semibold font-serif leading-snug tracking-tight text-deep transition-colors hover:text-primary-600"
                    title={`View ${mentor.name}'s full profile`}
                  >
                    {mentor.name || displayName}
                  </button>
                ) : (
                  <h3 className="font-semibold font-serif text-deep text-base tracking-tight leading-snug">
                    {mentor.name || displayName}
                  </h3>
                )}
                <span title="Verified Alumni" className="text-primary-600">
                  <ShieldCheck className="w-4 h-4" />
                </span>
              </div>
              <p className="text-xs text-body font-normal leading-tight mt-0.5 flex items-center gap-1">
                <span>{mentor.jobTitle}</span>
                <span className="text-muted">&middot;</span>
                <span className="font-medium text-deep">{mentor.company}</span>
              </p>
            </div>
          </div>
          <div className="inline-flex shrink-0 items-center rounded-lg border border-[#E6DDD0] bg-[#FAF4EC] px-2.5 py-1 text-xs font-semibold text-deep tabular-nums">
            Match {Math.round(mentor.matchScore <= 1 ? mentor.matchScore * 100 : mentor.matchScore)}%
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 my-3">
          {visibleTags.map((tag, idx) => (
            <span
              key={idx}
              className="bg-[#FAF6F0] border border-[#E6DDD0] text-deep text-xs px-2.5 py-1 rounded-lg font-medium"
            >
              {tag}
            </span>
          ))}
          {extraTagsCount > 0 && (
            <span className="bg-white text-muted border border-[#E6DDD0] text-xs px-2 py-0.5 rounded-lg font-medium">
              +{extraTagsCount} more
            </span>
          )}
        </div>
        <div className="mt-2.5 mb-4">
          <p className="text-xs italic text-body leading-relaxed">
            {mentor.matchRationale}
          </p>
        </div>
      </div>
      <div className="pt-3 border-t border-[#EFE7DA] mt-2">
        <div className="flex items-center justify-between text-xs text-body mb-3">
          <span className="flex items-center gap-2 font-medium tabular-nums">
            <span className="inline-flex items-center gap-0.5" aria-hidden="true">
              {Array.from({ length: Math.min(Math.max(maxSeats, 1), 6) }).map((_, idx) => (
                <span
                  key={idx}
                  className={`w-2 h-2 rounded-[2px] ${
                    idx < occupiedSeats
                      ? "bg-deep"
                      : "bg-[#EFE7DA] border border-[#D8CEC0]"
                  }`}
                />
              ))}
            </span>
            <span>
              {isAtCapacity
                ? "Roster full"
                : `${remainingSpots} seat${remainingSpots !== 1 ? "s" : ""} open`}
            </span>
          </span>
          <span className="text-[11px] font-medium text-muted">
            Verified Alumni
          </span>
        </div>
        {isExpanded ? (
          <div className="alma-step-enter space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-deep">
                Personalized Note
              </label>
              <button
                type="button"
                onClick={() => {
                  setIsExpanded(false);
                  setError(null);
                }}
                className="text-muted hover:text-deep transition-colors p-0.5 cursor-pointer"
                title="Cancel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={`Hi ${
                displayName.split(" ")[0]
              }, I would love guidance on breaking into ${mentor.industry} and developing skills in ${
                visibleTags[0] || "this field"
              }...`}
              rows={3}
              maxLength={1000}
              className="w-full resize-none rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] p-2.5 text-xs text-deep placeholder:text-muted transition-colors focus:border-primary-600 focus:outline-none"
            />

            {error && (
              <div className="flex items-start gap-1.5 p-2 bg-rose-50 border border-rose-200 rounded-lg text-[11px] text-rose-700">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSendRequest}
                disabled={isPending}
                className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary-700 disabled:opacity-60"
              >
                {isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Sending...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Request</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsExpanded(false);
                  setError(null);
                }}
                disabled={isPending}
                className="py-2 px-3 border border-[#E6DDD0] bg-[#FAF6F0] text-body hover:bg-[#FAF4EC] hover:text-deep text-xs font-medium rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : mentor.isPaired ? (
          <div className="grid grid-cols-2 gap-2">
            {onViewProfile ? (
              <button
                type="button"
                onClick={() => onViewProfile(mentor)}
                className="w-full py-2 px-3 border border-[#E6DDD0] bg-[#FAF6F0] hover:bg-[#FAF4EC] text-deep text-xs font-semibold rounded-xl transition-colors text-center cursor-pointer"
              >
                View Profile
              </button>
            ) : (
              <div />
            )}
            <div className="w-full py-2 px-2 bg-[#FAF4EC] text-deep border border-[#E6DDD0] rounded-xl text-xs font-semibold flex items-center justify-center gap-1 truncate">
              <Check className="w-3.5 h-3.5 text-primary-600 shrink-0" />
              <span className="truncate">Your mentor</span>
            </div>
          </div>
        ) : isSent ? (
          <div className="grid grid-cols-2 gap-2">
            {onViewProfile ? (
              <button
                type="button"
                onClick={() => onViewProfile(mentor)}
                className="w-full py-2 px-3 border border-[#E6DDD0] bg-[#FAF6F0] hover:bg-[#FAF4EC] text-deep text-xs font-semibold rounded-xl transition-colors text-center cursor-pointer"
              >
                View Profile
              </button>
            ) : (
              <div />
            )}
            <div className="w-full py-2 px-2 bg-[#FAF4EC] text-deep border border-[#E6DDD0] rounded-xl text-xs font-semibold flex items-center justify-center gap-1 truncate">
              <Check className="w-3.5 h-3.5 text-primary-600 shrink-0" />
              <span className="truncate">Request sent</span>
            </div>
          </div>
        ) : isAtCapacity ? (
          <div className="grid grid-cols-2 gap-2">
            {onViewProfile ? (
              <button
                type="button"
                onClick={() => onViewProfile(mentor)}
                className="w-full py-2 px-3 border border-[#E6DDD0] bg-[#FAF6F0] hover:bg-[#FAF4EC] text-deep text-xs font-semibold rounded-xl transition-colors text-center cursor-pointer"
              >
                View Profile
              </button>
            ) : (
              <div />
            )}
            <div className="w-full py-2 px-2 bg-[#EFE7DA]/70 text-muted border border-[#E6DDD0] rounded-xl text-xs font-semibold flex items-center justify-center gap-1 cursor-not-allowed">
              <Clock className="w-3.5 h-3.5 text-muted shrink-0" />
              <span>At Capacity</span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {onViewProfile ? (
              <button
                type="button"
                onClick={() => onViewProfile(mentor)}
                className="w-full py-2 px-3 border border-[#E6DDD0] bg-[#FAF6F0] hover:bg-[#FAF4EC] text-deep text-xs font-semibold rounded-xl transition-colors text-center cursor-pointer flex items-center justify-center"
              >
                View Profile
              </button>
            ) : (
              <div />
            )}
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary-600 px-3 py-2 text-center text-xs font-semibold text-white transition-colors hover:bg-primary-700"
            >
              <span>Request Intro</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
