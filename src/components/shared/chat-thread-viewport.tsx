"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  Copy,
  Download,
  ExternalLink,
  Paperclip,
  Pencil,
  Trash2,
} from "lucide-react";
import type { ChatMessageItem } from "@/actions/chat";
import {
  formatAttachmentBytes,
  getAttachmentDownloadUrl,
  getAttachmentViewUrl,
  getFileTypeInfo,
  isImageFile,
} from "@/lib/chat-attachments";
import { isMessageWithinEditWindow } from "@/lib/chat-governance";

interface ChatThreadViewportProps {
  messages: ChatMessageItem[];
  currentUserRole: "mentor" | "student";
  peerName: string;
  isLoading?: boolean;
  starterPrompts: string[];
  onStarterPromptClick: (prompt: string) => void;
  onStartEdit: (msg: ChatMessageItem) => void;
  onDeleteMessage: (msgId: string) => void;
  onFileDropped?: (file: File) => void;
}

function formatDayHeading(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Messages";

  const now = new Date();
  const targetMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round(
    (todayMidnight.getTime() - targetMidnight.getTime()) / (24 * 60 * 60 * 1000)
  );

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

function getCalendarDayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown";
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function ChatThreadViewport({
  messages,
  currentUserRole,
  peerName,
  isLoading = false,
  starterPrompts,
  onStarterPromptClick,
  onStartEdit,
  onDeleteMessage,
  onFileDropped,
}: ChatThreadViewportProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    endRef.current?.scrollIntoView({ behavior });
  };

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 220) {
      scrollToBottom("smooth");
    }
  }, [messages.length, isLoading]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 140);
  };

  const handleCopyText = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msgId);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === msgId ? null : prev));
      }, 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onFileDropped) return;
    if (e.dataTransfer?.types?.includes("Files")) {
      e.preventDefault();
      if (!isDraggingFile) setIsDraggingFile(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setIsDraggingFile(false);
    if (!onFileDropped) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      e.preventDefault();
      onFileDropped(file);
    }
  };

  return (
    <div
      className="relative flex-1 min-h-0 flex flex-col bg-[#FAF6F0]/55"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drag-and-drop overlay */}
      {isDraggingFile && (
        <div className="alma-pop-in absolute inset-3 z-20 rounded-2xl border-2 border-dashed border-primary-600 bg-[#FAF4EC]/90 backdrop-blur-sm flex flex-col items-center justify-center gap-2 pointer-events-none">
          <div className="w-11 h-11 rounded-full bg-white border border-[#E6DDD0] text-primary-600 flex items-center justify-center shadow-sm">
            <Paperclip className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-deep">Drop image or document to attach</p>
        </div>
      )}

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 px-4 sm:px-6 py-4 overflow-y-auto"
      >
        {isLoading ? (
          <div className="py-6 space-y-4 animate-pulse max-w-2xl mx-auto">
            <div className="h-12 w-3/5 rounded-2xl bg-[#EFE7DA]/80" />
            <div className="h-14 w-1/2 ml-auto rounded-2xl bg-[#EFE7DA]" />
            <div className="h-16 w-2/3 rounded-2xl bg-[#EFE7DA]/75" />
          </div>
        ) : messages.length === 0 ? (
          <div className="py-10 sm:py-14 max-w-md mx-auto text-center space-y-5">
            <div className="space-y-1.5">
              <h3 className="text-xl font-semibold font-serif text-deep">
                Start a conversation with {peerName}
              </h3>
              <p className="text-xs text-muted leading-relaxed">
                Share notes, review files, or pick a prompt below to get started.
              </p>
            </div>

            {starterPrompts.length > 0 && (
              <div className="flex flex-col gap-2">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onStarterPromptClick(prompt)}
                    className="min-h-[42px] px-4 py-2.5 rounded-2xl bg-white hover:bg-[#FAF4EC] border border-[#E6DDD0] hover:border-primary-600/45 text-xs font-medium text-deep text-left transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
                  >
                    &ldquo;{prompt}&rdquo;
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-4xl mx-auto pb-2">
            {messages.map((msg, idx) => {
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null;

              const dayKey = getCalendarDayKey(msg.createdAt);
              const prevDayKey = prevMsg ? getCalendarDayKey(prevMsg.createdAt) : null;
              const showDayDivider = idx === 0 || dayKey !== prevDayKey;

              const msgTimeMs = new Date(msg.createdAt).getTime();
              const prevTimeMs = prevMsg ? new Date(prevMsg.createdAt).getTime() : 0;
              const nextTimeMs = nextMsg ? new Date(nextMsg.createdAt).getTime() : 0;

              const sameGroupAsPrev =
                Boolean(prevMsg) &&
                !showDayDivider &&
                prevMsg?.senderRole === msg.senderRole &&
                !prevMsg?.isDeleted &&
                !msg.isDeleted &&
                msgTimeMs - prevTimeMs < 3 * 60 * 1000;

              const sameGroupAsNext =
                Boolean(nextMsg) &&
                getCalendarDayKey(nextMsg!.createdAt) === dayKey &&
                nextMsg?.senderRole === msg.senderRole &&
                !nextMsg?.isDeleted &&
                !msg.isDeleted &&
                nextTimeMs - msgTimeMs < 3 * 60 * 1000;

              const isFromMe = msg.senderRole === currentUserRole;
              const timeFormatted = new Date(msg.createdAt).toLocaleTimeString("en-US", {
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
              });
              const isImage = isImageFile(msg.fileType, msg.fileName, msg.fileUrl);
              const canEdit =
                isFromMe &&
                !msg.isDeleted &&
                !msg.isUploading &&
                !msg.id.startsWith("temp-") &&
                !msg.fileUrl &&
                Boolean(msg.content) &&
                isMessageWithinEditWindow(msg.createdAt);
              const isCopied = copiedId === msg.id;

              return (
                <React.Fragment key={msg.id}>
                  {showDayDivider && (
                    <div className="flex items-center gap-3 my-4 first:mt-1">
                      <div className="h-px flex-1 bg-[#EFE7DA]" />
                      <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#E6DDD0] text-[11px] font-medium text-muted">
                        {formatDayHeading(msg.createdAt)}
                      </span>
                      <div className="h-px flex-1 bg-[#EFE7DA]" />
                    </div>
                  )}

                  {msg.isDeleted ? (
                    <div
                      className={`alma-msg-in flex flex-col mt-3 ${
                        isFromMe ? "items-end" : "items-start"
                      }`}
                    >
                      <div
                        className={`max-w-md px-3.5 py-2 rounded-2xl text-xs italic flex items-center gap-2 select-none border border-dashed ${
                          isFromMe
                            ? "bg-[#FAF4EC] border-[#D8CEC0] text-muted"
                            : "bg-white/80 border-[#E6DDD0] text-muted"
                        }`}
                      >
                        <Ban className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {isFromMe ? "You deleted this message" : "This message was deleted"}
                        </span>
                      </div>
                      <span className="text-[10px] text-muted mt-1 font-mono tabular-nums px-1">
                        {timeFormatted}
                      </span>
                    </div>
                  ) : (
                    <div
                      className={`alma-msg-in flex flex-col ${
                        sameGroupAsPrev ? "mt-1" : "mt-3.5"
                      } ${isFromMe ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`group flex items-center gap-1.5 max-w-full ${
                          isFromMe ? "flex-row-reverse" : "flex-row"
                        }`}
                      >
                        {/* Bubble */}
                        <div
                          className={`max-w-md px-4 py-2.5 text-xs sm:text-sm leading-relaxed transition-shadow ${
                            isFromMe
                              ? `bg-deep text-parchment shadow-[0_1px_2px_rgba(34,20,43,0.12)] ${
                                  sameGroupAsPrev ? "rounded-2xl" : "rounded-2xl rounded-tr-sm"
                                }`
                              : `bg-white border border-[#E6DDD0] text-deep shadow-[0_1px_2px_rgba(34,20,43,0.03)] ${
                                  sameGroupAsPrev ? "rounded-2xl" : "rounded-2xl rounded-tl-sm"
                                }`
                          }`}
                        >
                          {msg.content && (
                            <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                          )}

                          {msg.fileUrl && (
                            <div
                              className={
                                msg.content
                                  ? `mt-2 pt-2 border-t ${
                                      isFromMe ? "border-white/15" : "border-[#EFE7DA]"
                                    }`
                                  : ""
                              }
                            >
                              {isImage ? (
                                <div className="relative group/img rounded-xl overflow-hidden border border-[#E6DDD0] bg-deep/5">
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

                                  {msg.isUploading && (
                                    <div className="absolute inset-0 bg-deep/60 backdrop-blur-[2px] flex flex-col items-center justify-center z-10">
                                      <div className="relative w-11 h-11 rounded-full bg-deep/90 border border-white/25 flex items-center justify-center text-white shadow-lg">
                                        <ArrowUp className="w-4 h-4 animate-bounce" />
                                      </div>
                                      <span className="text-[10px] font-medium text-white mt-1.5">
                                        Uploading...
                                      </span>
                                    </div>
                                  )}

                                  {!msg.isUploading && (
                                    <a
                                      href={getAttachmentDownloadUrl(msg.fileUrl, msg.fileName)}
                                      download={msg.fileName || "image"}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="absolute top-2 right-2 p-1.5 rounded-full bg-deep/80 hover:bg-deep text-white opacity-0 group-hover/img:opacity-100 transition-opacity shadow-md"
                                      title="Download image"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </div>
                              ) : (
                                (() => {
                                  const fileInfo = getFileTypeInfo(msg.fileName, msg.fileType);
                                  const downloadUrl = getAttachmentDownloadUrl(
                                    msg.fileUrl,
                                    msg.fileName
                                  );

                                  return (
                                    <div
                                      className={`flex items-center gap-3 p-2.5 rounded-xl border ${
                                        isFromMe
                                          ? "bg-white/10 border-white/20 text-parchment"
                                          : "bg-[#FAF6F0] border-[#E6DDD0] text-deep"
                                      }`}
                                    >
                                      <div
                                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border text-[10px] font-bold tracking-wider ${
                                          isFromMe
                                            ? "bg-white/15 border-white/25 text-white"
                                            : "bg-[#FAF4EC] border-[#E6DDD0] text-primary-700"
                                        }`}
                                      >
                                        {fileInfo.badge}
                                      </div>

                                      <div className="flex-1 min-w-0">
                                        <p className="text-xs font-medium truncate">
                                          {msg.fileName || "Attachment"}
                                        </p>
                                        <p
                                          className={`text-[10px] font-mono tabular-nums ${
                                            isFromMe ? "text-white/70" : "text-muted"
                                          }`}
                                        >
                                          {msg.fileSize ? formatAttachmentBytes(msg.fileSize) : ""}
                                        </p>
                                      </div>

                                      {!msg.isUploading && (
                                        <div className="flex items-center gap-1 shrink-0">
                                          <a
                                            href={getAttachmentViewUrl(msg.fileUrl, msg.fileName)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className={`p-1.5 rounded-lg transition-colors ${
                                              isFromMe
                                                ? "hover:bg-white/15 text-white/85"
                                                : "hover:bg-white text-body hover:text-deep"
                                            }`}
                                            title="Open attachment"
                                          >
                                            <ExternalLink className="w-3.5 h-3.5" />
                                          </a>
                                          <a
                                            href={downloadUrl}
                                            download={msg.fileName || "file"}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className={`p-1.5 rounded-lg transition-colors ${
                                              isFromMe
                                                ? "hover:bg-white/15 text-white/85"
                                                : "hover:bg-white text-body hover:text-deep"
                                            }`}
                                            title="Download file"
                                          >
                                            <Download className="w-3.5 h-3.5" />
                                          </a>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })()
                              )}
                            </div>
                          )}
                        </div>

                        {/* Interactive Floating Quick Actions */}
                        {!msg.isUploading && (
                          <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 flex items-center gap-0.5 bg-white/95 border border-[#E6DDD0] rounded-full px-1 py-0.5 shadow-sm shrink-0">
                            {msg.content && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(msg.id, msg.content ?? "")}
                                aria-label="Copy message"
                                title={isCopied ? "Copied" : "Copy text"}
                                className="p-1.5 rounded-full text-muted hover:text-deep hover:bg-[#FAF4EC] transition-colors cursor-pointer"
                              >
                                {isCopied ? (
                                  <Check className="w-3 h-3 text-primary-700" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => onStartEdit(msg)}
                                aria-label="Edit message"
                                title="Edit message"
                                className="p-1.5 rounded-full text-muted hover:text-deep hover:bg-[#FAF4EC] transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                            {isFromMe && (
                              <button
                                type="button"
                                onClick={() => onDeleteMessage(msg.id)}
                                aria-label="Delete message"
                                title="Delete for everyone"
                                className="p-1.5 rounded-full text-muted hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {!sameGroupAsNext && (
                        <div className="flex items-center gap-1 text-[10px] text-muted mt-1 font-mono tabular-nums px-1">
                          <span>{timeFormatted}</span>
                          {msg.isEdited && (
                            <span className="font-sans italic">&middot; Edited</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </React.Fragment>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {/* Floating Jump-to-Latest Pill when scrolled up */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom("smooth")}
          className="alma-pop-in absolute bottom-3 left-1/2 -translate-x-1/2 z-10 min-h-[34px] px-3.5 py-1.5 rounded-full bg-white/95 hover:bg-white border border-[#E6DDD0] shadow-md text-xs font-medium text-deep inline-flex items-center gap-1.5 transition-transform active:scale-95 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
        >
          <span>Jump to latest</span>
          <ArrowDown className="w-3.5 h-3.5 text-primary-700" />
        </button>
      )}
    </div>
  );
}
