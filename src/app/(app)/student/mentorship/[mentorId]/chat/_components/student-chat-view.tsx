"use client";

import React, { useState, useEffect, useRef } from "react";
import NextLink from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  // Volume2,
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
import {
  acquirePusherChannel,
  attachPrivateChannelAuthRetry,
  bindPusherConnectionState,
  releasePusherChannel,
} from "@/lib/pusher-client";
import { compressChatImageFile } from "@/lib/client-image-compression";
import { ChatImageCropModal } from "@/components/shared/chat-image-crop-modal";
import {
  CHAT_MESSAGE_EDIT_WINDOW_MINUTES,
  isMessageWithinEditWindow,
} from "@/lib/chat-governance";
import { mergePolledMessages } from "@/lib/utils/realtime-sync";
import { ChatThreadViewport } from "@/components/shared/chat-thread-viewport";
import {
  ChatComposerBar,
  type PendingChatAttachment,
} from "@/components/shared/chat-composer-bar";
import { useToast } from "@/components/shared/toast-provider";

const STUDENT_STARTER_PROMPTS = [
  "Hi! I would love feedback on my resume or recent project.",
  "What should I prepare ahead of our upcoming mentorship session?",
  "Could we discuss career paths and next skills to focus on?",
];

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
  isLoading?: boolean;
  initialOfficerBroadcasts?: OfficerBroadcastItem[];
  compactDrawer?: boolean;
}

