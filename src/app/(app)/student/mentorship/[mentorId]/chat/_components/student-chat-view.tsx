"use client";

import React, { useState, useEffect, useRef } from "react";
import NextLink from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  Send,
  MessageSquare,
  ShieldCheck,
  Wifi,
  WifiOff,
  CheckCircle2,
  Paperclip,
  FileText,
  Download,
  ExternalLink,
  X,
  Crop,
  ArrowUp,
  Volume2,
  Pencil,
  Trash2,
  MoreVertical,
  Ban,
  Check,
  MessageSquareWarning,
  Megaphone,
} from "lucide-react";
import { FormalGrievanceModal } from "@/components/shared/formal-grievance-panel";
import {
  countUnreadAnnouncements,
  OfficerAnnouncementsModal,
} from "@/components/shared/officer-announcements-strip";
import type { OfficerBroadcastItem } from "@/actions/governance";
import {
  sendMessageAction,
  fetchMessagesAction,
  uploadChatAttachmentAction,
  editMessageAction,
  deleteMessageAction,
  ChatMessageItem,
} from "@/actions/chat";
import { getPusherClient } from "@/lib/pusher-client";
import {
  getAttachmentDownloadUrl,
  getAttachmentViewUrl,
  getFileTypeInfo,
  formatAttachmentBytes,
  isImageFile,
} from "@/lib/chat-attachments";
import { compressChatImageFile } from "@/lib/client-image-compression";
import { ChatImageCropModal } from "@/components/shared/chat-image-crop-modal";
import {
  CHAT_MESSAGE_EDIT_WINDOW_MINUTES,
  isMessageWithinEditWindow,
} from "@/lib/chat-governance";
import { mergePolledMessages } from "@/lib/utils/realtime-sync";

interface StudentChatViewProps {
  mentorshipId: string;
  mentor: {
    id: string;
    name: string;
    company: string;
    role: string;
    avatarUrl?: string;
  };
  currentUserId: string;
  initialMessages: ChatMessageItem[];
  initialOfficerBroadcasts?: OfficerBroadcastItem[];
}

