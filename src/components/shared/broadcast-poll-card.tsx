"use client";

import React, { useState } from "react";
import {
  Circle,
  Users,
  Lock,
  Trash2,
  Loader2,
  Check,
} from "lucide-react";
import {
  PollItem,
  votePollAction,
  closePollAction,
  deleteBroadcastAction,
} from "@/actions/broadcast";
import { PollVotersModal } from "./poll-voters-modal";

export interface BroadcastPollCardProps {
  broadcastId: string;
  poll: PollItem;
  isMentor: boolean;
  onPollUpdated?: (poll: PollItem) => void;
  onBroadcastDeleted?: (broadcastId: string) => void;
}

export function BroadcastPollCard({
  broadcastId,
  poll,
  isMentor,
  onPollUpdated,
  onBroadcastDeleted,
}: BroadcastPollCardProps) {
  const [isVoting, setIsVoting] = useState<string | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showVotersModal, setShowVotersModal] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isClosed = Boolean(poll.isClosed);
  const totalVotes = poll.totalVotes || 0;
  const allowMultiple = Boolean(poll.allowMultipleAnswers);

  const handleVote = async (optionId: string) => {
    if (isMentor || isClosed || isVoting) return;
    setActionError(null);
    setIsVoting(optionId);

    try {
      const res = await votePollAction(broadcastId, optionId);
      if (!res.success || !res.poll) {
        setActionError(res.error || "Failed to record vote.");
      } else {
        onPollUpdated?.(res.poll);
      }
    } catch {
      setActionError("Network error while submitting vote.");
    } finally {
      setIsVoting(null);
    }
  };

  const handleClosePoll = async () => {
    if (!isMentor || isClosed || isClosing) return;
    if (!window.confirm("Are you sure you want to end voting for this poll? No further votes will be allowed.")) {
      return;
    }
    setIsClosing(true);
    setActionError(null);

    try {
      const res = await closePollAction(broadcastId);
      if (!res.success) {
        setActionError(res.error || "Failed to close poll.");
      } else {
        onPollUpdated?.({ ...poll, isClosed: true });
      }
    } catch {
      setActionError("Network error closing poll.");
    } finally {
      setIsClosing(false);
    }
  };

  const handleDeleteBroadcast = async () => {
    if (!isMentor || isDeleting) return;
    if (!window.confirm("Delete this broadcast and its poll? This cannot be undone.")) {
      return;
    }
    setIsDeleting(true);
    setActionError(null);

    try {
      const res = await deleteBroadcastAction(broadcastId);
      if (!res.success) {
        setActionError(res.error || "Failed to delete broadcast.");
        setIsDeleting(false);
      } else {
        onBroadcastDeleted?.(broadcastId);
      }
    } catch {
      setActionError("Network error deleting broadcast.");
      setIsDeleting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-stone-200/90 shadow-2xs overflow-hidden transition-all">
      {/* Poll Header */}
      <div className="p-4 sm:p-5 border-b border-stone-100 space-y-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-primary-700">
            Cohort poll
          </span>

          <div className="flex items-center gap-2">
            {isClosed ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-[#FAF6F0] text-muted border border-[#E6DDD0]">
                <Lock className="w-3 h-3" />
                <span>Closed</span>
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-[#FAF4EC] text-primary-700 border border-[#E6DDD0]">
                Open
              </span>
            )}
          </div>
        </div>

        {/* Question */}
        <h4 className="text-sm sm:text-base font-bold font-serif text-stone-900 leading-snug">
          {poll.question}
        </h4>

        <div className="flex items-center gap-2 text-[11px] text-stone-500 flex-wrap">
          <span>{allowMultiple ? "Select one or more options" : "Select one option"}</span>
          <span>&bull;</span>
          <span>
            {totalVotes} {totalVotes === 1 ? "response" : "responses"}
          </span>
          {isClosed && (
            <>
              <span>&bull;</span>
              <span className="text-stone-400 italic">Final results locked</span>
            </>
          )}
        </div>
      </div>

      {/* Options Stack (WhatsApp Style Progress Fill) */}
      <div className="p-4 sm:p-5 space-y-2.5">
        {poll.options.map((option) => {
          const isSelected = option.hasVoted;
          const pct = option.votePercentage || 0;
          const isThisVoting = isVoting === option.id;

          return (
            <button
              key={option.id}
              type="button"
              onClick={() => handleVote(option.id)}
              disabled={isMentor || isClosed || Boolean(isVoting)}
              className={`relative w-full text-left rounded-xl p-3 border transition-all overflow-hidden flex items-center justify-between gap-3 group ${
                isSelected
                  ? "border-amber-400/90 ring-2 ring-amber-400/20 bg-amber-50/20"
                  : "border-stone-200 hover:border-stone-300 bg-white"
              } ${
                isMentor || isClosed
                  ? "cursor-default"
                  : "cursor-pointer hover:shadow-xs active:scale-[0.99]"
              }`}
            >
              {/* WhatsApp Animated Progress Fill Bar */}
              <div
                className={`absolute top-0 bottom-0 left-0 transition-all duration-500 rounded-l-xl ${
                  isSelected ? "bg-amber-100/70" : "bg-stone-100/80"
                }`}
                style={{ width: `${pct}%` }}
              />

              {/* Option Text and Check/Radio indicator */}
              <div className="relative z-10 flex items-center gap-2.5 min-w-0 flex-1">
                <div className="shrink-0">
                  {isThisVoting ? (
                    <Loader2 className="w-4 h-4 text-amber-600 animate-spin" />
                  ) : isSelected ? (
                    <div className="w-5 h-5 rounded-full bg-amber-600 text-white flex items-center justify-center shadow-xs">
                      <Check className="w-3 h-3 stroke-[3]" />
                    </div>
                  ) : allowMultiple ? (
                    <div className="w-4.5 h-4.5 rounded-md border-2 border-stone-300 group-hover:border-stone-400 bg-white transition-colors" />
                  ) : (
                    <Circle className="w-4.5 h-4.5 text-stone-300 group-hover:text-stone-400 transition-colors" />
                  )}
                </div>
                <span
                  className={`text-xs sm:text-sm font-medium truncate ${
                    isSelected ? "text-stone-950 font-bold" : "text-stone-800"
                  }`}
                >
                  {option.text}
                </span>
              </div>

              {/* Vote Count & Percentage Badge */}
              <div className="relative z-10 shrink-0 flex items-center gap-2">
                <span className="text-[11px] text-stone-500 font-mono">
                  {option.voteCount}
                </span>
                <span
                  className={`text-xs font-mono font-bold px-2 py-0.5 rounded-md border ${
                    isSelected
                      ? "bg-amber-600 text-white border-amber-600"
                      : "bg-white text-stone-700 border-stone-200"
                  }`}
                >
                  {pct}%
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Action Error if any */}
      {actionError && (
        <div className="px-4 pb-3 text-xs text-rose-600 font-medium">
          {actionError}
        </div>
      )}

      {/* Poll Footer Controls */}
      <div className="px-4 py-3 bg-stone-50/80 border-t border-stone-100 flex items-center justify-between gap-3 text-xs">
        {/* Left: Voter stats or mentor View Votes trigger */}
        <div>
          {isMentor ? (
            <button
              type="button"
              onClick={() => setShowVotersModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 hover:bg-white text-stone-700 font-semibold transition-colors shadow-2xs cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-amber-600" />
              <span>View Votes ({totalVotes})</span>
            </button>
          ) : (
            <span className="text-stone-500 text-[11px]">
              {poll.userVotedOptionIds.length > 0 ? (
                <span className="inline-flex items-center gap-1 text-primary-700 font-medium">
                  <Check className="w-3.5 h-3.5" />
                  <span>Vote recorded</span>
                </span>
              ) : (
                <span>Tap any option to vote</span>
              )}
            </span>
          )}
        </div>

        {/* Right: Mentor Close/Delete Actions */}
        {isMentor && (
          <div className="flex items-center gap-2">
            {!isClosed && (
              <button
                type="button"
                onClick={handleClosePoll}
                disabled={isClosing}
                className="px-2.5 py-1.5 rounded-lg border border-stone-200 hover:bg-white text-stone-600 hover:text-stone-900 font-medium transition-colors text-[11px] cursor-pointer disabled:opacity-50"
              >
                {isClosing ? "Closing..." : "Close Poll"}
              </button>
            )}
            <button
              type="button"
              onClick={handleDeleteBroadcast}
              disabled={isDeleting}
              className="p-1.5 rounded-lg border border-transparent hover:border-rose-200 hover:bg-rose-50 text-stone-400 hover:text-rose-600 transition-colors cursor-pointer disabled:opacity-50"
              title="Delete broadcast"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Voter Details Modal */}
      {showVotersModal && (
        <PollVotersModal
          isOpen={showVotersModal}
          onClose={() => setShowVotersModal(false)}
          poll={poll}
          question={poll.question}
        />
      )}
    </div>
  );
}
