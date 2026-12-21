"use client";

import React, { useEffect } from "react";
import { X, AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { ModalPortal } from "./modal-portal";

export interface MultiStepConfig {
  id: string;
  label: string;
  description?: string;
}

interface MultiStepModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  steps: MultiStepConfig[];
  currentStep: number;
  onStepChange: (step: number) => void;
  canProceed?: boolean;
  isSubmitting?: boolean;
  submitLabel?: string;
  onSubmit: () => void;
  error?: string | null;
  successMessage?: string | null;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export function MultiStepModal({
  isOpen,
  onClose,
  title,
  subtitle,
  steps,
  currentStep,
  onStepChange,
  canProceed = true,
  isSubmitting = false,
  submitLabel = "Confirm",
  onSubmit,
  error,
  successMessage,
  maxWidthClass = "max-w-xl",
  children,
}: MultiStepModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const isFirstStep = currentStep === 0;
  const isLastStep = currentStep >= steps.length - 1;

  const handlePrimaryAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !canProceed) return;
    if (!isLastStep) {
      onStepChange(currentStep + 1);
      return;
    }
    onSubmit();
  };

  return (
    <ModalPortal>
      <div
        role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
    >
      {/* Clean Blurred Backdrop */}
      <div
        className="alma-backdrop-fade fixed inset-0 bg-deep/30 backdrop-blur-sm"
        onClick={() => !isSubmitting && onClose()}
        aria-hidden="true"
      />

      {/* Minimal Editorial Dialog */}
      <div
        className={`alma-pop-in relative z-10 w-full ${maxWidthClass} bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] overflow-hidden my-auto`}
      >
        {/* Header + Minimal Step Bar */}
        <div className="px-7 pt-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-2xl font-semibold font-serif text-deep tracking-tight">
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs text-muted mt-1 truncate">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 -mr-1.5 rounded-full text-muted hover:text-deep hover:bg-[#FAF6F0] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {steps.length > 1 && (
            <div className="flex items-center gap-6 border-b border-[#EFE7DA] mt-4">
              {steps.map((step, idx) => {
                const isCurrent = idx === currentStep;
                const isClickable = idx < currentStep && !isSubmitting;
                return (
                  <button
                    key={step.id}
                    type="button"
                    disabled={!isClickable}
                    onClick={() => isClickable && onStepChange(idx)}
                    className={`py-2.5 text-xs border-b-2 -mb-px transition-colors whitespace-nowrap ${
                      isCurrent
                        ? "border-primary-600 text-deep font-semibold"
                        : isClickable
                        ? "border-transparent text-primary-700 hover:text-deep font-medium cursor-pointer"
                        : "border-transparent text-muted font-medium cursor-default"
                    }`}
                  >
                    {step.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Form Body + Clean Action Footer */}
        <form onSubmit={handlePrimaryAction}>
          <div className="px-7 py-6 space-y-5 max-h-[70vh] overflow-y-auto">
            {successMessage && (
              <div className="alma-step-enter px-4 py-3 rounded-xl bg-[#FAF4EC] border border-[#E6DDD0] text-deep text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-primary-600 shrink-0" />
                <span className="font-medium">{successMessage}</span>
              </div>
            )}

            {error && (
              <div className="alma-step-enter px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{error}</span>
              </div>
            )}

            <div key={currentStep} className="alma-step-enter">
              {children}
            </div>
          </div>

          <div className="px-7 py-4 border-t border-[#EFE7DA] flex items-center justify-between gap-4">
            {isFirstStep ? (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="text-xs font-medium text-muted hover:text-deep transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => onStepChange(currentStep - 1)}
                className="text-xs font-medium text-body hover:text-deep transition-colors cursor-pointer disabled:opacity-50"
              >
                &larr; Back
              </button>
            )}

            <button
              type="submit"
              disabled={isSubmitting || !canProceed}
              className={`px-6 py-2.5 rounded-full text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                isLastStep
                  ? "bg-primary-600 hover:bg-primary-700 disabled:bg-[#EFE7DA] disabled:text-muted text-white"
                  : "bg-deep hover:bg-plum disabled:bg-[#EFE7DA] disabled:text-muted text-parchment"
              }`}
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {isLastStep
                  ? isSubmitting
                    ? "Saving..."
                    : submitLabel
                  : "Continue"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
    </ModalPortal>
  );
}
