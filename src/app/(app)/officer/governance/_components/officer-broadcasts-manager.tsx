"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Clock,
  GraduationCap,
  Loader2,
  Megaphone,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import {
  createOfficerBroadcast,
  deleteOfficerBroadcast,
  type OfficerBroadcastItem,
} from "@/actions/governance";
import type {
  OfficerBroadcastAudience,
  OfficerBroadcastPriority,
} from "@/lib/models/OfficerBroadcast";

interface OfficerBroadcastsManagerProps {
  initialBroadcasts: OfficerBroadcastItem[];
}

const AUDIENCE_META: Record<
  OfficerBroadcastAudience,
  { label: string; className: string }
> = {
  alumni: {
    label: "Alumni Only",
    className: "bg-amber-50 text-amber-800 border-amber-200/80",
  },
  mentees: {
    label: "Mentees Only",
    className: "bg-blue-50 text-blue-700 border-blue-200/80",
  },
  both: {
    label: "Alumni & Mentees",
    className: "bg-emerald-50 text-emerald-800 border-emerald-200/80",
  },
};

export function OfficerBroadcastsManager({
  initialBroadcasts,
}: OfficerBroadcastsManagerProps) {
  const [broadcasts, setBroadcasts] =
    useState<OfficerBroadcastItem[]>(initialBroadcasts);
  const [audience, setAudience] = useState<OfficerBroadcastAudience>("both");
  const [priority, setPriority] = useState<OfficerBroadcastPriority>("normal");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending) return;

    setIsSending(true);
    setFeedback(null);

    try {
      const res = await createOfficerBroadcast({
        targetAudience: audience,
        title,
        content,
        priority,
      });

      if (res.success && res.broadcast) {
        setBroadcasts((prev) => [res.broadcast!, ...prev]);
        setTitle("");
        setContent("");
        setPriority("normal");
        setFeedback({
          type: "success",
          text: `In-app broadcast "${res.broadcast.title}" published to ${AUDIENCE_META[audience].label}.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: res.error || "Unable to publish institutional broadcast.",
        });
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while publishing broadcast.",
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setFeedback(null);
    try {
      const res = await deleteOfficerBroadcast(id);
      if (res.success) {
        setBroadcasts((prev) => prev.filter((b) => b.id !== id));
        setFeedback({
          type: "success",
          text: "Broadcast removed from recipient dashboards and feeds.",
        });
      } else {
        setFeedback({
          type: "error",
          text: res.error || "Failed to delete broadcast.",
        });
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while removing broadcast.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-xs flex items-center justify-between ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-semibold underline hover:no-underline ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Composer Card */}
      <section className="bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 shadow-xs space-y-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-primary-50 border border-primary-200/80 text-primary-600 flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Publish In-App Institutional Broadcast
              </h2>
              <p className="text-xs text-stone-500">
                Appears directly inside targeted Mentee &amp; Mentor Dashboards and Broadcast feeds (no bulk email sent).
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handlePublish} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Target Audience */}
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-2">
                Target Audience
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: "alumni", label: "Alumni Only", Icon: Award },
                    { key: "mentees", label: "Mentees Only", Icon: GraduationCap },
                    { key: "both", label: "Both", Icon: Users },
                  ] as const
                ).map(({ key, label, Icon }) => {
                  const active = audience === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAudience(key)}
                      className={`px-3 py-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        active
                          ? "bg-stone-900 text-white border-stone-900 shadow-2xs"
                          : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-white"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Priority Level */}
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-2">
                Priority Level
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPriority("normal")}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    priority === "normal"
                      ? "bg-stone-900 text-white border-stone-900 shadow-2xs"
                      : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-white"
                  }`}
                >
                  Standard Update
                </button>
                <button
                  type="button"
                  onClick={() => setPriority("important")}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    priority === "important"
                      ? "bg-amber-600 text-white border-amber-600 shadow-2xs"
                      : "bg-amber-50/70 text-amber-900 border-amber-200 hover:bg-amber-50"
                  }`}
                >
                  Important Notice
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1.5">
              Announcement Title <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              required
              placeholder="e.g. Semester Mentorship Check-In & Portfolio Review Week"
              className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-600/15 focus:border-stone-400"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1.5">
              Announcement Message <span className="text-rose-600">*</span>
            </label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={4}
              maxLength={4000}
              required
              placeholder="Write clear details or instructions for the selected audience..."
              className="w-full bg-stone-50 border border-stone-200 rounded-2xl p-3.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-600/15 focus:border-stone-400 resize-none"
            />
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            <span className="text-[11px] text-stone-400">
              {content.length}/4000 characters
            </span>
            <button
              type="submit"
              disabled={isSending}
              className="px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold shadow-xs inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {isSending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Publishing...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Publish In-App Broadcast</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Broadcast History */}
      <section className="bg-white rounded-3xl border border-stone-200/90 shadow-xs overflow-hidden">
        <div className="px-6 py-4 bg-stone-50/70 border-b border-stone-200/80 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-stone-900">
              Active Institutional Broadcasts
            </h3>
            <p className="text-[11px] text-stone-500">
              Announcements currently visible inside Mentee and Mentor portals
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-white border border-stone-200 text-xs font-semibold text-stone-700">
            {broadcasts.length} published
          </span>
        </div>

        {broadcasts.length === 0 ? (
          <div className="p-10 text-center text-xs text-stone-500">
            No officer broadcasts published yet.
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {broadcasts.map((item) => {
              const badge = AUDIENCE_META[item.targetAudience];
              const isDeleting = deletingId === item.id;
              return (
                <div
                  key={item.id}
                  className="p-5 flex items-start justify-between gap-4 hover:bg-stone-50/60 transition-colors"
                >
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      {item.priority === "important" && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                          Important Notice
                        </span>
                      )}
                      <span className="text-[11px] text-stone-400 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>{new Date(item.createdAt).toLocaleString()}</span>
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-stone-900">
                      {item.title}
                    </h4>
                    <p className="text-xs text-stone-600 whitespace-pre-wrap leading-relaxed">
                      {item.content}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => handleDelete(item.id)}
                    title="Remove broadcast"
                    className="p-2 rounded-xl border border-stone-200 text-stone-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {isDeleting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
