"use client";

import React, { useState, useEffect } from "react";
import { createTaskAction } from "@/actions/tasks";
import { MultiStepModal } from "@/components/shared/multi-step-modal";

interface AddMenteeTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  mentee: {
    id: string;
    name: string;
    mentorshipId?: string;
  } | null;
  onSuccess?: (taskTitle: string) => void;
}

const TASK_STEPS = [
  { id: "focus", label: "Milestone" },
  { id: "deadline", label: "Deadline" },
];

function offsetDateIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function AddMenteeTaskModal({
  isOpen,
  onClose,
  mentee,
  onSuccess,
}: AddMenteeTaskModalProps) {
  const [step, setStep] = useState(0);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setStep(0);
      setTaskTitle("");
      setTaskDescription("");
      setDueDate(offsetDateIso(4));
      setFormError(null);
      setSuccessMsg(null);
    }
  }, [isOpen]);

  if (!isOpen || !mentee) return null;

  const handleStepChange = (nextStep: number) => {
    setFormError(null);
    if (nextStep > step && step === 0 && !taskTitle.trim()) {
      setFormError("Enter a milestone title to continue.");
      return;
    }
    setStep(nextStep);
  };

  const handleSubmit = async () => {
    setFormError(null);
    const trimmedTitle = taskTitle.trim();
    if (!trimmedTitle || !dueDate) {
      setFormError("Task title and due date are required.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await createTaskAction({
        title: trimmedTitle,
        description: taskDescription.trim() || undefined,
        dueDate,
        studentId: mentee.id,
        mentorshipId: mentee.mentorshipId,
        addedBy: "mentor",
      });

      if (!res.success) {
        setFormError(res.error || "Failed to create task. Please try again.");
        return;
      }

      setSuccessMsg(`Milestone assigned to ${mentee.name}.`);
      setTimeout(() => {
        onClose();
        if (onSuccess) onSuccess(trimmedTitle);
      }, 650);
    } catch {
      setFormError("An unexpected error occurred. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <MultiStepModal
      isOpen={isOpen}
      onClose={onClose}
      title="Assign milestone"
      subtitle={`For ${mentee.name} (+20 reputation pts upon completion)`}
      steps={TASK_STEPS}
      currentStep={step}
      onStepChange={handleStepChange}
      isSubmitting={isSubmitting}
      submitLabel="Assign milestone"
      onSubmit={handleSubmit}
      error={formError}
      successMessage={successMsg}
      maxWidthClass="max-w-lg"
    >
      {step === 0 && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-deep">
              Task title *
            </label>
            <input
              type="text"
              required
              disabled={isSubmitting}
              placeholder="e.g., Implement Redis caching benchmark"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-sm text-deep focus:bg-white focus:outline-none focus:border-deep"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-deep">
              Guidance or context (optional)
            </label>
            <textarea
              rows={3}
              disabled={isSubmitting}
              placeholder="Key focus areas or expectations before the next check-in..."
              value={taskDescription}
              onChange={(e) => setTaskDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-xs text-deep focus:bg-white focus:outline-none focus:border-deep resize-none"
            />
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: "+2 days", days: 2 },
              { label: "+4 days", days: 4 },
              { label: "+1 week", days: 7 },
              { label: "+2 weeks", days: 14 },
            ].map((opt) => {
              const val = offsetDateIso(opt.days);
              return (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setDueDate(val)}
                  className={`px-3 py-1.5 rounded-full border text-xs transition-colors cursor-pointer ${
                    dueDate === val
                      ? "bg-deep text-parchment border-deep font-medium"
                      : "bg-[#FAF6F0] border-[#E6DDD0] text-body hover:text-deep"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-deep">
              Due date *
            </label>
            <input
              type="date"
              required
              disabled={isSubmitting}
              min={offsetDateIso(0)}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-xs font-mono text-deep focus:bg-white focus:outline-none focus:border-deep"
            />
          </div>

          <p className="text-xs text-body pt-2 border-t border-[#EFE7DA] tabular-nums">
            Assigning <strong className="font-medium text-deep">{taskTitle}</strong> to {mentee.name} due{" "}
            {dueDate
              ? new Date(`${dueDate}T12:00:00`).toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })
              : ""}
            .
          </p>
        </div>
      )}
    </MultiStepModal>
  );
}
