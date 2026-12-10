"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  getOfficerBroadcastsForRecipient,
  markOfficerBroadcastsRead,
  type OfficerBroadcastItem,
} from "@/actions/governance";

export function countUnreadAnnouncements(items: OfficerBroadcastItem[]): number {
  return items.filter((item) => !item.isRead).length;
}

interface OfficerAnnouncementsStripProps {
  initialBroadcasts?: OfficerBroadcastItem[];
  compact?: boolean;
  className?: string;
}

export function OfficerAnnouncementsStrip({
  initialBroadcasts,
  compact = false,
  className = "",
}: OfficerAnnouncementsStripProps) {
  const [broadcasts, setBroadcasts] = useState<OfficerBroadcastItem[]>(
    initialBroadcasts ?? []
  );
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (initialBroadcasts !== undefined) {
      setBroadcasts(initialBroadcasts);
      return;
    }
    let isMounted = true;
    getOfficerBroadcastsForRecipient()
      .then((res) => {
        if (isMounted && res.success) {
          setBroadcasts(res.broadcasts);
        }
      })
      .catch(() => {
        // Non-fatal in-app announcement load
      });
    return () => {
      isMounted = false;
    };
  }, [initialBroadcasts]);

  if (broadcasts.length === 0) {
    return null;
  }

  const unreadCount = countUnreadAnnouncements(broadcasts);
  const visibleItems = expanded ? broadcasts : broadcasts.slice(0, compact ? 2 : 1);

  return (
    <section className={className}>
      <div className="bg-gradient-to-r from-indigo-50/70 via-white to-stone-50 rounded-2xl border border-indigo-200/80 shadow-2xs p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-xl bg-indigo-100 border border-indigo-200 text-indigo-800 flex items-center justify-center shrink-0">
              <Megaphone className="w-3.5 h-3.5" />
            </span>
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-stone-900 flex items-center gap-1.5">
                <span>Official Alumni Office Announcements</span>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-900 border border-indigo-200/80">
                    {unreadCount}
                  </span>
                )}
              </h3>
            </div>
          </div>

          {broadcasts.length > (compact ? 2 : 1) && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="text-xs font-semibold text-indigo-900 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>
                {expanded ? "Show fewer" : `View all (${broadcasts.length})`}
              </span>
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          {visibleItems.map((b) => (
            <div
              key={b.id}
              className="bg-white/95 rounded-xl border border-stone-200/80 px-4 py-3 space-y-1 shadow-2xs"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-stone-900">
                    {b.title}
                  </span>
                  {b.priority === "important" && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                      Important
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-stone-400 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-indigo-700" />
                  <span>
                    {b.authorName} &bull;{" "}
                    {new Date(b.createdAt).toLocaleDateString()}
                  </span>
                </span>
              </div>
              <p className="text-xs text-stone-600 whitespace-pre-wrap leading-relaxed">
                {b.content}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

interface OfficerAnnouncementsPanelProps {
  initialBroadcasts?: OfficerBroadcastItem[];
  compact?: boolean;
  onBroadcastsChange?: (items: OfficerBroadcastItem[]) => void;
}

export function OfficerAnnouncementsPanel({
  initialBroadcasts,
  compact = false,
  onBroadcastsChange,
}: OfficerAnnouncementsPanelProps) {
  const [broadcasts, setBroadcasts] = useState<OfficerBroadcastItem[]>(
    initialBroadcasts ?? []
  );
  const [isLoading, setIsLoading] = useState(initialBroadcasts === undefined);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const autoMarkedIdsRef = useRef<Set<string>>(new Set());
  const latestBroadcastsRef = useRef<OfficerBroadcastItem[]>(broadcasts);
  const isMountedRef = useRef(true);

  useEffect(() => {
    latestBroadcastsRef.current = broadcasts;
  }, [broadcasts]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      const res = await getOfficerBroadcastsForRecipient();
      if (res.success) {
        setBroadcasts(res.broadcasts);
        onBroadcastsChange?.(res.broadcasts);
      }
    } catch {
      // Non-fatal announcement refresh
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (initialBroadcasts !== undefined) {
      setBroadcasts(initialBroadcasts);
      setIsLoading(false);
      return;
    }
    let isMounted = true;
    setIsLoading(true);
    getOfficerBroadcastsForRecipient()
      .then((res) => {
        if (isMounted && res.success) {
          setBroadcasts(res.broadcasts);
          onBroadcastsChange?.(res.broadcasts);
        }
      })
      .catch(() => {
        // Non-fatal announcement load
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [initialBroadcasts, onBroadcastsChange]);

  // Automatically mark unread announcements as read once the recipient opens
  // the dedicated Office Announcements tab or modal so unread badges clear.
  useEffect(() => {
    if (isLoading) return;
    const unreadIds = broadcasts
      .filter((b) => !b.isRead && !autoMarkedIdsRef.current.has(b.id))
      .map((b) => b.id);

    if (unreadIds.length === 0) return;
    for (const id of unreadIds) {
      autoMarkedIdsRef.current.add(id);
    }

    markOfficerBroadcastsRead(unreadIds)
      .then((res) => {
        if (!res.success) {
          for (const id of unreadIds) {
            autoMarkedIdsRef.current.delete(id);
          }
          return;
        }
        if (!isMountedRef.current) return;
        const readSet = new Set(unreadIds);
        const updated = latestBroadcastsRef.current.map((item) =>
          readSet.has(item.id) ? { ...item, isRead: true } : item
        );
        setBroadcasts(updated);
        onBroadcastsChange?.(updated);
      })
      .catch(() => {
        for (const id of unreadIds) {
          autoMarkedIdsRef.current.delete(id);
        }
      });
  }, [broadcasts, isLoading, onBroadcastsChange]);

  return (
    <div
      className={
        compact
          ? "space-y-4"
          : "flex-1 flex flex-col bg-white overflow-hidden h-full"
      }
    >
      {/* Dedicated Header */}
      <div
        className={
          compact
            ? "flex items-center justify-between gap-3 flex-wrap"
            : "p-4 sm:p-5 border-b border-stone-200/80 bg-white flex items-center justify-between gap-4"
        }
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0 shadow-2xs">
            <Megaphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-stone-900 truncate">
                Alumni Office Announcements
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200 shrink-0">
                Official Notice Feed
              </span>
            </div>
            <p className="text-xs text-stone-500 truncate mt-0.5">
              Institutional announcements sent directly by the Alumni Relations Office.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="px-3 py-1.5 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
          />
          <span>Refresh</span>
        </button>
      </div>

      {/* Announcements List */}
      <div
        className={
          compact
            ? "space-y-3"
            : "flex-1 overflow-y-auto p-4 sm:p-6 space-y-3.5 bg-stone-50/50"
        }
      >
        {isLoading ? (
          <div className="py-12 flex flex-col items-center justify-center text-stone-400 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
            <span className="text-xs">Loading Alumni Office announcements...</span>
          </div>
        ) : broadcasts.length === 0 ? (
          <div className="p-10 text-center bg-white rounded-3xl border border-stone-200/80 shadow-2xs space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center mx-auto">
              <Megaphone className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-stone-900">
              No announcements right now
            </h3>
            <p className="text-xs text-stone-500 max-w-sm mx-auto leading-relaxed">
              When the Alumni Relations Officer posts an institutional announcement for you, it will appear here separately from mentorship chats.
            </p>
          </div>
        ) : (
          broadcasts.map((b) => (
            <article
              key={b.id}
              className={`bg-white rounded-2xl border p-4 sm:p-5 shadow-2xs space-y-2 ${
                b.priority === "important"
                  ? "border-rose-200/90 bg-gradient-to-r from-rose-50/35 to-white"
                  : "border-stone-200/90"
              }`}
            >
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xs sm:text-sm font-bold text-stone-900">
                    {b.title}
                  </h4>
                  {b.priority === "important" && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                      Important
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-stone-400 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                  <span>
                    {b.authorName} &bull;{" "}
                    {new Date(b.createdAt).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </span>
              </div>
              <p className="text-xs sm:text-sm text-stone-700 whitespace-pre-wrap leading-relaxed">
                {b.content}
              </p>
            </article>
          ))
        )}
      </div>
    </div>
  );
}

interface OfficerAnnouncementsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialBroadcasts?: OfficerBroadcastItem[];
  onBroadcastsChange?: (items: OfficerBroadcastItem[]) => void;
}

export function OfficerAnnouncementsModal({
  isOpen,
  onClose,
  initialBroadcasts,
  onBroadcastsChange,
}: OfficerAnnouncementsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "unset";
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div
        className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-2xl bg-stone-50 rounded-3xl border border-stone-200 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-6 py-4 bg-white border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center">
              <Megaphone className="w-4 h-4" />
            </span>
            <h2 className="text-sm font-bold text-stone-900">
              Alumni Office Announcements
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
            aria-label="Close announcements modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto">
          <OfficerAnnouncementsPanel
            compact
            initialBroadcasts={initialBroadcasts}
            onBroadcastsChange={onBroadcastsChange}
          />
        </div>
      </div>
    </div>
  );
}

// Tracks "Remind me later" snoozes for the current browser page load only,
// so reloading or visiting the website again re-displays unread announcements.
const snoozedAnnouncementKeys = new Set<string>();
// Guards against stale Router Cache payloads within the active SPA session after "Mark as read".
const markedReadAnnouncementKeys = new Set<string>();

function filterVisibleUnreadAnnouncements(
  recipientId: string,
  items: OfficerBroadcastItem[]
): OfficerBroadcastItem[] {
  return items.filter(
    (item) =>
      !item.isRead &&
      !snoozedAnnouncementKeys.has(`${recipientId}:${item.id}`) &&
      !markedReadAnnouncementKeys.has(`${recipientId}:${item.id}`)
  );
}

interface OfficerAnnouncementPopupProps {
  recipientId: string;
  initialUnreadBroadcasts: OfficerBroadcastItem[];
}

export function OfficerAnnouncementPopup({
  recipientId,
  initialUnreadBroadcasts,
}: OfficerAnnouncementPopupProps) {
  const [unreadItems, setUnreadItems] = useState<OfficerBroadcastItem[]>(() =>
    filterVisibleUnreadAnnouncements(recipientId, initialUnreadBroadcasts)
  );
  const [isMarkingRead, setIsMarkingRead] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setUnreadItems(
      filterVisibleUnreadAnnouncements(recipientId, initialUnreadBroadcasts)
    );
  }, [initialUnreadBroadcasts, recipientId]);

  useEffect(() => {
    if (unreadItems.length === 0) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "unset";
    };
  }, [unreadItems.length]);

  if (unreadItems.length === 0) {
    return null;
  }

  const handleRemindLater = () => {
    if (isMarkingRead) return;
    for (const item of unreadItems) {
      snoozedAnnouncementKeys.add(`${recipientId}:${item.id}`);
    }
    setUnreadItems([]);
  };

  const handleMarkAsRead = async () => {
    if (isMarkingRead) return;
    setIsMarkingRead(true);
    setErrorMsg(null);
    const ids = unreadItems.map((item) => item.id);

    try {
      const res = await markOfficerBroadcastsRead(ids);
      if (res.success) {
        for (const id of ids) {
          markedReadAnnouncementKeys.add(`${recipientId}:${id}`);
        }
        setUnreadItems([]);
      } else {
        setErrorMsg(res.error || "Unable to mark announcement as read.");
      }
    } catch {
      setErrorMsg("Network error saving announcement read status.");
    } finally {
      setIsMarkingRead(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dashboard-announcement-title"
    >
      <div
        className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs"
        onClick={handleRemindLater}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-xl bg-white rounded-3xl border border-stone-200 shadow-2xl overflow-hidden flex flex-col max-h-[86vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-indigo-50 via-white to-stone-50 border-b border-stone-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-indigo-100 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="dashboard-announcement-title"
                  className="text-sm sm:text-base font-bold text-stone-900"
                >
                  {unreadItems.length === 1
                    ? "New Announcement from Alumni Office"
                    : `${unreadItems.length} New Announcements from Alumni Office`}
                </h2>
              </div>
              <p className="text-[11px] text-stone-500">
                Please review this official update from your institution.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRemindLater}
            disabled={isMarkingRead}
            className="p-1.5 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer shrink-0"
            aria-label="Remind me later"
            title="Remind me later"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Announcements Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-3 bg-stone-50/60">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {unreadItems.map((b) => (
            <article
              key={b.id}
              className={`bg-white rounded-2xl border p-4 sm:p-5 shadow-2xs space-y-2 ${
                b.priority === "important"
                  ? "border-rose-200/90 bg-gradient-to-r from-rose-50/35 to-white"
                  : "border-stone-200/90"
              }`}
            >
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-stone-900">
                    {b.title}
                  </h3>
                  {b.priority === "important" && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                      Important
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-stone-400 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                  <span>
                    {b.authorName} &bull;{" "}
                    {new Date(b.createdAt).toLocaleDateString()}
                  </span>
                </span>
              </div>
              <p className="text-xs sm:text-sm text-stone-700 whitespace-pre-wrap leading-relaxed">
                {b.content}
              </p>
            </article>
          ))}
        </div>

        {/* Action Footer: Remind me later + Mark as read */}
        <div className="px-6 py-4 bg-white border-t border-stone-200 flex items-center justify-end gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={handleRemindLater}
            disabled={isMarkingRead}
            className="px-4 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-stone-500" />
            <span>Remind me later</span>
          </button>

          <button
            type="button"
            onClick={handleMarkAsRead}
            disabled={isMarkingRead}
            className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 shadow-xs cursor-pointer"
          >
            {isMarkingRead ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Mark as read</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
