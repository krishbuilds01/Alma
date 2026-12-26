"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
} from "lucide-react";
import { getPusherClient } from "@/lib/pusher-client";
import {
  getAdminTicketMessages,
  sendAdminSupportMessage,
  updateSupportTicketStatus,
  type SerializedSupportMessage,
  type SerializedSupportTicket,
} from "@/actions/admin-support";

interface AdminSupportViewProps {
  initialTickets: SerializedSupportTicket[];
  initialActiveTicketId: string | null;
  initialMessages: SerializedSupportMessage[];
}

type StatusFilter = "all" | "open" | "in_progress" | "resolved";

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

function getPriorityStyle(priority: SerializedSupportTicket["priority"]) {
  if (priority === "critical") return "bg-rose-50 text-rose-700 border-rose-200";
  if (priority === "high") return "bg-amber-50 text-amber-800 border-amber-200";
  return "bg-stone-100 text-stone-600 border-stone-200";
}

function getStatusBadge(status: SerializedSupportTicket["status"]) {
  if (status === "resolved") {
    return { label: "Resolved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  }
  if (status === "in_progress") {
    return { label: "In progress", cls: "bg-[#ffedd5] text-[#d96b0b] border-[#fed7aa]" };
  }
  return { label: "Open", cls: "bg-rose-50 text-rose-700 border-rose-200" };
}

export function AdminSupportView({
  initialTickets,
  initialActiveTicketId,
  initialMessages,
}: AdminSupportViewProps) {
  const router = useRouter();
  const [tickets, setTickets] = useState<SerializedSupportTicket[]>(initialTickets);
  const [activeTicketId, setActiveTicketId] = useState<string | null>(initialActiveTicketId);
  const [messages, setMessages] = useState<SerializedSupportMessage[]>(initialMessages);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [ticketSearch, setTicketSearch] = useState("");
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const endOfMessagesRef = useRef<HTMLDivElement | null>(null);
  // Guards against async completions for a ticket that is no longer open.
  const activeTicketIdRef = useRef<string | null>(initialActiveTicketId);
  const threadSeqRef = useRef(0);

  const filteredTickets = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.subject.toLowerCase().includes(q) ||
        t.officerName.toLowerCase().includes(q) ||
        t.officerEmail.toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, ticketSearch]);

  const activeTicket = useMemo(
    () => tickets.find((t) => t.id === activeTicketId) || null,
    [tickets, activeTicketId]
  );

  // Scroll cleanly when messages grow
  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeTicketId]);

  // Subscribe to Admin global ticket queue updates
  useEffect(() => {
    const pusher = getPusherClient();
    if (!pusher) return;

    const channel = pusher.subscribe("private-admin-ops");

    const upsertTicket = (payload: { ticket?: SerializedSupportTicket }) => {
      const incoming = payload?.ticket;
      if (!incoming) return;
      setTickets((prev) => {
        const exists = prev.some((t) => t.id === incoming.id);
        const next = exists
          ? prev.map((t) => (t.id === incoming.id ? incoming : t))
          : [incoming, ...prev];
        return [...next].sort(
          (a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
        );
      });
    };

    channel.bind("ticket-created", upsertTicket);
    channel.bind("ticket-updated", upsertTicket);

    return () => {
      channel.unbind("ticket-created", upsertTicket);
      channel.unbind("ticket-updated", upsertTicket);
      pusher.unsubscribe("private-admin-ops");
    };
  }, []);

  // Subscribe to currently open support ticket room + fallback poll if Pusher unavailable
  useEffect(() => {
    if (!activeTicketId) return;
    const ticketId = activeTicketId;

    const pusher = getPusherClient();
    if (pusher) {
      const channelName = `private-support-${ticketId}`;
      const channel = pusher.subscribe(channelName);

      const handleNewMessage = (payload: {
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
              t.id === payload.ticket!.id ? { ...payload.ticket!, unreadByAdmin: 0 } : t
            )
          );
        }
      };

      const handleStatusUpdated = (payload: { ticket?: SerializedSupportTicket }) => {
        if (payload.ticket) {
          setTickets((prev) =>
            prev.map((t) => (t.id === payload.ticket!.id ? payload.ticket! : t))
          );
        }
      };

      channel.bind("new-message", handleNewMessage);
      channel.bind("status-updated", handleStatusUpdated);

      return () => {
        channel.unbind("new-message", handleNewMessage);
        channel.unbind("status-updated", handleStatusUpdated);
        pusher.unsubscribe(channelName);
      };
    }

    const timer = window.setInterval(async () => {
      const res = await getAdminTicketMessages(ticketId);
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

  async function selectTicket(ticketId: string) {
    if (ticketId === activeTicketId) return;
    const seq = ++threadSeqRef.current;
    activeTicketIdRef.current = ticketId;
    setActiveTicketId(ticketId);
    setReplyText("");
    setLoadingThread(true);
    setErrorMsg(null);

    try {
      const res = await getAdminTicketMessages(ticketId);
      if (threadSeqRef.current !== seq || activeTicketIdRef.current !== ticketId) return;
      if (res.success && res.messages) {
        setMessages(res.messages);
        if (res.ticket) {
          setTickets((prev) => prev.map((t) => (t.id === res.ticket!.id ? res.ticket! : t)));
        }
      } else {
        setErrorMsg(res.error || "Unable to open conversation.");
      }
    } finally {
      if (threadSeqRef.current === seq) setLoadingThread(false);
    }
  }

  async function handleSendReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeTicketId || !replyText.trim() || sending) return;

    setSending(true);
    setErrorMsg(null);
    const draft = replyText.trim();
    const ticketId = activeTicketId;
    const seq = threadSeqRef.current;

    try {
      const res = await sendAdminSupportMessage({ ticketId, body: draft });
      if (threadSeqRef.current !== seq || activeTicketIdRef.current !== ticketId) return;
      if (!res.success || !res.message) {
        setErrorMsg(res.error || "Unable to send reply.");
        return;
      }

      setReplyText("");
      setMessages((prev) =>
        prev.some((m) => m.id === res.message!.id) ? prev : [...prev, res.message!]
      );
      if (res.ticket) {
        setTickets((prev) =>
          [res.ticket!, ...prev.filter((t) => t.id !== res.ticket!.id)]
        );
      }
      router.refresh();
    } finally {
      setSending(false);
    }
  }

  async function handleChangeStatus(status: SerializedSupportTicket["status"]) {
    if (!activeTicketId || updatingStatus) return;
    setUpdatingStatus(true);
    setErrorMsg(null);

    try {
      const res = await updateSupportTicketStatus({ ticketId: activeTicketId, status });
      if (!res.success || !res.ticket) {
        setErrorMsg(res.error || "Failed to update ticket status.");
        return;
      }
      setTickets((prev) => prev.map((t) => (t.id === res.ticket!.id ? res.ticket! : t)));
      router.refresh();
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function refreshActiveThread() {
    if (!activeTicketId) return;
    const ticketId = activeTicketId;
    const seq = threadSeqRef.current;
    setLoadingThread(true);
    try {
      const res = await getAdminTicketMessages(ticketId);
      if (activeTicketIdRef.current !== ticketId) return;
      if (res.success && res.messages) {
        setMessages(res.messages);
      }
      router.refresh();
    } finally {
      if (threadSeqRef.current === seq) setLoadingThread(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 rounded-2xl border border-[#eee7e0] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-[#2d2038]">
            Officer Support Desk
          </h1>
          <p className="mt-1 text-sm text-[#57505f]">
            Real-time operational chat between university placement / alumni officers and System
            Administration.
          </p>
        </div>

        <button
          type="button"
          onClick={refreshActiveThread}
          disabled={loadingThread}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3.5 py-2 text-xs font-medium text-[#2d2038] hover:border-[#fed7aa] hover:bg-[#fff7ed] sm:self-center"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingThread ? "animate-spin" : ""}`} />
          <span>Sync queue</span>
        </button>
      </section>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      <div className="grid min-h-[540px] grid-cols-1 overflow-hidden rounded-2xl border border-[#eee7e0] bg-white lg:grid-cols-12">
        {/* Left Queue */}
        <aside className="border-b border-[#eee7e0] lg:col-span-4 lg:border-b-0 lg:border-r">
          <div className="space-y-2.5 border-b border-[#eee7e0] bg-[#fffcf8] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#57505f]" />
              <input
                type="search"
                value={ticketSearch}
                onChange={(e) => setTicketSearch(e.target.value)}
                placeholder="Search subject or officer..."
                className="w-full rounded-lg border border-[#eee7e0] bg-white py-1.5 pl-8 pr-2.5 text-xs text-[#2d2038] focus:border-[#f97316] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1 text-xs">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "open", label: "Open" },
                  { id: "in_progress", label: "In progress" },
                  { id: "resolved", label: "Resolved" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    statusFilter === tab.id
                      ? "bg-[#2d2038] text-white"
                      : "text-[#57505f] hover:text-[#2d2038]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[480px] divide-y divide-[#eee7e0] overflow-y-auto">
            {filteredTickets.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#57505f]">
                No officer support threads in this view.
              </div>
            ) : (
              filteredTickets.map((ticket) => {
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
                      {ticket.unreadByAdmin > 0 && (
                        <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#f97316] px-1.5 text-[11px] font-semibold text-white">
                          {ticket.unreadByAdmin}
                        </span>
                      )}
                    </div>

                    <p className="mt-0.5 truncate text-xs text-[#57505f]">
                      {ticket.officerName} · {ticket.officerEmail}
                    </p>
                    <p className="mt-1 line-clamp-1 text-xs text-[#57505f]">
                      {ticket.lastMessagePreview}
                    </p>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${getPriorityStyle(ticket.priority)}`}
                        >
                          {ticket.priority}
                        </span>
                      </div>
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

        {/* Right Conversation */}
        <section className="flex flex-col lg:col-span-8">
          {!activeTicket ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
              <MessageSquare className="h-8 w-8 text-[#d96b0b]" />
              <p className="mt-3 text-sm font-semibold text-[#2d2038]">
                No support conversation selected
              </p>
              <p className="mt-1 max-w-sm text-xs text-[#57505f]">
                Officer support threads appear here as soon as a placement or alumni relations
                officer reports an operational issue.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 border-b border-[#eee7e0] bg-[#fffcf8] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                      {activeTicket.subject}
                    </h2>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize ${getPriorityStyle(activeTicket.priority)}`}
                    >
                      {activeTicket.priority}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#57505f]">
                    {activeTicket.officerName} ({activeTicket.officerEmail}) ·{" "}
                    <span className="font-mono">{activeTicket.institutionId}</span> · Category:{" "}
                    <span className="capitalize">{activeTicket.category}</span>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {activeTicket.status !== "in_progress" && activeTicket.status !== "resolved" && (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleChangeStatus("in_progress")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#fed7aa] bg-[#fff7ed] px-3 py-1.5 text-xs font-medium text-[#d96b0b] hover:bg-[#ffedd5] disabled:opacity-50"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      <span>Mark in progress</span>
                    </button>
                  )}

                  {activeTicket.status !== "resolved" ? (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleChangeStatus("resolved")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Mark resolved</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleChangeStatus("open")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#eee7e0] bg-white px-3 py-1.5 text-xs font-medium text-[#2d2038] hover:bg-[#fff7ed] disabled:opacity-50"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      <span>Reopen thread</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto p-6" style={{ maxHeight: "400px" }}>
                {loadingThread ? (
                  <p className="text-center text-xs text-[#57505f]">Loading conversation...</p>
                ) : messages.length === 0 ? (
                  <p className="text-center text-xs text-[#57505f]">No messages yet.</p>
                ) : (
                  messages.map((msg) => {
                    const isAdmin = msg.senderRole === "admin";
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isAdmin ? "items-end" : "items-start"}`}
                      >
                        <div className="mb-1 flex items-center gap-2 text-[11px] text-[#57505f]">
                          <span className="font-medium text-[#2d2038]">{msg.senderName}</span>
                          <span className="font-mono">{formatShortTime(msg.createdAt)}</span>
                        </div>
                        <div
                          className={`max-w-[82%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${
                            isAdmin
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
                <div ref={endOfMessagesRef} />
              </div>

              <form
                onSubmit={handleSendReply}
                className="flex items-end gap-3 border-t border-[#eee7e0] bg-[#fffcf8] p-4"
              >
                <textarea
                  rows={2}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a real-time response to this officer..."
                  className="flex-1 resize-none rounded-xl border border-[#eee7e0] bg-white px-3.5 py-2 text-sm text-[#2d2038] placeholder:text-stone-400 focus:border-[#f97316] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !replyText.trim()}
                  className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#2d2038] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4c2a54] disabled:opacity-50"
                >
                  <Send className="h-4 w-4 text-[#fb923c]" />
                  <span>{sending ? "Sending..." : "Send reply"}</span>
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
