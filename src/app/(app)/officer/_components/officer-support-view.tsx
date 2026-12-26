"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  LifeBuoy,
  MessageSquarePlus,
  Send,
  X,
} from "lucide-react";
import { getPusherClient } from "@/lib/pusher-client";
import {
  createOfficerSupportTicket,
  getOfficerTicketMessages,
  sendOfficerSupportMessage,
  type SerializedSupportMessage,
  type SerializedSupportTicket,
} from "@/actions/admin-support";
import type { SupportTicketCategory, SupportTicketPriority } from "@/lib/models";

interface OfficerSupportViewProps {
  initialTickets: SerializedSupportTicket[];
  initialActiveTicketId: string | null;
  initialMessages: SerializedSupportMessage[];
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getStatusBadge(status: SerializedSupportTicket["status"]) {
  if (status === "resolved") {
    return { label: "Resolved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  }
  if (status === "in_progress") {
    return { label: "In progress", cls: "bg-[#ffedd5] text-[#d96b0b] border-[#fed7aa]" };
  }
  return { label: "Open", cls: "bg-amber-50 text-amber-800 border-amber-200" };
}

export function OfficerSupportView({
  initialTickets,
  initialActiveTicketId,
  initialMessages,
}: OfficerSupportViewProps) {
  const router = useRouter();
  const [tickets, setTickets] = useState<SerializedSupportTicket[]>(initialTickets);
  const [activeTicketId, setActiveTicketId] = useState<string | null>(initialActiveTicketId);
  const [messages, setMessages] = useState<SerializedSupportMessage[]>(initialMessages);
  const [showNewForm, setShowNewForm] = useState(initialTickets.length === 0);

  // New ticket form state
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<SupportTicketCategory>("bug");
  const [priority, setPriority] = useState<SupportTicketPriority>("normal");
  const [initialMessage, setInitialMessage] = useState("");
  const [creating, setCreating] = useState(false);

  // Active thread reply state
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  // Guards against async completions for a ticket that is no longer open.
  const activeTicketIdRef = useRef<string | null>(initialActiveTicketId);
  const threadSeqRef = useRef(0);

  const activeTicket = useMemo(
    () => tickets.find((t) => t.id === activeTicketId) || null,
    [tickets, activeTicketId]
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeTicketId]);

  useEffect(() => {
    if (!activeTicketId) return;
    const ticketId = activeTicketId;

    const pusher = getPusherClient();
    if (pusher) {
      const channelName = `private-support-${ticketId}`;
      const channel = pusher.subscribe(channelName);

      const onNewMessage = (payload: {
        message?: SerializedSupportMessage;
        ticket?: SerializedSupportTicket;
      }) => {
        if (payload.message && activeTicketIdRef.current === ticketId) {
          setMessages((prev) =>
            prev.some((m) => m.id === payload.message!.id) ? prev : [...prev, payload.message!]
          );
        }
        if (payload.ticket) {
          setTickets((prev) =>
            prev.map((t) =>
              t.id === payload.ticket!.id ? { ...payload.ticket!, unreadByOfficer: 0 } : t
            )
          );
        }
      };

      const onStatusUpdated = (payload: { ticket?: SerializedSupportTicket }) => {
        if (payload.ticket) {
          setTickets((prev) =>
            prev.map((t) => (t.id === payload.ticket!.id ? payload.ticket! : t))
          );
        }
      };

      channel.bind("new-message", onNewMessage);
      channel.bind("status-updated", onStatusUpdated);

      return () => {
        channel.unbind("new-message", onNewMessage);
        channel.unbind("status-updated", onStatusUpdated);
        pusher.unsubscribe(channelName);
      };
    }

    const timer = window.setInterval(async () => {
      const res = await getOfficerTicketMessages(ticketId);
      if (activeTicketIdRef.current !== ticketId) return;
      if (res.success && res.messages) {
        setMessages(res.messages);
        if (res.ticket) {
          setTickets((prev) => prev.map((t) => (t.id === res.ticket!.id ? res.ticket! : t)));
        }
      }
    }, 10000);

    return () => window.clearInterval(timer);
  }, [activeTicketId]);

  async function selectTicket(id: string) {
    if (id === activeTicketId) return;
    const seq = ++threadSeqRef.current;
    activeTicketIdRef.current = id;
    setActiveTicketId(id);
    setReplyText("");
    setShowNewForm(false);
    setLoadingThread(true);
    setFeedback(null);

    try {
      const res = await getOfficerTicketMessages(id);
      if (threadSeqRef.current !== seq || activeTicketIdRef.current !== id) return;
      if (res.success && res.messages) {
        setMessages(res.messages);
        if (res.ticket) {
          setTickets((prev) => prev.map((t) => (t.id === res.ticket!.id ? res.ticket! : t)));
        }
      } else {
        setFeedback({ type: "err", text: res.error || "Unable to load messages." });
      }
    } finally {
      if (threadSeqRef.current === seq) setLoadingThread(false);
    }
  }

  async function handleCreateTicket(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;

    setCreating(true);
    setFeedback(null);
    try {
      const res = await createOfficerSupportTicket({
        subject: subject.trim(),
        category,
        priority,
        message: initialMessage.trim(),
      });

      if (!res.success || !res.ticket || !res.message) {
        setFeedback({ type: "err", text: res.error || "Unable to create support request." });
        return;
      }

      setTickets((prev) => [res.ticket!, ...prev]);
      threadSeqRef.current += 1;
      activeTicketIdRef.current = res.ticket.id;
      setActiveTicketId(res.ticket.id);
      setReplyText("");
      setMessages([res.message]);
      setSubject("");
      setInitialMessage("");
      setShowNewForm(false);
      setFeedback({
        type: "ok",
        text: "Support conversation opened. System Administration has been notified.",
      });
      router.refresh();
    } finally {
      setCreating(false);
    }
  }

  async function handleSendReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeTicketId || !replyText.trim() || sending) return;

    setSending(true);
    setFeedback(null);
    const ticketId = activeTicketId;
    const seq = threadSeqRef.current;
    try {
      const res = await sendOfficerSupportMessage({
        ticketId,
        body: replyText.trim(),
      });
      if (threadSeqRef.current !== seq || activeTicketIdRef.current !== ticketId) return;
      if (!res.success || !res.message) {
        setFeedback({ type: "err", text: res.error || "Failed to send message." });
        return;
      }

      setReplyText("");
      setMessages((prev) =>
        prev.some((m) => m.id === res.message!.id) ? prev : [...prev, res.message!]
      );
      if (res.ticket) {
        setTickets((prev) => [res.ticket!, ...prev.filter((t) => t.id !== res.ticket!.id)]);
      }
      router.refresh();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      <section className="flex flex-col gap-3 rounded-2xl border border-[#eee7e0] bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#d96b0b]">
            <LifeBuoy className="h-4 w-4" />
            <span>Technical Support Desk</span>
          </div>
          <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight text-[#2d2038]">
            Contact System Administration
          </h1>
          <p className="mt-1 text-sm text-[#57505f]">
            Chat directly with the platform administrator if you run into portal errors, performance
            slowdowns, or credential issues.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNewForm((prev) => !prev)}
          className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl bg-[#2d2038] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4c2a54] sm:self-center"
        >
          {showNewForm ? (
            <>
              <X className="h-4 w-4" />
              <span>Close new form</span>
            </>
          ) : (
            <>
              <MessageSquarePlus className="h-4 w-4 text-[#fb923c]" />
              <span>Report new issue</span>
            </>
          )}
        </button>
      </section>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {showNewForm && (
        <section className="rounded-2xl border border-[#fed7aa] bg-white p-6">
          <h2 className="font-heading text-base font-semibold text-[#2d2038]">
            Start a new live support thread
          </h2>
          <form onSubmit={handleCreateTicket} className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            <label className="block space-y-1 text-xs font-medium text-[#2d2038] md:col-span-2">
              <span>Issue summary</span>
              <input
                type="text"
                required
                minLength={4}
                maxLength={160}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Verification queue CSV export fails with timeout"
                className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:bg-white focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
                <span>Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SupportTicketCategory)}
                  className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-2.5 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:outline-none"
                >
                  <option value="bug">Portal bug</option>
                  <option value="performance">Slowdown</option>
                  <option value="access">Access / Login</option>
                  <option value="billing">Quota / Limit</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
                <span>Urgency</span>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as SupportTicketPriority)}
                  className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-2.5 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:outline-none"
                >
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1 text-xs font-medium text-[#2d2038] md:col-span-3">
              <span>Describe what happened</span>
              <textarea
                rows={3}
                required
                minLength={5}
                value={initialMessage}
                onChange={(e) => setInitialMessage(e.target.value)}
                placeholder="Share steps to reproduce or exact error text..."
                className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:bg-white focus:outline-none"
              />
            </label>

            <div className="flex justify-end md:col-span-3">
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2d2038] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60"
              >
                <Send className="h-4 w-4 text-[#fb923c]" />
                <span>{creating ? "Opening thread..." : "Start chat with admin"}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Split Workspace */}
      <div className="grid min-h-[480px] grid-cols-1 overflow-hidden rounded-2xl border border-[#eee7e0] bg-white lg:grid-cols-12">
        <aside className="border-b border-[#eee7e0] lg:col-span-4 lg:border-b-0 lg:border-r">
          <div className="border-b border-[#eee7e0] bg-[#fffcf8] px-4 py-3 text-xs font-semibold text-[#57505f]">
            Your support conversations ({tickets.length})
          </div>

