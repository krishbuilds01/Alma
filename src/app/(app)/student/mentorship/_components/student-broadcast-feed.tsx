"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import {
  Volume2,
  Lock,
  Loader2,
  Megaphone,
  Radio,
} from "lucide-react";
import {
  fetchBroadcastsAction,
  BroadcastItem,
  PollItem,
} from "@/actions/broadcast";
import { getPusherClient } from "@/lib/pusher-client";
import { BroadcastPollCard } from "@/components/shared/broadcast-poll-card";
import { areBroadcastListsEqual } from "@/lib/utils/realtime-sync";

export interface StudentBroadcastFeedProps {
  mentorId: string;
  mentorName: string;
}

export function StudentBroadcastFeed({ mentorId, mentorName }: StudentBroadcastFeedProps) {
  const [broadcasts, setBroadcasts] = useState<BroadcastItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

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
      .catch((err) => console.error("Error loading broadcasts:", err))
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

  return (
    <div className="bg-white rounded-3xl border border-stone-200/90 shadow-2xs overflow-hidden flex flex-col">
      {/* Feed Header */}
      <div className="p-4 sm:p-5 border-b border-stone-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0 shadow-2xs">
            <Volume2 className="w-5 h-5 text-amber-700" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-stone-900 leading-snug">
                Mentor Announcements &amp; Polls
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-amber-50 text-amber-800 border border-amber-200/70">
                Broadcast Stream
              </span>
            </div>
            <p className="text-xs text-stone-500 mt-0.5">
              Official group updates and interactive polls published by {mentorName}.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-stone-50 border border-stone-200 text-[11px] text-stone-600 font-medium">
          <Radio className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
          <span className="hidden sm:inline">Live Sync</span>
        </div>
      </div>

      {/* Broadcast Feed Timeline */}
      <div className="p-4 sm:p-6 space-y-4 bg-stone-50/50 min-h-[350px]">
        {isLoading ? (
          <div className="h-64 flex flex-col items-center justify-center text-stone-400 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
            <span className="text-xs">Loading mentor announcements &amp; polls...</span>
          </div>
        ) : broadcasts.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center p-6 bg-white rounded-3xl border border-stone-200/80 shadow-2xs space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <Megaphone className="w-6 h-6 text-amber-600" />
            </div>
            <h4 className="text-sm font-bold text-stone-900">No broadcasts published yet</h4>
            <p className="text-xs text-stone-500 max-w-sm">
              When {mentorName} posts group announcements or launches an interactive poll, it will appear here in real time.
            </p>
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
                  isMentor={false}
                  onPollUpdated={(updatedPoll) => {
                    setBroadcasts((prev) =>
                      prev.map((item) => (item.id === b.id ? { ...item, poll: updatedPoll } : item))
                    );
                  }}
                />
              )}
            </div>
          ))
        )}
      </div>

      {/* Locked Bottom Indicator (Strictly No Message Input For Students) */}
      <div className="p-4 bg-stone-50 border-t border-stone-200/90 flex items-center justify-center text-center">
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-stone-200 shadow-2xs text-stone-500 text-xs">
          <Lock className="w-3.5 h-3.5 text-stone-400" />
          <span>
            <strong>Broadcast Channel:</strong> Only your mentor can post announcements. Vote in active polls above.
          </span>
        </div>
      </div>
    </div>
  );
}