export function StudentChatView({
  mentorshipId,
  mentor,
  currentUserId,
  initialMessages,
  isLoading = false,
  initialOfficerBroadcasts,
  compactDrawer = false,
}: StudentChatViewProps) {
  const { showToast } = useToast();
  const [messages, setMessages] = useState<ChatMessageItem[]>(initialMessages);
  const prevInitialMessagesRef = useRef<ChatMessageItem[]>(initialMessages);

  useEffect(() => {
    if (prevInitialMessagesRef.current === initialMessages) return;
    prevInitialMessagesRef.current = initialMessages;
    setMessages((prev) => mergePolledMessages(prev, initialMessages));
  }, [initialMessages]);
  const [inputValue, setInputValue] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [channelSubscribed, setChannelSubscribed] = useState(false);
  const [isTerminated, setIsTerminated] = useState(false);
  const isConnected = socketConnected && channelSubscribed;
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

  // Edit and Delete States
  const [editingMessage, setEditingMessage] = useState<{ id: string; text: string } | null>(null);
  const draftBackupRef = useRef<string>("");

  const [pendingAttachment, setPendingAttachment] =
    useState<PendingChatAttachment | null>(null);
  const [showCropModal, setShowCropModal] = useState(false);

  // Escape key listener for edit mode
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && editingMessage) {
        setEditingMessage(null);
        setInputValue(draftBackupRef.current);
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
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

  // Auto-Sync & Pusher setup follows below

  // Track global Pusher socket connectivity
  useEffect(() => {
    return bindPusherConnectionState((state) => {
      setSocketConnected(state === "connected");
    });
  }, []);

  // PUSHER REAL-TIME WEBSOCKET SUBSCRIPTION (ref-counted, safe teardown, auth retry)
  useEffect(() => {
    const channelName = `private-chat-${mentorshipId}`;
    const acquired = acquirePusherChannel(channelName);

    if (!acquired) {
      setChannelSubscribed(false);
      return;
    }

    let activeChannel = acquired.channel;

    const handleNewMessage = (incoming: ChatMessageItem) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === incoming.id)) {
          return prev;
        }
        if (incoming.senderId === currentUserId) {
          const tempIdx = prev.findIndex(
            (m) =>
              m.id.startsWith("temp-") &&
              (m.content || "") === (incoming.content || "") &&
              (m.fileName || "") === (incoming.fileName || "")
          );
          if (tempIdx !== -1) {
            return prev.map((m, idx) =>
              idx === tempIdx ? { ...incoming, isUploading: false } : m
            );
          }
        }
        return [...prev, incoming];
      });
    };

    const handleMessageEdited = (payload: {
      messageId: string;
      content: string;
      isEdited: boolean;
      editedAt: string;
    }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.messageId
            ? { ...m, content: payload.content, isEdited: true, editedAt: payload.editedAt }
            : m
        )
      );
    };

    const handleMessageDeleted = (payload: {
      messageId: string;
      isDeleted: boolean;
      deletedAt: string;
    }) => {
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
    };

    const handleTerminated = () => {
      setIsTerminated(true);
      showToast({
        variant: "info",
        message: "This mentorship has ended. Messaging is now read-only.",
      });
    };

    const bindHandlers = (ch: typeof activeChannel) => {
      ch.bind("new-message", handleNewMessage);
      ch.bind("message-edited", handleMessageEdited);
      ch.bind("message-deleted", handleMessageDeleted);
      ch.bind("mentorship-terminated", handleTerminated);
    };

    const unbindHandlers = (ch: typeof activeChannel) => {
      ch.unbind("new-message", handleNewMessage);
      ch.unbind("message-edited", handleMessageEdited);
      ch.unbind("message-deleted", handleMessageDeleted);
      ch.unbind("mentorship-terminated", handleTerminated);
    };

    bindHandlers(activeChannel);
    const cleanupRetry = attachPrivateChannelAuthRetry(activeChannel, channelName, {
      onStatusChange: (subscribed) => setChannelSubscribed(subscribed),
      onResubscribe: (nextChannel) => {
        unbindHandlers(activeChannel);
        activeChannel = nextChannel;
        bindHandlers(activeChannel);
      },
    });

    return () => {
      cleanupRetry();
      unbindHandlers(activeChannel);
      releasePusherChannel(channelName);
      setChannelSubscribed(false);
    };
  }, [mentorshipId, currentUserId]);

  // VISIBILITY-AWARE AUTO-SYNC POLLING FALLBACK
  useEffect(() => {
    if (isTerminated) return;
    let isMounted = true;
    const pollInterval = isConnected ? 25000 : 4000;

    const runSync = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      fetchMessagesAction(mentorshipId)
        .then((res) => {
          if (isMounted && res.success && res.messages) {
            const incomingMessages = res.messages;
            setMessages((prev) => mergePolledMessages(prev, incomingMessages));
          }
        })
        .catch(() => {});
    };

    const interval = setInterval(runSync, pollInterval);
    const handleVisibility = () => {
      if (!document.hidden) runSync();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      isMounted = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [mentorshipId, isConnected, isTerminated]);

  // FILE ATTACHMENT SELECTION (Local first, upload on send)
  const stageAttachmentFile = (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      showToast({ variant: "error", message: "File size exceeds 10MB limit." });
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

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    stageAttachmentFile(file);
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

  // EDIT & DELETE HANDLERS
  const handleStartEdit = (msg: ChatMessageItem) => {
    if (!isMessageWithinEditWindow(msg.createdAt)) {
      showToast({
        variant: "info",
        message: `Messages can only be edited within ${CHAT_MESSAGE_EDIT_WINDOW_MINUTES} minutes of sending.`,
      });
      return;
    }

    draftBackupRef.current = inputValue;
    setPendingAttachment(null);
    setEditingMessage({ id: msg.id, text: msg.content || "" });
    setInputValue(msg.content || "");
  };

  const handleCancelEdit = () => {
    setEditingMessage(null);
    setInputValue(draftBackupRef.current);
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!window.confirm("Delete message for everyone? This will replace the message content.")) {
      return;
    }
    try {
      const res = await deleteMessageAction(msgId);
      if (!res.success) {
        showToast({ variant: "error", message: res.error || "Failed to delete message." });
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
      showToast({ variant: "error", message: "Network error deleting message." });
    }
  };

  // OPTIMISTIC MESSAGE TRANSMISSION + UPLOAD
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSending) return;

    const content = inputValue.trim();

    // Handle Edit Submission
    if (editingMessage) {
      if (!content) {
        showToast({
          variant: "error",
          message: "Message cannot be empty. Please enter text or cancel editing.",
        });
        return;
      }
      setIsSending(true);
      try {
        const res = await editMessageAction(editingMessage.id, content);
        if (!res.success || !res.message) {
          showToast({ variant: "error", message: res.error || "Failed to edit message." });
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
        showToast({ variant: "error", message: "Network error editing message." });
      } finally {
        setIsSending(false);
      }
      return;
    }
    const attachment = pendingAttachment;
    const rawInput = inputValue;
    const restoreFailedSend = () => {
      setInputValue(rawInput);
      if (attachment) setPendingAttachment(attachment);
    };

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
        setMessages((prev) => {
          if (prev.some((m) => m.id === authoritative.id)) {
            return prev.filter((m) => m.id !== tempId);
          }
          return prev.map((m) => (m.id === tempId ? { ...authoritative, isUploading: false } : m));
        });
      } else {
        // Rollback on server rejection
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        restoreFailedSend();
        showToast({ variant: "error", message: res.error || "Failed to send message." });
      }
    } catch (err: unknown) {
      // Rollback on network failure
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      restoreFailedSend();
      let msg = err instanceof Error ? err.message : "Network exception. Please check your connection.";
      if (msg.includes("441") || msg.includes("Server Components") || msg.includes("body")) {
        msg = "The image could not be uploaded (exceeded server payload limit or timed out). Please try selecting a smaller image.";
      }
      showToast({ variant: "error", message: msg });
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
    <div
      className={
        compactDrawer
          ? "h-full flex flex-col bg-[#FAF6F0] overflow-hidden"
          : "flex-1 min-h-0 h-full w-full flex flex-col bg-[#FAF6F0] overflow-hidden"
      }
    >
      {/* Clean Editorial Chat Header */}
      <header
        className={`px-4 sm:px-5 py-2.5 border-b border-[#E6DDD0] flex items-center justify-between gap-3 shrink-0 ${
          compactDrawer ? "bg-white" : "bg-[#FCF9F4]"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          {!compactDrawer && (
            <NextLink
              href="/student/dashboard?tab=mentorship"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full border border-[#E6DDD0] bg-white hover:bg-[#FAF4EC] text-deep transition-colors shrink-0"
              title="Back to mentorship workspace"
            >
              <ArrowLeft className="w-4 h-4" />
            </NextLink>
          )}

          {mentor.avatarUrl ? (
            <div className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full overflow-hidden border border-[#E6DDD0] shrink-0">
              <Image src={mentor.avatarUrl} alt={mentor.name} fill className="object-cover" sizes="36px" />
            </div>
          ) : (
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#EFE7DA] border border-[#E6DDD0] text-deep font-serif font-semibold text-xs flex items-center justify-center shrink-0">
              {initials}
            </div>
          )}

          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold font-serif text-deep leading-tight truncate">
              {mentor.name}
            </h2>
            <p className="text-[11px] sm:text-xs text-muted truncate">
              {mentor.role} &middot; {mentor.company}
              {isConnected ? " · Live" : ""}
            </p>
          </div>
        </div>

        {/* Minimal Utility Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* <NextLink
            href="/student/dashboard?tab=mentorship"
            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#E6DDD0] bg-white hover:bg-[#FAF4EC] text-xs font-medium text-deep transition-colors"
            title="View mentor broadcasts & polls"
          >
            <Volume2 className="w-3.5 h-3.5 text-primary-700" />
            <span className="hidden lg:inline">Broadcasts</span>
          </NextLink> */}

          <button
            type="button"
            onClick={() => setIsAnnouncementModalOpen(true)}
            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#E6DDD0] bg-white hover:bg-[#FAF4EC] text-xs font-medium text-deep transition-colors cursor-pointer"
            title="View Alumni Office notices"
          >
            <Megaphone
              className={`w-3.5 h-3.5 ${
                unreadAnnouncementCount > 0 ? "text-primary-700" : "text-muted"
              }`}
            />
            <span className="hidden md:inline">Notices</span>
            {unreadAnnouncementCount > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-primary-600 text-white text-[10px] font-semibold inline-flex items-center justify-center tabular-nums">
                {unreadAnnouncementCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsGrievanceModalOpen(true)}
            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#E6DDD0] bg-white hover:border-rose-300 hover:bg-rose-50/70 text-xs font-medium text-rose-700 transition-colors cursor-pointer"
            title="Open formal grievance with Alumni Office"
          >
            <MessageSquareWarning className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Support</span>
          </button>
        </div>
      </header>

      {/* Compact Unread Office Announcement Strip */}
      {unreadAnnouncementCount > 0 && (
        <div className="alma-step-enter px-4 sm:px-5 py-2 bg-[#FAF4EC] border-b border-[#E6DDD0] flex items-center justify-between gap-3">
          <p className="text-xs text-deep truncate">
            <span className="font-medium text-primary-700 mr-1.5">
              Office notice{unreadAnnouncementCount > 1 ? ` (${unreadAnnouncementCount})` : ""}:
            </span>
            {unreadAnnouncements[0]?.title}
          </p>
          <button
            type="button"
            onClick={() => setIsAnnouncementModalOpen(true)}
            className="text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 cursor-pointer shrink-0"
          >
            Read
          </button>
        </div>
      )}

      <ChatThreadViewport
        threadKey={mentorshipId}
        messages={messages}
        currentUserRole="student"
        peerName={mentor.name}
        isLoading={isLoading}
        starterPrompts={STUDENT_STARTER_PROMPTS}
        onStarterPromptClick={handleInputChange}
        onStartEdit={handleStartEdit}
        onDeleteMessage={handleDeleteMessage}
        onFileDropped={stageAttachmentFile}
      />

      {isTerminated ? (
        <div className="px-4 py-3 bg-[#FAF4EC] border-t border-[#E6DDD0] text-xs text-body text-center">
          This mentorship has ended. Conversation history is read-only.
        </div>
      ) : (
        <ChatComposerBar
          value={inputValue}
          onChange={handleInputChange}
          onSubmit={handleSendMessage}
          placeholder={`Message ${mentor.name}...`}
          isSending={isSending}
          editingMessage={editingMessage}
          onCancelEdit={handleCancelEdit}
          pendingAttachment={pendingAttachment}
          onRemoveAttachment={() => setPendingAttachment(null)}
          onOpenCropModal={() => setShowCropModal(true)}
          onFileSelect={handleFileSelect}
          actionError={null}
          onDismissError={() => {}}
        />
      )}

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
