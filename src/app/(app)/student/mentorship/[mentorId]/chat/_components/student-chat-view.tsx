"use client";

import React, { useState, useEffect, useRef } from "react";
import NextLink from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  Volume2,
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

const STUDENT_STARTER_PROMPTS = [
  "Hi! I would love feedback on my resume or recent project.",
  "What should I prepare ahead of our upcoming mentorship session?",
  "Could we discuss career paths and next skills to focus on?",
];

function isTempCopyOf(temp: ChatMessageItem, real: ChatMessageItem) {
  return (
    temp.id.startsWith("temp-") &&
    temp.senderId === real.senderId &&
    (temp.content || "") === (real.content || "") &&
    (temp.fileName || "") === (real.fileName || "") &&
    new Date(real.createdAt).getTime() >= new Date(temp.createdAt).getTime() - 120000
  );
}

function mergeIncomingMessage(
  prev: ChatMessageItem[],
  incoming: ChatMessageItem,
  tempId?: string
): ChatMessageItem[] {
  if (prev.some((m) => m.id === incoming.id)) {
    const next = prev.filter(
      (m) => m.id !== tempId && !isTempCopyOf(m, incoming)
    );
    return next.length === prev.length ? prev : next;
  }
  const tempIdx = prev.findIndex(
    (m) => m.id === tempId || isTempCopyOf(m, incoming)
  );
  if (tempIdx >= 0) {
    const next = [...prev];
    next[tempIdx] = { ...incoming, isUploading: false };
    return next;
  }
  return [...prev, incoming];
}

function dropMatchedTemps(list: ChatMessageItem[]): ChatMessageItem[] {
  const real = list.filter((m) => !m.id.startsWith("temp-"));
  return list.filter(
    (m) => !m.id.startsWith("temp-") || !real.some((r) => isTempCopyOf(m, r))
  );
}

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
  compactDrawer?: boolean;
}

