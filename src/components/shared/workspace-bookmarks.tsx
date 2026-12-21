"use client";

import React, { useRef } from "react";

export interface WorkspaceBookmarkItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  highlight?: boolean;
}

interface WorkspaceBookmarksProps<T extends string = string> {
  items: Array<WorkspaceBookmarkItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
}

/**
 * Editorial vertical bookmark navigation rail for workspace tabs.
 * Renders as a tactile stacked bookmark rail on desktop (lg+) and an
 * inline scrollable bookmark strip on smaller viewports.
 */
export function WorkspaceBookmarks<T extends string = string>({
  items,
  activeId,
  onSelect,
  ariaLabel,
}: WorkspaceBookmarksProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      nextIndex = (index + 1) % items.length;
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      nextIndex = (index - 1 + items.length) % items.length;
    } else if (e.key === "Home") {
      e.preventDefault();
      nextIndex = 0;
    } else if (e.key === "End") {
      e.preventDefault();
      nextIndex = items.length - 1;
    }

    if (nextIndex !== null) {
      const targetItem = items[nextIndex];
      if (targetItem) {
        onSelect(targetItem.id);
        buttonRefs.current[nextIndex]?.focus();
      }
    }
  };

  return (
    <nav
      role="tablist"
      aria-label={ariaLabel}
      className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible scrollbar-none pb-1 lg:pb-0 lg:sticky lg:top-24"
    >
      {items.map((tab, index) => {
        const isActive = activeId === tab.id;
        const showBadge = typeof tab.count === "number" && tab.count > 0;

        return (
          <button
            key={tab.id}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            type="button"
            onClick={() => onSelect(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={`group relative min-h-[44px] px-3.5 py-2.5 text-sm whitespace-nowrap shrink-0 flex items-center justify-between gap-2.5 transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 rounded-xl lg:rounded-l-md lg:rounded-r-2xl border border-b-[3px] lg:border-b lg:border-l-[3.5px] ${
              isActive
                ? "bg-white border-[#E6DDD0] border-b-primary-600 lg:border-b-[#E6DDD0] lg:border-l-primary-600 text-deep font-semibold shadow-[0_6px_16px_-10px_rgba(34,20,43,0.18)] lg:translate-x-1"
                : "bg-[#FAF6F0]/75 hover:bg-white/90 border-[#E6DDD0]/80 hover:border-[#D8CEC0] border-b-transparent lg:border-l-transparent lg:hover:border-l-primary-300 text-muted hover:text-deep font-medium lg:hover:translate-x-0.5"
            }`}
          >
            <span className="truncate">{tab.label}</span>

            {showBadge && (
              <span
                className={`min-w-[20px] h-5 px-1.5 rounded-full inline-flex items-center justify-center text-[11px] font-semibold leading-none tabular-nums transition-colors ${
                  tab.highlight
                    ? "bg-primary-600 text-white"
                    : isActive
                    ? "bg-[#FAF4EC] border border-[#E6DDD0] text-deep"
                    : "bg-[#EFE7DA]/85 text-body group-hover:bg-[#EFE7DA]"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
