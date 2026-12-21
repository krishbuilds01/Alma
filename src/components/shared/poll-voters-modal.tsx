"use client";

import React, { useEffect } from "react";
import Image from "next/image";
import { X, Clock } from "lucide-react";
import { PollItem } from "@/actions/broadcast";

export interface PollVotersModalProps {
  isOpen: boolean;
  onClose: () => void;
  poll: PollItem;
  question: string;
}

export function PollVotersModal({ isOpen, onClose, poll, question }: PollVotersModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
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
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const votersByOption = poll.votersByOption || {};

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="bg-white rounded-3xl border border-stone-200/90 shadow-2xl max-w-lg w-full overflow-hidden animate-scaleIn transition-all flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-6 pb-4 border-b border-[#E6DDD0]">
          <div className="min-w-0 pr-4">
            <span className="text-xs font-medium text-primary-700 block">
              Poll results
            </span>
            <h2 className="text-lg font-medium font-serif text-deep leading-snug truncate mt-0.5">
              {question}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full border border-[#E6DDD0] hover:bg-[#FAF6F0] flex items-center justify-center text-muted hover:text-deep transition-colors cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="px-6 py-4 space-y-5 overflow-y-auto flex-1">
          <div className="p-3 bg-stone-50 rounded-2xl border border-stone-200/80 flex items-center justify-between text-xs">
            <span className="text-stone-600 font-medium">Total Responses:</span>
            <span className="font-bold text-stone-900 font-mono text-sm">
              {poll.totalVotes} {poll.totalVotes === 1 ? "student" : "students"}
            </span>
          </div>

          <div className="space-y-4">
            {poll.options.map((opt) => {
              const voters = votersByOption[opt.id] || [];
              const hasVoters = voters.length > 0;

              return (
                <div key={opt.id} className="rounded-2xl border border-stone-200 overflow-hidden bg-stone-50/40">
                  {/* Option Heading Strip */}
                  <div className="px-4 py-2.5 bg-white border-b border-stone-200 flex items-center justify-between">
                    <span className="text-xs font-semibold text-deep truncate pr-2">
                      {opt.text}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono font-bold text-amber-700 bg-amber-50 border border-amber-200/70 px-2 py-0.5 rounded-lg">
                        {opt.votePercentage}%
                      </span>
                      <span className="text-[11px] text-stone-500">
                        ({opt.voteCount} {opt.voteCount === 1 ? "vote" : "votes"})
                      </span>
                    </div>
                  </div>

                  {/* Voters List for this Option */}
                  <div className="p-3">
                    {!hasVoters ? (
                      <p className="text-xs text-stone-400 italic py-1 px-1">No mentees selected this option yet.</p>
                    ) : (
                      <div className="divide-y divide-stone-100">
                        {voters.map((voter) => (
                          <div key={voter.studentId} className="py-2 px-1 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-full bg-stone-200 overflow-hidden shrink-0 border border-stone-300/80 flex items-center justify-center text-[10px] font-bold text-stone-700">
                                {voter.avatarUrl ? (
                                  <Image
                                    src={voter.avatarUrl}
                                    alt={voter.name}
                                    width={28}
                                    height={28}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  voter.name.slice(0, 2).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-stone-900 truncate">{voter.name}</p>
                                <p className="text-[10px] text-stone-500 truncate">{voter.major || "Undergraduate"}</p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 text-[10px] text-stone-400 font-mono shrink-0">
                              <Clock className="w-3 h-3" />
                              <span>{new Date(voter.votedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-stone-100 bg-stone-50/60 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
