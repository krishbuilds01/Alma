"use client";

import React, { useState, useEffect, useRef } from "react";
import { X, Plus, Trash2, BarChart2, Loader2, AlertCircle, Check } from "lucide-react";
import { createBroadcastAction, BroadcastItem } from "@/actions/broadcast";

export interface CreatePollModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (broadcast: BroadcastItem) => void;
}

export function CreatePollModal({ isOpen, onClose, onSuccess }: CreatePollModalProps) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [allowMultipleAnswers, setAllowMultipleAnswers] = useState(false);
  const [announcementText, setAnnouncementText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const onCloseRef = useRef(onClose);
  const isSubmittingRef = useRef(isSubmitting);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  // Reset form state strictly on a false -> true open transition (never on parent re-renders or submit errors)
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setQuestion("");
      setOptions(["", ""]);
      setAllowMultipleAnswers(false);
      setAnnouncementText("");
      setErrorMessage(null);
      setIsSubmitting(false);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  // Manage body scroll lock and Escape key dismissal independently
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmittingRef.current) {
        onCloseRef.current();
      }
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleOptionChange = (idx: number, val: string) => {
    const updated = [...options];
    updated[idx] = val;
    setOptions(updated);
    if (errorMessage) setErrorMessage(null);
  };

  const handleAddOption = () => {
    if (options.length < 8) {
      setOptions([...options, ""]);
    }
  };

  const handleRemoveOption = (idx: number) => {
    if (options.length > 2) {
      setOptions(options.filter((_, i) => i !== idx));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage(null);

    const trimmedQuestion = question.trim();
    if (!trimmedQuestion) {
      setErrorMessage("Please enter a question for your poll.");
      return;
    }

    const validOptions = options.map((o) => o.trim()).filter((o) => o.length > 0);
    if (validOptions.length < 2) {
      setErrorMessage("Please provide at least 2 non-empty options.");
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await createBroadcastAction({
        content: announcementText.trim() || undefined,
        poll: {
          question: trimmedQuestion,
          options: validOptions,
          allowMultipleAnswers,
        },
      });

      if (!res.success || !res.broadcast) {
        setErrorMessage(res.error || "Failed to create poll. Please try again.");
        setIsSubmitting(false);
        return;
      }

      setIsSubmitting(false);
      onSuccess?.(res.broadcast);
      onClose();
    } catch {
      setErrorMessage("Network error while creating poll. Please try again.");
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div className="bg-white rounded-3xl border border-stone-200/90 shadow-2xl max-w-lg w-full overflow-hidden animate-scaleIn transition-all flex flex-col max-h-[90vh]">
        {/* Modal Top Bar */}
        <div className="flex items-center justify-between px-6 pt-6 pb-3 border-b border-stone-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0 shadow-2xs">
              <BarChart2 className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <span className="uppercase tracking-widest text-[10px] font-semibold text-amber-700 font-mono">
                MENTOR BROADCAST
              </span>
              <h2 className="text-lg font-bold font-serif text-stone-900 leading-snug">
                Create Poll
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-8 h-8 rounded-full border border-stone-200 hover:bg-stone-100 flex items-center justify-center text-stone-400 hover:text-stone-700 transition-colors disabled:opacity-50 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="px-6 py-4 space-y-4 overflow-y-auto flex-1">
          {/* Optional context note */}
          <div>
            <label htmlFor="poll-announcement" className="block text-xs font-semibold text-stone-700 mb-1">
              Accompanying Message <span className="text-stone-400 font-normal">(optional)</span>
            </label>
            <textarea
              id="poll-announcement"
              rows={2}
              value={announcementText}
              onChange={(e) => setAnnouncementText(e.target.value)}
              disabled={isSubmitting}
              placeholder="e.g. Hey everyone, please vote on this so we can finalize our schedule..."
              className="w-full px-3.5 py-2 rounded-xl border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all resize-none disabled:bg-stone-50"
            />
          </div>

          {/* Poll Question */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="poll-question" className="block text-xs font-semibold text-stone-800">
                Poll Question <span className="text-rose-500 font-bold">*</span>
              </label>
              <span className="text-[10px] text-stone-400 font-mono">{question.trim().length}/300</span>
            </div>
            <input
              id="poll-question"
              type="text"
              maxLength={300}
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              disabled={isSubmitting}
              required
              placeholder="e.g. Which topic should we cover in our next group session?"
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all disabled:bg-stone-50 font-medium"
            />
          </div>

          {/* Options List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-stone-800">
                Options <span className="text-rose-500 font-bold">*</span>{" "}
                <span className="text-stone-400 font-normal">({options.length}/8)</span>
              </label>
              <span className="text-[10px] text-stone-400">Min 2 required</span>
            </div>

            <div className="space-y-2">
              {options.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-stone-100 text-stone-500 flex items-center justify-center text-[10px] font-mono font-semibold shrink-0">
                    {idx + 1}
                  </div>
                  <input
                    type="text"
                    maxLength={200}
                    value={opt}
                    onChange={(e) => handleOptionChange(idx, e.target.value)}
                    disabled={isSubmitting}
                    placeholder={`Option ${idx + 1}`}
                    className="flex-1 px-3 py-2 rounded-xl border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all disabled:bg-stone-50"
                  />
                  {options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      disabled={isSubmitting}
                      className="w-8 h-8 rounded-xl border border-stone-200 hover:bg-rose-50 hover:border-rose-200 text-stone-400 hover:text-rose-600 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                      title="Remove option"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {options.length < 8 && (
              <button
                type="button"
                onClick={handleAddOption}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-stone-300 hover:border-amber-500 hover:bg-amber-50/50 text-stone-600 hover:text-amber-800 text-xs font-medium transition-all mt-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Option</span>
              </button>
            )}
          </div>

          {/* Toggle: Allow multiple answers */}
          <div className="pt-2 border-t border-stone-100 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-stone-800">Allow multiple answers</p>
              <p className="text-[11px] text-stone-500">Mentees can select more than one option</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={allowMultipleAnswers}
              onClick={() => setAllowMultipleAnswers(!allowMultipleAnswers)}
              disabled={isSubmitting}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                allowMultipleAnswers ? "bg-amber-600" : "bg-stone-200"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                  allowMultipleAnswers ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          {/* Error Message */}
          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Actions */}
          <div className="pt-3 border-t border-stone-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !question.trim() || options.filter((o) => o.trim()).length < 2}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-xs hover:shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Launching Poll...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Launch Poll to Mentees</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