export function StudentChatView({
  mentorshipId,
  mentor,
  currentUserId,
  initialMessages,
  initialOfficerBroadcasts,
}: StudentChatViewProps) {
  const [messages, setMessages] = useState<ChatMessageItem[]>(initialMessages);
  const [inputValue, setInputValue] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isGrievanceModalOpen, setIsGrievanceModalOpen] = useState(false);
  const [isAnnouncementModalOpen, setIsAnnouncementModalOpen] = useState(false);
  const [officerBroadcasts, setOfficerBroadcasts] = useState<OfficerBroadcastItem[]>(
    initialOfficerBroadcasts ?? []
  );
  useEffect(() => {
    setOfficerBroadcasts(initialOfficerBroadcasts ?? []);
  }, [initialOfficerBroadcasts]);
  const unreadAnnouncements = officerBroadcasts.filter((item) => !item.isRead);
  const unreadAnnouncementCount = countUnreadAnnouncements(officerBroadcasts);

  // WhatsApp-Style Edit and Delete States
  const [editingMessage, setEditingMessage] = useState<{ id: string; text: string } | null>(null);
  const [activeMenuMessageId, setActiveMenuMessageId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const draftBackupRef = useRef<string>("");

  const [pendingAttachment, setPendingAttachment] = useState<{
    file: File;
    previewUrl?: string;
    isImage: boolean;
  } | null>(null);
  const [showCropModal, setShowCropModal] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Click-outside and Escape key listener for message action menus and edit mode
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-message-menu]")) {
        setActiveMenuMessageId(null);
      }
    };
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveMenuMessageId(null);
        if (editingMessage) {
          setEditingMessage(null);
          setInputValue(draftBackupRef.current);
          setActionError(null);
        }
      }
    };

    window.addEventListener("click", handleGlobalClick);
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      window.removeEventListener("click", handleGlobalClick);
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, [editingMessage]);

  // Restore saved draft from localStorage on mount or mentorshipId change
  useEffect(() => {
    if (typeof window !== "undefined" && mentorshipId) {
      try {
        const saved = localStorage.getItem(`alma_chat_draft_${mentorshipId}`);
        if (saved) {
          setInputValue(saved);
        }
      } catch {
        // Ignore localStorage read errors
      }
    }
  }, [mentorshipId]);

  const handleInputChange = (val: string) => {
    setInputValue(val);
    if (typeof window !== "undefined" && mentorshipId) {
      try {
        const key = `alma_chat_draft_${mentorshipId}`;
        if (val.trim()) {
          localStorage.setItem(key, val);
        } else {
          localStorage.removeItem(key);
        }
      } catch {
        // Ignore localStorage quota
      }
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // =========================================================================
  // PUSHER REAL-TIME WEBSOCKET SUBSCRIPTION & MEMORY LEAK CLEANUP
  // =========================================================================
  useEffect(() => {
    const channelName = `private-chat-${mentorshipId}`;
    const pusher = getPusherClient();

    if (!pusher) {
      setIsConnected(false);
      return;
    }

    const channel = pusher.subscribe(channelName);

    channel.bind("pusher:subscription_succeeded", () => {
      setIsConnected(true);
    });

    channel.bind("pusher:subscription_error", () => {
      setIsConnected(false);
    });

    channel.bind("new-message", (incoming: ChatMessageItem) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === incoming.id)) {
          return prev;
        }
        return [...prev, incoming];
      });
    });

    channel.bind("message-edited", (payload: { messageId: string; content: string; isEdited: boolean; editedAt: string }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.messageId
            ? { ...m, content: payload.content, isEdited: true, editedAt: payload.editedAt }
            : m
        )
      );
    });

    channel.bind("message-deleted", (payload: { messageId: string; isDeleted: boolean; deletedAt: string }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.messageId
            ? {
                ...m,
                isDeleted: true,
                deletedAt: payload.deletedAt,
                content: "",
                fileUrl: undefined,
                fileName: undefined,
              }
            : m
        )
      );
    });

    // MEMORY LEAK PREVENTION: Cleanup subscription on unmount or mentorshipId change
    return () => {
      channel.unbind_all();
      pusher.unsubscribe(channelName);
      setIsConnected(false);
    };
  }, [mentorshipId]);

  // =========================================================================
  // AUTO-SYNC POLLING FALLBACK (Ensures instant sync when websocket is offline)
  // =========================================================================
  useEffect(() => {
    let isMounted = true;
    const pollInterval = isConnected ? 12000 : 3500;

    const interval = setInterval(() => {
      fetchMessagesAction(mentorshipId)
        .then((res) => {
          if (isMounted && res.success && res.messages) {
            const incomingMessages = res.messages;
            setMessages((prev) => mergePolledMessages(prev, incomingMessages));
          }
        })
        .catch(() => {});
    }, pollInterval);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [mentorshipId, isConnected]);

  // =========================================================================
  // FILE ATTACHMENT SELECTION (Local first, upload on send)
  // =========================================================================
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = "";

    if (file.size > 10 * 1024 * 1024) {
      alert("File size exceeds 10MB limit.");
      return;
    }

    const isImage = file.type.startsWith("image/");
    const previewUrl = isImage ? URL.createObjectURL(file) : undefined;

    setPendingAttachment({
      file,
      previewUrl,
      isImage,
    });
  };

  const handleApplyCrop = (croppedFile: File, previewUrl: string) => {
    setPendingAttachment({
      file: croppedFile,
      previewUrl,
      isImage: true,
    });
  };

  useEffect(() => {
    const url = pendingAttachment?.previewUrl;
    return () => {
      if (url && url.startsWith("blob:")) {
        URL.revokeObjectURL(url);
      }
    };
  }, [pendingAttachment?.previewUrl]);

  // =========================================================================
  // EDIT & DELETE HANDLERS
  // =========================================================================
  const handleStartEdit = (msg: ChatMessageItem) => {
    if (!isMessageWithinEditWindow(msg.createdAt)) {
      alert(`Messages can only be edited within ${CHAT_MESSAGE_EDIT_WINDOW_MINUTES} minutes of sending.`);
      setActiveMenuMessageId(null);
      return;
    }

    draftBackupRef.current = inputValue;
    setPendingAttachment(null);
    setEditingMessage({ id: msg.id, text: msg.content || "" });
    setInputValue(msg.content || "");
    setActiveMenuMessageId(null);
    setActionError(null);
  };

  const handleCancelEdit = () => {
    setEditingMessage(null);
    setInputValue(draftBackupRef.current);
    setActionError(null);
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!window.confirm("Delete message for everyone? This will replace the message content.")) {
      return;
    }
    setActiveMenuMessageId(null);
    setActionError(null);
    try {
      const res = await deleteMessageAction(msgId);
      if (!res.success) {
        alert(res.error || "Failed to delete message.");
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  isDeleted: true,
                  deletedAt: new Date().toISOString(),
                  content: "",
                  fileUrl: undefined,
                  fileName: undefined,
                }
              : m
          )
        );
      }
    } catch {
      alert("Network error deleting message.");
    }
  };

  // =========================================================================
  // OPTIMISTIC MESSAGE TRANSMISSION + UPLOAD
  // =========================================================================
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSending) return;

    const content = inputValue.trim();

    // Handle Edit Submission
    if (editingMessage) {
      if (!content) {
        setActionError("Message cannot be empty. Please enter text or cancel editing.");
        return;
      }
      setIsSending(true);
      setActionError(null);
      try {
        const res = await editMessageAction(editingMessage.id, content);
        if (!res.success || !res.message) {
          setActionError(res.error || "Failed to edit message.");
        } else {
          const updated = res.message;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === updated.id
                ? { ...m, content: updated.content, isEdited: true, editedAt: updated.editedAt }
                : m
            )
          );
          setEditingMessage(null);
          setInputValue(draftBackupRef.current);
        }
      } catch {
        setActionError("Network error editing message.");
      } finally {
        setIsSending(false);
      }
      return;
    }
    const attachment = pendingAttachment;

    if (!content && !attachment) return;

    const tempId = `temp-${Date.now()}`;

    // 1. Instant Optimistic UI Update (Shows local preview immediately)
    const optimisticMessage: ChatMessageItem = {
      id: tempId,
      mentorshipId,
      senderId: currentUserId,
      senderRole: "student",
      content,
      fileUrl: attachment?.previewUrl,
      fileName: attachment?.file.name,
      fileType: attachment?.file.type,
      fileSize: attachment?.file.size,
      createdAt: new Date().toISOString(),
      isUploading: Boolean(attachment),
    };

    setMessages((prev) => [...prev, optimisticMessage]);
    setInputValue("");
    if (typeof window !== "undefined" && mentorshipId) {
      try {
        localStorage.removeItem(`alma_chat_draft_${mentorshipId}`);
      } catch {}
    }
    setPendingAttachment(null);
    setIsSending(true);

    try {
      let uploadedAttachmentData = undefined;

      // 2. Upload to Cloudinary when User clicks Send
      if (attachment) {
        // Automatically compress image client-side if oversized to prevent 413 / Next.js payload crashes
        const fileToUpload = attachment.isImage
          ? await compressChatImageFile(attachment.file)
          : attachment.file;

        const formData = new FormData();
        formData.append("file", fileToUpload);
        const uploadRes = await uploadChatAttachmentAction(mentorshipId, formData);

        if (!uploadRes.success || !uploadRes.fileUrl) {
          throw new Error(uploadRes.error || "Failed to upload file to Cloudinary.");
        }

        uploadedAttachmentData = {
          fileUrl: uploadRes.fileUrl,
          fileName: uploadRes.fileName || fileToUpload.name,
          fileType: uploadRes.fileType || fileToUpload.type,
          fileSize: uploadRes.fileSize || fileToUpload.size,
        };
      }

      // 3. Transmit authoritative message to server database + Pusher broadcast
      const res = await sendMessageAction(mentorshipId, content, {
        fileAttachment: uploadedAttachmentData,
      });

      if (res.success && res.message) {
        const authoritative = res.message;
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...authoritative, isUploading: false } : m))
        );
      } else {
        // Rollback on server rejection
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        alert(res.error || "Failed to send message.");
      }
    } catch (err: unknown) {
      // Rollback on network failure
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      let msg = err instanceof Error ? err.message : "Network exception. Please check your connection.";
      if (msg.includes("441") || msg.includes("Server Components") || msg.includes("body")) {
        msg = "The image could not be uploaded (exceeded server payload limit or timed out). Please try selecting a smaller image.";
      }
      alert(msg);
    } finally {
      setIsSending(false);
    }
  };

  const initials = mentor.name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="h-[calc(100vh-5rem)] flex flex-col bg-stone-50 rounded-3xl border border-stone-200/90 overflow-hidden shadow-xs">
      {/* Top Navigation Bar */}
      <header className="p-4 bg-white border-b border-stone-200 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <NextLink
            href="/student/mentorship"
            className="p-2 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-600 hover:text-stone-900 transition-colors"
            title="Back to Mentorship Hub"
          >
            <ArrowLeft className="w-4 h-4" />
          </NextLink>

          {mentor.avatarUrl ? (
            <div className="relative w-10 h-10 rounded-full overflow-hidden border border-stone-200 shrink-0">
              <Image src={mentor.avatarUrl} alt={mentor.name} fill className="object-cover" sizes="40px" />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-full bg-primary-600/10 border border-primary-600/20 text-primary-600 font-bold text-sm flex items-center justify-center shrink-0">
              {initials}
            </div>
          )}

          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-stone-900 leading-tight">
                {mentor.name}
              </h2>
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.2 rounded-full font-medium">
                <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                Verified Mentor
              </span>
            </div>
            <p className="text-xs text-stone-500">
              {mentor.role} &bull; <strong className="text-stone-700 font-semibold">{mentor.company}</strong>
            </p>
          </div>
        </div>

        {/* Real-time Status Badge & Announcements / Grievance Quick Links */}
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <button
            type="button"
            onClick={() => setIsAnnouncementModalOpen(true)}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-semibold shadow-2xs transition-all cursor-pointer ${
              unreadAnnouncementCount > 0
                ? "bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200"
                : "bg-stone-50 hover:bg-stone-100 text-stone-600 border-stone-200"
            }`}
            title="View official Alumni Office announcements"
          >
            {unreadAnnouncementCount > 0 && (
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse" />
            )}
            <Megaphone
              className={`w-3.5 h-3.5 ${
                unreadAnnouncementCount > 0 ? "text-indigo-600" : "text-stone-500"
              }`}
            />
            <span className="hidden md:inline">
              {unreadAnnouncementCount > 0
                ? `Office Notice (${unreadAnnouncementCount})`
                : "Office Notice"}
            </span>
            {unreadAnnouncementCount > 0 && (
              <span className="md:hidden font-bold">{unreadAnnouncementCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsGrievanceModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-semibold shadow-2xs transition-all cursor-pointer"
            title="File or track a formal grievance with the Alumni Office"
          >
            <MessageSquareWarning className="w-3.5 h-3.5 text-rose-600" />
            <span className="hidden sm:inline">Formal Grievance</span>
          </button>

          <NextLink
            href="/student/mentorship"
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold shadow-2xs transition-all"
            title="View mentor group announcements & polls"
          >
            <Volume2 className="w-3.5 h-3.5 text-amber-700" />
            <span className="hidden lg:inline">Mentor Broadcasts</span>
          </NextLink>

          {isConnected ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-mono font-medium">
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              <span className="hidden sm:inline">Pusher Live</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-stone-100 text-stone-500 border border-stone-200 text-xs font-mono font-medium">
              <WifiOff className="w-3.5 h-3.5 text-stone-400" />
              <span className="hidden sm:inline">Connecting...</span>
            </span>
          )}
        </div>
      </header>

      {/* Separate Officer Announcement Notification Tab/Strip */}
      {unreadAnnouncementCount > 0 && (
        <div className="px-4 py-2 bg-gradient-to-r from-indigo-50/90 via-blue-50/50 to-white border-b border-indigo-200/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold uppercase tracking-wider shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse" />
              <span>
                You have {unreadAnnouncementCount} announcement
                {unreadAnnouncementCount === 1 ? "" : "s"}
              </span>
            </span>
            <p className="text-xs text-stone-700 truncate">
              <strong className="font-semibold text-stone-900">
                {unreadAnnouncements[0]?.title}
              </strong>
              {unreadAnnouncements[0]?.priority === "important" ? " • Important" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAnnouncementModalOpen(true)}
            className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-800 shrink-0 transition-colors cursor-pointer"
          >
            View Notice &rarr;
          </button>
        </div>
      )}

      {/* Messages Scroll Area */}
      <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-3.5 bg-stone-50/60">
        <div className="flex justify-center my-2">
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white border border-stone-200 text-[11px] text-stone-500 font-mono shadow-2xs">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Encrypted Bilateral Channel &bull; Institutional Audited</span>
          </div>
        </div>

        {messages.length === 0 ? (
          <div className="py-16 text-center text-stone-400 space-y-2">
            <MessageSquare className="w-10 h-10 mx-auto text-stone-300" />
            <p className="text-sm font-semibold text-stone-700">Start your conversation</p>
            <p className="text-xs text-stone-500 max-w-sm mx-auto">
              Ask {mentor.name} about your resume, portfolio, or career guidance.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isFromMe = msg.senderRole === "student";
            const timeFormatted = new Date(msg.createdAt).toLocaleTimeString("en-US", {
              hour: "numeric",
              minute: "2-digit",
              hour12: true,
            });
            const isImage = isImageFile(msg.fileType, msg.fileName, msg.fileUrl);

            // Tombstone for Deleted Messages
            if (msg.isDeleted) {
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isFromMe ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-md px-3.5 py-2 rounded-2xl text-xs sm:text-sm italic flex items-center gap-2 select-none border ${
                      isFromMe
                        ? "bg-stone-100/90 border-dashed border-stone-300 text-stone-500 rounded-tr-none"
                        : "bg-stone-100/70 border-dashed border-stone-200 text-stone-500 rounded-tl-none"
                    }`}
                  >
                    <Ban className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                    <span>
                      {isFromMe ? "You deleted this message" : "This message was deleted"}
                    </span>
                  </div>
                  <span className="text-[10px] text-stone-400 mt-1 font-mono px-1">
                    {timeFormatted}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isFromMe ? "items-end" : "items-start"}`}
              >
                <div className={`relative group flex items-center gap-1.5 ${isFromMe ? "flex-row-reverse" : "flex-row"}`}>
                  {/* Message Bubble */}
                  <div
                    className={`max-w-md px-4 py-2.5 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-2xs ${
                      isFromMe
                        ? "bg-primary-600 text-white rounded-tr-none"
                        : "bg-white border border-stone-200 text-stone-900 rounded-tl-none"
                    }`}
                  >
                    {msg.content && (
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                    )}

                    {/* Cloudinary File Attachment Preview */}
                    {msg.fileUrl && (
                      <div
                        className={
                          msg.content
                            ? `mt-2 pt-2 border-t ${isFromMe ? "border-white/20" : "border-stone-100"}`
                            : ""
                        }
                      >
                        {isImage ? (
                          <div className="relative group/img rounded-xl overflow-hidden border border-stone-200/80 bg-stone-900/5">
                            <a
                              href={msg.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block hover:opacity-95 transition-opacity"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={msg.fileUrl}
                                alt={msg.fileName || "Image attachment"}
                                className="max-h-60 max-w-full rounded-xl object-contain mx-auto"
                                loading="lazy"
                              />
                            </a>

                            {/* Round Uploading Overlay */}
                            {msg.isUploading && (
                              <div className="absolute inset-0 bg-black/55 backdrop-blur-2xs flex flex-col items-center justify-center transition-all z-10">
                                <div className="relative w-12 h-12 rounded-full bg-black/80 border border-white/40 flex items-center justify-center text-white shadow-2xl">
                                  <svg className="w-12 h-12 -rotate-90 animate-spin text-primary-400" viewBox="0 0 48 48">
                                    <circle
                                      cx="24"
                                      cy="24"
                                      r="18"
                                      stroke="currentColor"
                                      strokeWidth="3.5"
                                      fill="none"
                                      strokeDasharray="113.1"
                                      strokeDashoffset="38"
                                      strokeLinecap="round"
                                    />
                                  </svg>
                                  <div className="absolute inset-0 flex items-center justify-center">
                                    <ArrowUp className="w-4.5 h-4.5 text-white animate-bounce" />
                                  </div>
                                </div>
                                <span className="text-[10px] font-semibold text-white/95 mt-2 bg-black/70 px-2.5 py-0.5 rounded-full border border-white/20 shadow-sm">
                                  Uploading...
                                </span>
                              </div>
                            )}

                            {/* Quick download button for images */}
                            {!msg.isUploading && (
                              <a
                                href={getAttachmentDownloadUrl(msg.fileUrl, msg.fileName)}
                                download={msg.fileName || "image"}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="absolute top-2 right-2 p-1.5 rounded-lg bg-stone-900/70 hover:bg-stone-900 text-white opacity-0 group-hover/img:opacity-100 transition-opacity shadow-md"
                                title="Download full image"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        ) : (
                          (() => {
                            const fileInfo = getFileTypeInfo(msg.fileName, msg.fileType);
                            const downloadUrl = getAttachmentDownloadUrl(msg.fileUrl, msg.fileName);

                            return (
                              <div
                                className={`flex items-center gap-3 p-2.5 rounded-xl border transition-all ${
                                  isFromMe
                                    ? "bg-white/15 border-white/25 text-white"
                                    : "bg-stone-50 border-stone-200 text-stone-800"
                                }`}
                              >
                                <div
                                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border text-[10px] font-black tracking-wider ${
                                    isFromMe
                                      ? "bg-white/20 border-white/30 text-white"
                                      : `${fileInfo.badgeBg} ${fileInfo.badgeText}`
                                  }`}
                                >
                                  {fileInfo.badge}
                                </div>
                                <div className="flex-1 min-w-0 pr-2">
                                  <p className="text-xs font-semibold truncate leading-tight">
                                    {msg.fileName || "Attached Document"}
                                  </p>
                                  <p
                                    className={`text-[10px] mt-0.5 font-mono ${
                                      isFromMe ? "text-white/80" : "text-stone-400"
                                    }`}
                                  >
                                    {fileInfo.label} &bull; {formatAttachmentBytes(msg.fileSize) || "Download"}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <a
                                    href={getAttachmentViewUrl(msg.fileUrl, msg.fileName)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                      isFromMe
                                        ? "hover:bg-white/20 text-white/90 hover:text-white"
                                        : "hover:bg-stone-200 text-stone-500 hover:text-stone-800"
                                    }`}
                                    title="Open / View document"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                  <a
                                    href={downloadUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={msg.fileName || "document"}
                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                      isFromMe
                                        ? "hover:bg-white/20 text-white/90 hover:text-white"
                                        : "hover:bg-stone-200 text-stone-500 hover:text-stone-800"
                                    }`}
                                    title="Download to computer"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </a>
                                </div>
                              </div>
                            );
                          })()
                        )}
                      </div>
                    )}
                  </div>

                  {/* 3-Dots Action Menu for Sender */}
                  {isFromMe && !msg.isUploading && !msg.id.startsWith("temp-") && (
                    <div className="relative shrink-0" data-message-menu>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMenuMessageId(activeMenuMessageId === msg.id ? null : msg.id);
                        }}
                        className={`p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/80 transition-all cursor-pointer ${
                          activeMenuMessageId === msg.id
                            ? "opacity-100 bg-stone-200/80"
                            : "opacity-0 group-hover:opacity-100 focus:opacity-100"
                        }`}
                        title="Message options"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>

                      {/* Dropdown Menu */}
                      {activeMenuMessageId === msg.id && (
                        <div
                          className="absolute right-0 bottom-full mb-1 z-30 w-44 bg-white rounded-xl shadow-lg border border-stone-200 py-1 text-xs animate-in fade-in-50 zoom-in-95"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {/* Text-Only Edit: Blocked if file attachment exists or window expired */}
                          {!msg.fileUrl && (
                            (() => {
                              const isWithinWindow = isMessageWithinEditWindow(msg.createdAt);
                              return (
                                <button
                                  type="button"
                                  disabled={!isWithinWindow}
                                  onClick={() => handleStartEdit(msg)}
                                  className={`w-full px-3 py-2 flex items-center gap-2 text-left transition-colors cursor-pointer ${
                                    isWithinWindow
                                      ? "text-stone-700 hover:bg-stone-50 hover:text-stone-900"
                                      : "text-stone-400 opacity-60 cursor-not-allowed"
                                  }`}
                                  title={
                                    isWithinWindow
                                      ? "Edit message"
                                      : `Edit window expired (${CHAT_MESSAGE_EDIT_WINDOW_MINUTES} min limit)`
                                  }
                                >
                                  <Pencil className="w-3.5 h-3.5 text-stone-500" />
                                  <div className="flex-1 min-w-0">
                                    <span className="font-medium">Edit</span>
                                    {!isWithinWindow && (
                                      <span className="block text-[10px] text-stone-400 font-mono">
                                        &gt;{CHAT_MESSAGE_EDIT_WINDOW_MINUTES}m ago
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })()
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(msg.id)}
                            className="w-full px-3 py-2 flex items-center gap-2 text-left text-red-600 hover:bg-red-50 hover:text-red-700 font-medium transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-red-500" />
                            <span>Delete for everyone</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Message Timestamp & Edited Tag */}
                <div className="flex items-center gap-1 text-[10px] text-stone-400 mt-1 font-mono px-1">
                  <span>{timeFormatted}</span>
                  {msg.isEdited && (
                    <span className="text-stone-400 font-sans italic font-normal">
                      &bull; Edited
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Message Input Bar */}
      <div className="p-3.5 sm:p-4 bg-white border-t border-stone-200">
        {/* Action Error Notification */}
        {actionError && (
          <div className="max-w-4xl mx-auto mb-2 px-3 py-1.5 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-red-500 hover:text-red-700"
              title="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Editing Banner */}
        {editingMessage && (
          <div className="max-w-4xl mx-auto mb-2 px-3 py-2 bg-amber-50/90 border border-amber-200/90 rounded-xl flex items-center justify-between gap-3 text-xs animate-in slide-in-from-bottom-1">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-lg bg-amber-200/60 text-amber-800 flex items-center justify-center shrink-0">
                <Pencil className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-amber-900 uppercase tracking-wide">
                  Editing Message
                </p>
                <p className="text-xs text-amber-800/90 truncate italic">
                  &ldquo;{editingMessage.text}&rdquo;
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCancelEdit}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg hover:bg-amber-100 text-amber-800 font-semibold text-[11px] transition-colors cursor-pointer shrink-0"
              title="Cancel editing (Esc)"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        )}

        {/* Pending Attachment Preview Bar */}
        {!editingMessage && pendingAttachment && (
          <div className="max-w-4xl mx-auto mb-2.5 p-2 bg-stone-50 rounded-xl border border-stone-200 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              {pendingAttachment.previewUrl ? (
                <div className="relative w-10 h-10 rounded-lg overflow-hidden border border-stone-200 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pendingAttachment.previewUrl}
                    alt={pendingAttachment.file.name}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="w-10 h-10 rounded-lg bg-stone-200 text-stone-600 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0">
                <p className="font-semibold text-stone-800 truncate text-xs">
                  {pendingAttachment.file.name}
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[11px] text-stone-500 font-mono">
                    {formatAttachmentBytes(pendingAttachment.file.size)}
                  </span>
                  <span className="text-[10px] text-emerald-600 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded font-medium">
                    Ready to send
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {pendingAttachment.isImage && (
                <button
                  type="button"
                  onClick={() => setShowCropModal(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 font-semibold text-[11px] shadow-2xs transition-colors cursor-pointer"
                  title="Crop image before sending"
                >
                  <Crop className="w-3.5 h-3.5 text-primary-600" />
                  <span>Crop Image</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPendingAttachment(null)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200 transition-colors cursor-pointer"
                title="Remove attachment"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSendMessage} className="max-w-4xl mx-auto flex items-center gap-2">
          {/* Hidden File Input for Attachment */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelect}
            accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.zip"
            className="hidden"
          />

          {/* Attachment Button: Hidden when editing text */}
          {!editingMessage && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isSending}
              className="p-2.5 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-500 hover:text-stone-800 transition-colors disabled:opacity-50"
              title="Attach image or document"
            >
              <Paperclip className="w-4 h-4" />
            </button>
          )}

          <input
            type="text"
            value={inputValue}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder={
              editingMessage
                ? "Edit message... (Press Esc to cancel)"
                : pendingAttachment
                ? "Add an optional caption..."
                : `Message ${mentor.name}...`
            }
            disabled={isSending}
            className="flex-1 bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-xs sm:text-sm text-stone-900 focus:outline-hidden focus:ring-2 focus:ring-primary-600/30 focus:border-primary-600 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={
              isSending ||
              (editingMessage
                ? !inputValue.trim()
                : !inputValue.trim() && !pendingAttachment)
            }
            className={`inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-xl text-white font-semibold text-xs sm:text-sm transition-all shadow-xs disabled:opacity-50 disabled:cursor-not-allowed ${
              editingMessage
                ? "bg-amber-600 hover:bg-amber-700"
                : "bg-primary-600 hover:bg-primary-700"
            }`}
          >
            {editingMessage ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Update</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Send</span>
              </>
            )}
          </button>
        </form>
      </div>

      {/* Interactive Crop Modal for Chat Images */}
      <ChatImageCropModal
        isOpen={showCropModal}
        file={pendingAttachment?.isImage ? pendingAttachment.file : null}
        onClose={() => setShowCropModal(false)}
        onApplyCrop={handleApplyCrop}
      />

      <FormalGrievanceModal
        isOpen={isGrievanceModalOpen}
        onClose={() => setIsGrievanceModalOpen(false)}
      />

      <OfficerAnnouncementsModal
        isOpen={isAnnouncementModalOpen}
        onClose={() => setIsAnnouncementModalOpen(false)}
        initialBroadcasts={officerBroadcasts}
        onBroadcastsChange={setOfficerBroadcasts}
      />
    </div>
  );
}