          <div className="max-h-[440px] divide-y divide-[#eee7e0] overflow-y-auto">
            {tickets.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#57505f]">
                No support requests yet. Use &ldquo;Report new issue&rdquo; above to message System
                Admin.
              </div>
            ) : (
              tickets.map((ticket) => {
                const selected = ticket.id === activeTicketId;
                const badge = getStatusBadge(ticket.status);

                return (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => selectTicket(ticket.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      selected ? "bg-[#fff7ed]" : "hover:bg-[#fffcf8]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="line-clamp-1 text-sm font-semibold text-[#2d2038]">
                        {ticket.subject}
                      </p>
                      {ticket.unreadByOfficer > 0 && (
                        <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#f97316] px-1.5 text-[11px] font-semibold text-white">
                          {ticket.unreadByOfficer}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-1 text-xs text-[#57505f]">
                      {ticket.lastMessagePreview}
                    </p>
                    <div className="mt-2 flex items-center justify-between">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-mono text-[10px] text-[#57505f]">
                        {formatShortTime(ticket.lastMessageAt)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <section className="flex flex-col lg:col-span-8">
          {!activeTicket ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
              <LifeBuoy className="h-8 w-8 text-[#d96b0b]" />
              <p className="mt-3 text-sm font-semibold text-[#2d2038]">Select a support thread</p>
              <p className="mt-1 max-w-sm text-xs text-[#57505f]">
                Open a new thread or select an existing issue on the left to chat directly with
                System Administration.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 border-b border-[#eee7e0] bg-[#fffcf8] px-6 py-4">
                <div>
                  <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                    {activeTicket.subject}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#57505f]">
                    Priority: <span className="capitalize">{activeTicket.priority}</span> · Category:{" "}
                    <span className="capitalize">{activeTicket.category}</span>
                  </p>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${getStatusBadge(activeTicket.status).cls}`}
                >
                  {getStatusBadge(activeTicket.status).label}
                </span>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto p-6" style={{ maxHeight: "360px" }}>
                {loadingThread ? (
                  <p className="text-center text-xs text-[#57505f]">Loading messages...</p>
                ) : (
                  messages.map((msg) => {
                    const isOfficer = msg.senderRole === "officer";
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isOfficer ? "items-end" : "items-start"}`}
                      >
                        <div className="mb-1 flex items-center gap-2 text-[11px] text-[#57505f]">
                          <span className="font-medium text-[#2d2038]">{msg.senderName}</span>
                          <span className="font-mono">{formatShortTime(msg.createdAt)}</span>
                        </div>
                        <div
                          className={`max-w-[82%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${
                            isOfficer
                              ? "bg-[#2d2038] text-white"
                              : "border border-[#eee7e0] bg-[#fffcf8] text-[#2d2038]"
                          }`}
                        >
                          {msg.body}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              <form
                onSubmit={handleSendReply}
                className="flex items-end gap-3 border-t border-[#eee7e0] bg-[#fffcf8] p-4"
              >
                <textarea
                  rows={2}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a message to System Administration..."
                  className="flex-1 resize-none rounded-xl border border-[#eee7e0] bg-white px-3.5 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !replyText.trim()}
                  className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#2d2038] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4c2a54] disabled:opacity-50"
                >
                  <Send className="h-4 w-4 text-[#fb923c]" />
                  <span>{sending ? "Sending..." : "Send"}</span>
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
