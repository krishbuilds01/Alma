"use client";

import React, { useState } from "react";
import { Check, ChevronDown } from "lucide-react";

interface SessionPrepChecklistProps {
  items: string[];
  checkedMap: Record<number, boolean>;
  onToggle: (index: number) => void;
  defaultOpen?: boolean;
}

export function SessionPrepChecklist({
  items,
  checkedMap,
  onToggle,
  defaultOpen = false,
}: SessionPrepChecklistProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  if (!items || items.length === 0) return null;

  const doneCount = items.reduce(
    (count, _, idx) => (checkedMap[idx] ? count + 1 : count),
    0
  );
  const allReady = doneCount === items.length;

  return (
    <div className="pt-3 border-t border-[#EFE7DA]">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full min-h-[40px] flex items-center justify-between gap-3 text-left rounded-lg hover:bg-[#FAF6F0]/70 px-2 -mx-2 transition-colors cursor-pointer group"
      >
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-deep">
          <ChevronDown
            className={`w-3.5 h-3.5 text-muted group-hover:text-deep transition-transform duration-150 ${
              isOpen ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
          <span>Prep checklist</span>
        </span>

        <span
          className={`text-xs font-medium tabular-nums transition-colors ${
            allReady ? "text-primary-700" : "text-muted"
          }`}
        >
          {allReady ? "Ready" : `${doneCount}/${items.length}`}
        </span>
      </button>

      {isOpen && (
        <div className="alma-step-enter flex flex-wrap gap-2 pt-2.5">
          {items.map((label, idx) => {
            const checked = Boolean(checkedMap[idx]);
            return (
              <button
                key={idx}
                type="button"
                aria-pressed={checked}
                onClick={() => onToggle(idx)}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-2 transition-all cursor-pointer active:scale-[0.98] ${
                  checked
                    ? "bg-[#FAF4EC] border-primary-700/35 text-primary-700"
                    : "bg-[#FAF6F0]/80 border-[#E6DDD0] text-deep hover:bg-[#FAF4EC] hover:border-[#D8CEC0]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    checked
                      ? "bg-primary-700 text-white"
                      : "bg-white border border-[#C6BCAE]"
                  }`}
                >
                  {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </span>
                <span className={checked ? "line-through decoration-primary-700/45" : ""}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
