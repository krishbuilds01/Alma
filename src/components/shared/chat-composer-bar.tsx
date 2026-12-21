"use client";

import React, { useEffect, useRef } from "react";
import { Check, Crop, FileText, Paperclip, Pencil, Send, X } from "lucide-react";
import { formatAttachmentBytes } from "@/lib/chat-attachments";

export interface PendingChatAttachment {
  file: File;
  previewUrl?: string;
  isImage: boolean;
}

interface ChatComposerBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (e?: React.FormEvent) => void;
  placeholder: string;
  isSending: boolean;
  editingMessage: { id: string; text: string } | null;
  onCancelEdit: () => void;
  pendingAttachment: PendingChatAttachment | null;
  onRemoveAttachment: () => void;
  onOpenCropModal: () => void;
  onFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  actionError: string | null;
  onDismissError: () => void;
}

export function ChatComposerBar({
  value,
  onChange,
  onSubmit,
  placeholder,
  isSending,
  editingMessage,
  onCancelEdit,
  pendingAttachment,
  onRemoveAttachment,
  onOpenCropModal,
  onFileSelect,
  actionError,
  onDismissError,
}: ChatComposerBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (
        !isSending &&
        (editingMessage ? value.trim() : value.trim() || pendingAttachment)
      ) {
        onSubmit();
      }
    }
  };

  const canSubmit = Boolean(
    !isSending &&
      (editingMessage ? value.trim() : value.trim() || pendingAttachment)
  );

  return (
    <div className="px-3.5 sm:px-5 py-3 bg-white border-t border-[#E6DDD0] shrink-0">
      <div className="max-w-4xl mx-auto space-y-2.5">
        {actionError && (
          <div className="alma-step-enter px-3 py-2 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="p-1 text-rose-600 hover:text-rose-800 cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {editingMessage && (
          <div className="alma-step-enter px-3.5 py-2 bg-[#FAF4EC] border border-[#E6DDD0] rounded-xl flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Pencil className="w-3.5 h-3.5 text-primary-700 shrink-0" />
              <p className="truncate text-deep">
                <span className="font-medium">Editing:</span>{" "}
                <span className="text-body italic">&ldquo;{editingMessage.text}&rdquo;</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onCancelEdit}
              className="text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 cursor-pointer shrink-0"
            >
              Cancel
            </button>
          </div>
        )}

        {!editingMessage && pendingAttachment && (
          <div className="alma-step-enter p-2.5 bg-[#FAF6F0] rounded-xl border border-[#E6DDD0] flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              {pendingAttachment.previewUrl ? (
                <div className="relative w-10 h-10 rounded-lg overflow-hidden border border-[#E6DDD0] shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pendingAttachment.previewUrl}
                    alt={pendingAttachment.file.name}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="w-10 h-10 rounded-lg bg-[#EFE7DA] text-deep flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0">
                <p className="font-medium text-deep truncate text-xs">
                  {pendingAttachment.file.name}
                </p>
                <p className="text-[11px] text-muted font-mono tabular-nums">
                  {formatAttachmentBytes(pendingAttachment.file.size)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {pendingAttachment.isImage && (
                <button
                  type="button"
                  onClick={onOpenCropModal}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E6DDD0] hover:bg-[#FAF4EC] text-deep font-medium text-[11px] transition-colors cursor-pointer"
                >
                  <Crop className="w-3 h-3 text-primary-700" />
                  <span>Crop</span>
                </button>
              )}
              <button
                type="button"
                onClick={onRemoveAttachment}
                aria-label="Remove attachment"
                className="p-1.5 rounded-full text-muted hover:text-deep hover:bg-[#EFE7DA] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <form
          onSubmit={onSubmit}
          className="flex items-end gap-2 bg-[#FAF6F0] border border-[#E6DDD0] rounded-2xl p-1.5 focus-within:bg-white focus-within:border-primary-600 transition-colors"
        >
          <input
            type="file"
            ref={fileInputRef}
            onChange={onFileSelect}
            accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.zip"
            className="hidden"
          />

          {!editingMessage && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isSending}
              aria-label="Attach image or document"
              title="Attach image or document"
              className="min-w-[38px] min-h-[38px] rounded-xl text-body hover:text-deep hover:bg-[#FAF4EC] flex items-center justify-center transition-colors disabled:opacity-45 cursor-pointer shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              editingMessage
                ? "Edit message... (Enter to save, Esc to cancel)"
                : pendingAttachment
                ? "Add an optional note..."
                : placeholder
            }
            disabled={isSending}
            className="flex-1 max-h-32 resize-none bg-transparent px-2 py-2 text-xs sm:text-sm text-deep placeholder:text-muted focus:outline-none disabled:opacity-60 leading-relaxed"
          />

          <button
            type="submit"
            disabled={!canSubmit}
            className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl text-white font-medium text-xs transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer active:scale-95 shrink-0 ${
              editingMessage
                ? "bg-deep hover:bg-plum"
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
    </div>
  );
}
