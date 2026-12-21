"use client";

import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  MessageSquare,
  Search,
  Volume2,
  MessageSquareWarning,
  Megaphone,
} from "lucide-react";
import { MentorBroadcastFeed } from "./mentor-broadcast-feed";
import { FormalGrievancePanel } from "@/components/shared/formal-grievance-panel";
import {
  countUnreadAnnouncements,
  OfficerAnnouncementsPanel,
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

const MENTOR_STARTER_PROMPTS = [
  "Welcome! What are your top focus areas for this month?",
  "Let's pick a time for our upcoming 1:1 check-in.",
  "Feel free to share your resume, portfolio, or a repo here for review.",
];

export interface MenteeConversationItem {
  mentorshipId: string;
  studentId: string;
  name: string;
  major: string;
  avatarUrl?: string;
  lastMessage?: string;
  lastMessageTime?: string;
}

interface MentorChatWorkspaceProps {
  initialMentees: MenteeConversationItem[];
  currentUserId: string;
  initialSelectedMentorshipId?: string;
  initialSelectedStudentId?: string;
  initialOfficerBroadcasts?: OfficerBroadcastItem[];
  compactDrawer?: boolean;
}

export function MentorChatWorkspace({
  initialMentees,
  currentUserId,
  initialSelectedMentorshipId,
  initialSelectedStudentId,
  initialOfficerBroadcasts,
  compactDrawer = false,
}: MentorChatWorkspaceProps) {
  const [selectedMentee, setSelectedMentee] = useState<MenteeConversationItem | null>(() => {
    if (initialSelectedMentorshipId) {
      const match = initialMentees.find((m) => m.mentorshipId === initialSelectedMentorshipId);
      if (match) return match;
    }
    if (initialSelectedStudentId) {
      const match = initialMentees.find((m) => m.studentId === initialSelectedStudentId);
      if (match) return match;
    }
    return initialMentees[0] || null;
  });

  // Keep selected mentee in sync if URL query params change
  useEffect(() => {
    if (initialSelectedMentorshipId) {
      const match = initialMentees.find((m) => m.mentorshipId === initialSelectedMentorshipId);
      if (match) {
        setSelectedMentee(match);
        return;
      }
    }
    if (initialSelectedStudentId) {
      const match = initialMentees.find((m) => m.studentId === initialSelectedStudentId);
      if (match) {
        setSelectedMentee(match);
        return;
      }
    }
  }, [initialSelectedMentorshipId, initialSelectedStudentId, initialMentees]);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeChannel, setActiveChannel] = useState<
    "mentee" | "broadcast" | "officer_announcements" | "grievance"
  >("mentee");
  const [officerBroadcasts, setOfficerBroadcasts] = useState<OfficerBroadcastItem[]>(
    initialOfficerBroadcasts ?? []
  );
  useEffect(() => {
    setOfficerBroadcasts(initialOfficerBroadcasts ?? []);
  }, [initialOfficerBroadcasts]);
  const unreadAnnouncementCount = countUnreadAnnouncements(officerBroadcasts);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isConnected, setIsConnected] = useState(false);

  // Edit and Delete States
  const [editingMessage, setEditingMessage] = useState<{ id: string; text: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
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
        setActionError(null);
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, [editingMessage]);

  // Restore saved draft from localStorage when switching mentees
  useEffect(() => {
    if (typeof window !== "undefined" && selectedMentee?.mentorshipId) {
      try {
        const saved = localStorage.getItem(`alma_chat_draft_${selectedMentee.mentorshipId}`);
        setInputValue(saved || "");
      } catch {
        // Ignore localStorage read errors
      }
    }
  }, [selectedMentee?.mentorshipId]);

  const handleInputChange = (val: string) => {
    setInputValue(val);
    if (typeof window !== "undefined" && selectedMentee?.mentorshipId) {
      try {
        const key = `alma_chat_draft_${selectedMentee.mentorshipId}`;
        if (val.trim()) {
          localStorage.setItem(key, val);
        } else {
          localStorage.removeItem(key);
        }
      } catch {
        // Ignore quota
      }
    }
  };

  // Load message history when selectedMentee changes
  useEffect(() => {
    if (!selectedMentee) return;

    let isMounted = true;
    setIsLoadingMessages(true);
    setPendingAttachment(null);
    setEditingMessage(null);
    setActionError(null);

    fetchMessagesAction(selectedMentee.mentorshipId)
      .then((res) => {
        if (isMounted && res.success && res.messages) {
          setMessages(res.messages);
        } else if (isMounted && !res.success) {
          setActionError(res.error || "Could not load messages.");
        }
      })
      .catch(() => {
        if (isMounted) setActionError("Network error loading messages.");
      })
      .finally(() => {
        if (isMounted) setIsLoadingMessages(false);
      });

    return () => {
      isMounted = false;
    };
  }, [selectedMentee?.mentorshipId]);

  // PUSHER REAL-TIME WEBSOCKET SUBSCRIPTION & MEMORY LEAK CLEANUP
  useEffect(() => {
    if (!selectedMentee) return;

    const mentorshipId = selectedMentee.mentorshipId;
    const channelName = `private-chat-${mentorshipId}`;
    const pusher = getPusherClient();

    if (!pusher) {
      setIsConnected(false);
      return;
    }

    // Subscribe to private channel
    const channel = pusher.subscribe(channelName);

    channel.bind("pusher:subscription_succeeded", () => {
      setIsConnected(true);
    });

    channel.bind("pusher:subscription_error", () => {
      setIsConnected(false);
    });

    // Listen for new-message broadcast
    channel.bind("new-message", (incoming: ChatMessageItem) => {
      setMessages((prev) => {
        // Prevent duplicate append if message was optimistically added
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

    // MEMORY LEAK PREVENTION: Cleanup subscription on unmount or mentorshipId switch
    return () => {
      channel.unbind_all();
      pusher.unsubscribe(channelName);
      setIsConnected(false);
    };
  }, [selectedMentee?.mentorshipId]);

  // AUTO-SYNC POLLING FALLBACK (Ensures instant sync when websocket is offline)
  useEffect(() => {
    if (!selectedMentee) return;
    const mentorshipId = selectedMentee.mentorshipId;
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
  }, [selectedMentee?.mentorshipId, isConnected]);

  // FILE ATTACHMENT SELECTION (Local first, upload on send)
  const stageAttachmentFile = (file: File) => {
    if (!selectedMentee) return;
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

  // EDIT & DELETE HANDLERS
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

  // OPTIMISTIC MESSAGE TRANSMISSION + UPLOAD
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedMentee || isSending) return;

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
    const mentorshipId = selectedMentee.mentorshipId;

    // 1. Instant Optimistic UI Update (Shows local preview immediately)
    const optimisticMessage: ChatMessageItem = {
      id: tempId,
      mentorshipId,
      senderId: currentUserId,
      senderRole: "mentor",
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
    if (typeof window !== "undefined" && selectedMentee?.mentorshipId) {
      try {
        localStorage.removeItem(`alma_chat_draft_${selectedMentee.mentorshipId}`);
      } catch {}
    }
    setPendingAttachment(null);
    setIsSending(true);

    try {
      let uploadedAttachmentData = undefined;

      // 2. Upload to Cloudinary when Mentor clicks Send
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
        // Replace temporary optimistic message with authoritative MongoDB document
        const authoritative = res.message;
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...authoritative, isUploading: false } : m))
        );
      } else {
        // Rollback on server failure
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        alert(res.error || "Failed to send message. Please try again.");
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

  const filteredMentees = initialMentees.filter((m) =>
    m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    m.major.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div
      className={
        compactDrawer
          ? "h-full flex flex-col bg-[#FAF6F0] overflow-hidden"
          : "alma-enter h-[calc(100vh-6.5rem)] flex flex-col bg-[#FAF6F0] rounded-2xl border border-[#E6DDD0] overflow-hidden shadow-[0_1px_2px_rgba(34,20,43,0.04)]"
      }
    >
      {/* Compact Drawer Horizontal Channel & Mentee Strip */}
      {compactDrawer && (
        <div className="bg-white border-b border-[#E6DDD0] px-4 py-2.5 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0">
          {initialMentees.map((mentee) => {
            const isSelected =
              activeChannel === "mentee" &&
              selectedMentee?.mentorshipId === mentee.mentorshipId;
            return (
              <button
                key={mentee.mentorshipId}
                type="button"
                onClick={() => {
                  setSelectedMentee(mentee);
                  setActiveChannel("mentee");
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition-all cursor-pointer shrink-0 ${
                  isSelected
                    ? "bg-deep text-parchment border-deep"
                    : "bg-[#FAF6F0] text-body border-[#E6DDD0] hover:text-deep hover:bg-white"
                }`}
              >
                {mentee.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setActiveChannel("broadcast")}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition-all cursor-pointer shrink-0 ${
              activeChannel === "broadcast"
                ? "bg-primary-600 text-white border-primary-600"
                : "bg-[#FAF6F0] text-body border-[#E6DDD0] hover:text-deep hover:bg-white"
            }`}
          >
            All mentees
          </button>
          <button
            type="button"
            onClick={() => setActiveChannel("officer_announcements")}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition-all cursor-pointer shrink-0 ${
              activeChannel === "officer_announcements"
                ? "bg-deep text-parchment border-deep"
                : "bg-[#FAF6F0] text-body border-[#E6DDD0] hover:text-deep hover:bg-white"
            }`}
          >
            Notices{unreadAnnouncementCount > 0 ? ` (${unreadAnnouncementCount})` : ""}
          </button>
          <button
            type="button"
            onClick={() => setActiveChannel("grievance")}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition-all cursor-pointer shrink-0 ${
              activeChannel === "grievance"
                ? "bg-rose-600 text-white border-rose-600"
                : "bg-rose-50/70 text-rose-800 border-rose-200 hover:bg-rose-100/70"
            }`}
          >
            Grievance
          </button>
        </div>
      )}

      {/* Main 2-Pane Chat Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Pane: Active Mentees & Channels (Desktop full view) */}
        {!compactDrawer && (
          <aside className="w-72 sm:w-80 border-r border-[#E6DDD0] bg-white flex flex-col shrink-0">
            <div className="p-4 border-b border-[#EFE7DA] space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold font-serif text-deep">Messages</h2>
                <span className="text-xs text-muted tabular-nums">
                  {initialMentees.length} paired
                </span>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  placeholder="Search mentee..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-h-[38px] pl-8 pr-3 py-1.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-xs text-deep placeholder:text-muted focus:bg-white focus:outline-none focus:border-primary-600 transition-colors"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#EFE7DA]">
              {filteredMentees.length > 0 ? (
                filteredMentees.map((mentee) => {
                  const isSelected =
                    activeChannel === "mentee" &&
                    selectedMentee?.mentorshipId === mentee.mentorshipId;
                  const initials = mentee.name
                    .split(" ")
                    .map((n) => n[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase();

                  return (
                    <button
                      key={mentee.mentorshipId}
                      type="button"
                      onClick={() => {
                        setSelectedMentee(mentee);
                        setActiveChannel("mentee");
                      }}
                      className={`w-full p-3.5 text-left flex items-start gap-3 transition-all duration-150 cursor-pointer border-l-[3.5px] ${
                        isSelected
                          ? "bg-[#FAF4EC] border-l-primary-600"
                          : "hover:bg-[#FAF6F0]/80 border-l-transparent"
                      }`}
                    >
                      {mentee.avatarUrl ? (
                        <div className="relative w-9 h-9 rounded-xl overflow-hidden border border-[#E6DDD0] shrink-0">
                          <Image src={mentee.avatarUrl} alt={mentee.name} fill className="object-cover" sizes="36px" />
                        </div>
                      ) : (
                        <div className="w-9 h-9 rounded-xl bg-[#EFE7DA] border border-[#E6DDD0] flex items-center justify-center font-serif font-semibold text-deep text-xs shrink-0">
                          {initials}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-0.5 gap-2">
                          <p className="text-xs font-semibold text-deep truncate">
                            {mentee.name}
                          </p>
                          <span className="text-[10px] text-muted font-mono tabular-nums shrink-0">
                            {mentee.lastMessageTime || "Active"}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted truncate">{mentee.major}</p>
                        {mentee.lastMessage && (
                          <p className="text-[11px] text-body truncate mt-0.5">
                            {mentee.lastMessage}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="p-6 text-center text-xs text-muted space-y-1">
                  <p className="font-medium text-deep">No mentees matched</p>
                  <p className="text-[11px]">Accept intro requests to unlock chat.</p>
                </div>
              )}

              {/* Utility Channels */}
              <div className="py-1.5 bg-[#FAF6F0]/45">
                <button
                  type="button"
                  onClick={() => setActiveChannel("broadcast")}
                  className={`w-full px-3.5 py-2.5 text-left flex items-center gap-3 transition-colors cursor-pointer border-l-[3.5px] ${
                    activeChannel === "broadcast"
                      ? "bg-[#FAF4EC] border-l-primary-600 text-deep"
                      : "hover:bg-white/80 border-l-transparent text-body"
                  }`}
                >
                  <Volume2 className="w-4 h-4 text-primary-700 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-deep truncate">All mentees broadcast</p>
                    <p className="text-[11px] text-muted truncate">Announcements &amp; polls</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveChannel("officer_announcements")}
                  className={`w-full px-3.5 py-2.5 text-left flex items-center gap-3 transition-colors cursor-pointer border-l-[3.5px] ${
                    activeChannel === "officer_announcements"
                      ? "bg-[#FAF4EC] border-l-deep text-deep"
                      : "hover:bg-white/80 border-l-transparent text-body"
                  }`}
                >
                  <Megaphone className="w-4 h-4 text-deep shrink-0" />
                  <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-deep truncate">Office notices</span>
                    {unreadAnnouncementCount > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-primary-600 text-white text-[10px] font-semibold inline-flex items-center justify-center tabular-nums">
                        {unreadAnnouncementCount}
                      </span>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveChannel("grievance")}
                  className={`w-full px-3.5 py-2.5 text-left flex items-center gap-3 transition-colors cursor-pointer border-l-[3.5px] ${
                    activeChannel === "grievance"
                      ? "bg-rose-50/70 border-l-rose-600 text-rose-900"
                      : "hover:bg-white/80 border-l-transparent text-body"
                  }`}
                >
                  <MessageSquareWarning className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="text-xs font-medium truncate">Alumni office grievance</span>
                </button>
              </div>
            </div>
          </aside>
        )}

        {/* Right Pane: Active Thread or Channel Panel */}
        <section className="flex-1 flex flex-col overflow-hidden">
          {activeChannel === "officer_announcements" ? (
            <OfficerAnnouncementsPanel
              initialBroadcasts={officerBroadcasts}
              onBroadcastsChange={setOfficerBroadcasts}
            />
          ) : activeChannel === "grievance" ? (
            <FormalGrievancePanel />
          ) : activeChannel === "broadcast" ? (
            <MentorBroadcastFeed
              mentorId={currentUserId}
              activeMenteesCount={initialMentees.length}
            />
          ) : selectedMentee ? (
            <>
              {/* Clean Editorial Conversation Header */}
              <div className="px-4 sm:px-5 py-3 bg-white border-b border-[#E6DDD0] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  {selectedMentee.avatarUrl ? (
                    <div className="relative w-9 h-9 rounded-xl overflow-hidden border border-[#E6DDD0] shrink-0">
                      <Image src={selectedMentee.avatarUrl} alt={selectedMentee.name} fill className="object-cover" sizes="36px" />
                    </div>
                  ) : (
                    <div className="w-9 h-9 rounded-xl bg-[#EFE7DA] border border-[#E6DDD0] text-deep font-serif font-semibold text-xs flex items-center justify-center shrink-0">
                      {selectedMentee.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold font-serif text-deep leading-tight truncate">
                      {selectedMentee.name}
                    </h3>
                    <p className="text-xs text-muted truncate">
                      {selectedMentee.major}
                      {isConnected ? " · Live" : ""}
                    </p>
                  </div>
                </div>

                {unreadAnnouncementCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveChannel("officer_announcements")}
                    className="text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 cursor-pointer shrink-0"
                  >
                    {unreadAnnouncementCount} office notice
                    {unreadAnnouncementCount === 1 ? "" : "s"}
                  </button>
                )}
              </div>

              <ChatThreadViewport
                messages={messages}
                currentUserRole="mentor"
                peerName={selectedMentee.name}
                isLoading={isLoadingMessages}
                starterPrompts={MENTOR_STARTER_PROMPTS}
                onStarterPromptClick={handleInputChange}
                onStartEdit={handleStartEdit}
                onDeleteMessage={handleDeleteMessage}
                onFileDropped={stageAttachmentFile}
              />

              <ChatComposerBar
                value={inputValue}
                onChange={handleInputChange}
                onSubmit={handleSendMessage}
                placeholder={`Message ${selectedMentee.name}...`}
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
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-11 h-11 rounded-full bg-white border border-[#E6DDD0] text-primary-700 flex items-center justify-center">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-semibold font-serif text-deep">
                  No active mentee conversations
                </h3>
                <p className="text-xs text-body max-w-sm leading-relaxed">
                  Accept a student request to unlock your private in-platform conversation channel.
                </p>
              </div>
              <Link
                href="/mentor/requests"
                className="min-h-[40px] inline-flex items-center px-5 py-2 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium transition-colors"
              >
                View requests
              </Link>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