export function StudentChatView({
  mentorshipId,
  mentor,
  currentUserId,
  initialMessages,
  initialOfficerBroadcasts,
  compactDrawer = false,
}: StudentChatViewProps) {
  const [messages, setMessages] = useState<ChatMessageItem[]>(initialMessages);
  const [syncedMentorshipId, setSyncedMentorshipId] = useState(mentorshipId);
  if (syncedMentorshipId !== mentorshipId) {
    setSyncedMentorshipId(mentorshipId);
    setMessages(initialMessages);
  }
  useEffect(() => {
    if (initialMessages.length === 0) return;
    setMessages((prev) =>
      dropMatchedTemps(mergePolledMessages(prev, initialMessages))
    );
  }, [initialMessages]);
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

  const [editingMessage, setEditingMessage] = useState<{ id: string; text: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const draftBackupRef = useRef<string>("");
  const inputValueRef = useRef("");
  useEffect(() => {
    inputValueRef.current = inputValue;
  }, [inputValue]);

  const [pendingAttachment, setPendingAttachment] =
    useState<PendingChatAttachment | null>(null);
  const [showCropModal, setShowCropModal] = useState(false);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && editingMessage) {
        setEditingMessage(null);
        setInputValue(draftBackupRef.current);
        setActionError(null);
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, [editingMessage]);

  useEffect(() => {
    setEditingMessage(null);
    setPendingAttachment(null);
    setActionError(null);
    setInputValue("");
  }, [mentorshipId]);

  useEffect(() => {
    if (typeof window !== "undefined" && mentorshipId) {
      try {
        const saved = localStorage.getItem(`alma_chat_draft_${mentorshipId}`);
        if (saved) {
          setInputValue(saved);
        }
      } catch {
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
      }
    }
  };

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
      setMessages((prev) => mergeIncomingMessage(prev, incoming));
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

    return () => {
      channel.unbind_all();
      pusher.unsubscribe(channelName);
      setIsConnected(false);
    };
  }, [mentorshipId]);

  useEffect(() => {
    let isMounted = true;
    const pollInterval = isConnected ? 12000 : 3500;

    const interval = setInterval(() => {
      fetchMessagesAction(mentorshipId)
        .then((res) => {
          if (isMounted && res.success && res.messages) {
            const incomingMessages = res.messages;
            setMessages((prev) => dropMatchedTemps(mergePolledMessages(prev, incomingMessages)));
          }
        })
        .catch(() => {});
    }, pollInterval);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [mentorshipId, isConnected]);

  const stageAttachmentFile = (file: File) => {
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

  const handleStartEdit = (msg: ChatMessageItem) => {
    if (!isMessageWithinEditWindow(msg.createdAt)) {
      alert(`Messages can only be edited within ${CHAT_MESSAGE_EDIT_WINDOW_MINUTES} minutes of sending.`);
      return;
    }

    draftBackupRef.current = inputValue;
    setPendingAttachment(null);
    setEditingMessage({ id: msg.id, text: msg.content || "" });
    setInputValue(msg.content || "");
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

  const restoreFailedSend = (
    tempId: string,
    content: string,
    attachment: PendingChatAttachment | null
  ) => {
    setMessages((prev) => prev.filter((m) => m.id !== tempId));
    if (!inputValueRef.current.trim()) {
      handleInputChange(content);
    }
    if (attachment) {
      setPendingAttachment((prev) =>
        prev
          ? prev
          : {
              ...attachment,
              previewUrl: attachment.isImage
                ? URL.createObjectURL(attachment.file)
                : attachment.previewUrl,
            }
      );
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSending) return;

    const content = inputValue.trim();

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

      if (attachment) {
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

      const res = await sendMessageAction(mentorshipId, content, {
        fileAttachment: uploadedAttachmentData,
      });

      if (res.success && res.message) {
        const authoritative = res.message;
        setMessages((prev) => mergeIncomingMessage(prev, authoritative, tempId));
      } else {
        restoreFailedSend(tempId, content, attachment);
        alert(res.error || "Failed to send message.");
      }
    } catch (err: unknown) {
      restoreFailedSend(tempId, content, attachment);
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
    <div
      className={
        compactDrawer
          ? "h-full flex flex-col bg-[#FAF6F0] overflow-hidden"
          : "alma-enter h-[calc(100vh-5rem)] flex flex-col bg-[#FAF6F0] rounded-2xl border border-[#E6DDD0] overflow-hidden shadow-[0_1px_2px_rgba(34,20,43,0.04)]"
      }
    >
      <header className="px-4 sm:px-5 py-3 bg-white border-b border-[#E6DDD0] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {!compactDrawer && (
            <NextLink
              href="/student/dashboard?tab=mentorship"
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full border border-[#E6DDD0] bg-[#FAF6F0] hover:bg-[#FAF4EC] text-deep transition-colors shrink-0"
              title="Back to mentorship workspace"
            >
              <ArrowLeft className="w-4 h-4" />
            </NextLink>
          )}

          {mentor.avatarUrl ? (
            <div className="relative w-9 h-9 rounded-xl overflow-hidden border border-[#E6DDD0] shrink-0">
              <Image src={mentor.avatarUrl} alt={mentor.name} fill className="object-cover" sizes="36px" />
            </div>
          ) : (
            <div className="w-9 h-9 rounded-xl bg-[#EFE7DA] border border-[#E6DDD0] text-deep font-serif font-semibold text-xs flex items-center justify-center shrink-0">
              {initials}
            </div>
          )}

          <div className="min-w-0">
            <h2 className="text-base font-semibold font-serif text-deep leading-tight truncate">
              {mentor.name}
            </h2>
            <p className="text-xs text-muted truncate">
              {mentor.role} &middot; {mentor.company}
              {isConnected ? " · Live" : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <NextLink
            href="/student/mentorship"
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full hover:bg-[#FAF6F0] text-xs font-medium text-body hover:text-deep transition-colors"
            title="View mentor broadcasts & polls"
          >
            <Volume2 className="w-3.5 h-3.5 text-primary-700" />
            <span className="hidden lg:inline">Broadcasts</span>
          </NextLink>

          <button
            type="button"
            onClick={() => setIsAnnouncementModalOpen(true)}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full hover:bg-[#FAF6F0] text-xs font-medium text-body hover:text-deep transition-colors cursor-pointer"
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
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full hover:bg-rose-50 text-xs font-medium text-rose-700 transition-colors cursor-pointer"
            title="Open formal grievance with Alumni Office"
          >
            <MessageSquareWarning className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Grievance</span>
          </button>
        </div>
      </header>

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
        messages={messages}
        currentUserRole="student"
        peerName={mentor.name}
        starterPrompts={STUDENT_STARTER_PROMPTS}
        onStarterPromptClick={handleInputChange}
        onStartEdit={handleStartEdit}
        onDeleteMessage={handleDeleteMessage}
        onFileDropped={stageAttachmentFile}
      />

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
        actionError={actionError}
        onDismissError={() => setActionError(null)}
      />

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
