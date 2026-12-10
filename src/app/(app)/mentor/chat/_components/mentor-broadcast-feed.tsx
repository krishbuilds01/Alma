"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Image from "next/image";
import {
  Volume2,
  BarChart2,
  Send,
  Loader2,
  Trash2,
  AlertCircle,
  Megaphone,
} from "lucide-react";
import {
  fetchBroadcastsAction,
  createBroadcastAction,
  deleteBroadcastAction,
  BroadcastItem,
  PollItem,
} from "@/actions/broadcast";
import { getPusherClient } from "@/lib/pusher-client";
import { CreatePollModal } from "@/components/shared/create-poll-modal";
import { BroadcastPollCard } from "@/components/shared/broadcast-poll-card";
import { areBroadcastListsEqual } from "@/lib/utils/realtime-sync";

export interface MentorBroadcastFeedProps {
  mentorId: string;
  activeMenteesCount: number;
}

export function MentorBroadcastFeed({ mentorId, activeMenteesCount }: MentorBroadcastFeedProps) {
  const [broadcasts, setBroadcasts] = useState<BroadcastItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [announcementText, setAnnouncementText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const feedBottomRef = useRef<HTMLDivElement | null>(null);

  // Initial load
  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);

    fetchBroadcastsAction(mentorId)
      .then((res) => {
        if (isMounted && res.success && res.broadcasts) {
          setBroadcasts(res.broadcasts);
        }
      })
      .catch((err) => console.error("Error fetching broadcasts:", err))
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [mentorId]);

  // Real-time Pusher WebSockets subscription
  useEffect(() => {
    const channelName = `mentor-broadcast-${mentorId}`;
    const pusher = getPusherClient();
    if (!pusher) return;

    const channel = pusher.subscribe(channelName);

    channel.bind("new-broadcast", (incoming: BroadcastItem) => {
      setBroadcasts((prev) => {
        if (prev.some((b) => b.id === incoming.id)) return prev;
        return [incoming, ...prev];
      });
    });

    channel.bind("poll-updated", (payload: { broadcastId: string; poll: PollItem }) => {
      setBroadcasts((prev) =>
        prev.map((b) => (b.id === payload.broadcastId ? { ...b, poll: payload.poll } : b))
      );
    });

    channel.bind("poll-closed", (payload: { broadcastId: string }) => {
      setBroadcasts((prev) =>
        prev.map((b) =>
          b.id === payload.broadcastId && b.poll ? { ...b, poll: { ...b.poll, isClosed: true } } : b
        )
      );
    });

    channel.bind("broadcast-deleted", (payload: { broadcastId: string }) => {
      setBroadcasts((prev) => prev.filter((b) => b.id !== payload.broadcastId));
    });

    return () => {
      channel.unbind_all();
      pusher.unsubscribe(channelName);
    };
  }, [mentorId]);

  // Periodic polling fallback (every 10s)
  useEffect(() => {
    let isMounted = true;
    const interval = setInterval(() => {
      fetchBroadcastsAction(mentorId)
        .then((res) => {
          if (isMounted && res.success && res.broadcasts) {
            const incoming = res.broadcasts;
            setBroadcasts((prev) => (areBroadcastListsEqual(prev, incoming) ? prev : incoming));
          }
        })
        .catch(() => {});
    }, 10000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [mentorId]);

  const handleClosePollModal = useCallback(() => {
    setShowPollModal(false);
  }, []);

  const handlePollCreated = useCallback((newBroadcast: BroadcastItem) => {
    setBroadcasts((prev) => [newBroadcast, ...prev.filter((b) => b.id !== newBroadcast.id)]);
  }, []);

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = announcementText.trim();
    if (!trimmed || isSending) return;

    setIsSending(true);
    setActionError(null);

    try {
      const res = await createBroadcastAction({ content: trimmed });
      if (!res.success || !res.broadcast) {
        setActionError(res.error || "Failed to publish announcement.");
      } else {
        setAnnouncementText("");
        setBroadcasts((prev) => [res.broadcast!, ...prev.filter((b) => b.id !== res.broadcast!.id)]);
      }
    } catch {
      setActionError("Network error while publishing announcement.");
    } finally {
      setIsSending(false);
    }
  };

  const handleDeleteBroadcast = async (broadcastId: string) => {
    if (!window.confirm("Are you sure you want to delete this broadcast?")) return;
    try {
      const res = await deleteBroadcastAction(broadcastId);
      if (res.success) {
        setBroadcasts((prev) => prev.filter((b) => b.id !== broadcastId));
      } else {
        alert(res.error || "Failed to delete broadcast.");
      }
    } catch {
      alert("Network error deleting broadcast.");
    }
  };

  return (
    <div className="flex-1 flex flex-col bg-white overflow-hidden h-full">
      {/* Broadcast Header */}
      <div className="p-4 sm:p-5 border-b border-stone-200/80 bg-white flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0 shadow-2xs">
            <Volume2 className="w-5 h-5 text-amber-700" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-stone-900 truncate">
                All Mentees Broadcast Channel
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                1-Way Announcements
              </span>
            </div>
            <p className="text-xs text-stone-500 truncate mt-0.5">
              Messages and polls published here reach all your {activeMenteesCount} active {activeMenteesCount === 1 ? "mentee" : "mentees"} simultaneously.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPollModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold shadow-2xs transition-all cursor-pointer"
          >
            <BarChart2 className="w-4 h-4 text-amber-700" />
            <span>Create Poll</span>
          </button>
        </div>
      </div>

      {/* Broadcast Feed Timeline */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-stone-50/50">
        {activeMenteesCount === 0 && (
          <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">You currently have 0 active mentees</p>
              <p className="text-amber-800/90 mt-0.5">
                When students are accepted into your mentorship, they will automatically gain access to this broadcast stream.
              </p>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="h-64 flex flex-col items-center justify-center text-stone-400 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
            <span className="text-xs">Loading broadcasts &amp; active polls...</span>
          </div>
        ) : broadcasts.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center p-6 bg-white rounded-3xl border border-stone-200/80 shadow-2xs space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
              <Megaphone className="w-6 h-6 text-amber-600" />
            </div>
            <div className="max-w-sm space-y-1">
              <h3 className="text-sm font-bold text-stone-900">No broadcasts published yet</h3>
              <p className="text-xs text-stone-500 leading-relaxed">
                Use the input below to share updates, workshop resources, or create an interactive poll for your mentees.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPollModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <BarChart2 className="w-4 h-4" />
              <span>Launch First Poll</span>
            </button>
          </div>
        ) : (
          broadcasts.map((b) => (
            <div
              key={b.id}
              className="bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 shadow-2xs space-y-3"
            >
              {/* Broadcast Item Header */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-stone-100 border border-stone-200 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-stone-700">
                    {b.mentorAvatarUrl ? (
                      <Image
                        src={b.mentorAvatarUrl}
                        alt={b.mentorName}
                        width={32}
                        height={32}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      b.mentorName.slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                      <span>{b.mentorName}</span>
                      <span className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200/70 px-1.5 py-0.2 rounded font-mono font-medium">
                        Mentor
                      </span>
                    </p>
                    <p className="text-[10px] text-stone-400 font-mono">
                      {new Date(b.createdAt).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                </div>

                {!b.poll && (
                  <button
                    type="button"
                    onClick={() => handleDeleteBroadcast(b.id)}
                    className="p-1.5 rounded-lg border border-transparent hover:border-rose-200 hover:bg-rose-50 text-stone-400 hover:text-rose-600 transition-colors cursor-pointer"
                    title="Delete announcement"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Text Announcement */}
              {b.content && (
                <p className="text-xs sm:text-sm text-stone-800 whitespace-pre-wrap leading-relaxed">
                  {b.content}
                </p>
              )}

              {/* Embedded Poll Card */}
              {b.poll && (
                <BroadcastPollCard
                  broadcastId={b.id}
                  poll={b.poll}
                  isMentor={true}
                  onPollUpdated={(updatedPoll) => {
                    setBroadcasts((prev) =>
                      prev.map((item) => (item.id === b.id ? { ...item, poll: updatedPoll } : item))
                    );
                  }}
                  onBroadcastDeleted={(deletedId) => {
                    setBroadcasts((prev) => prev.filter((item) => item.id !== deletedId));
                  }}
                />
              )}
            </div>
          ))
        )}
        <div ref={feedBottomRef} />
      </div>

      {/* Composer Input Bar */}
      <form onSubmit={handleSendAnnouncement} className="p-3.5 sm:p-4 bg-white border-t border-stone-200 space-y-2">
        {actionError && (
          <p className="text-xs text-rose-600 font-medium px-1">{actionError}</p>
        )}
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={announcementText}
            onChange={(e) => setAnnouncementText(e.target.value)}
            disabled={isSending}
            placeholder="Broadcast an announcement to all active mentees..."
            className="flex-1 px-4 py-2.5 rounded-xl border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all disabled:bg-stone-50"
          />
          <button
            type="button"
            onClick={() => setShowPollModal(true)}
            disabled={isSending}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold transition-colors shrink-0 cursor-pointer"
            title="Create and attach a poll"
          >
            <BarChart2 className="w-4 h-4 text-amber-600" />
            <span className="hidden sm:inline">Poll</span>
          </button>
          <button
            type="submit"
            disabled={isSending || !announcementText.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-xs hover:shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0 cursor-pointer"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Broadcast</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Create Poll Modal */}
      {showPollModal && (
        <CreatePollModal
          isOpen={showPollModal}
          onClose={handleClosePollModal}
          onSuccess={handlePollCreated}
        />
      )}
    </div>
  );
}
