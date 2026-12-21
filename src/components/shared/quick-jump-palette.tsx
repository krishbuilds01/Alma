"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, Search, X } from "lucide-react";
import { useChatDrawer } from "./chat-drawer";
import { ModalPortal } from "./modal-portal";

export type QuickJumpRole = "mentor" | "student" | "officer";

export interface QuickJumpActionItem {
  id: string;
  label: string;
  hint: string;
  section: "Navigate" | "Actions";
  keywords: string;
  href?: string;
  eventDetail?: { type: string; payload?: string };
  opensChat?: boolean;
}

const MENTOR_ITEMS: QuickJumpActionItem[] = [
  {
    id: "mentor-schedule",
    label: "Schedule a mentoring session",
    hint: "Open session clock & agenda modal",
    section: "Actions",
    keywords: "schedule session meeting calendar clock call",
    href: "/mentor/dashboard",
    eventDetail: { type: "mentor-schedule" },
  },
  {
    id: "mentor-chat",
    label: "Open Chat drawer",
    hint: "Message active mentees",
    section: "Actions",
    keywords: "chat messages inbox dm mentee",
    opensChat: true,
    href: "/mentor/chat",
  },
  {
    id: "mentor-overview",
    label: "Overview",
    hint: "Next session, mentees & tasks",
    section: "Navigate",
    keywords: "overview dashboard home tasks",
    href: "/mentor/dashboard",
    eventDetail: { type: "mentor-tab", payload: "overview" },
  },
  {
    id: "mentor-mentees",
    label: "Active Mentees",
    hint: "Roster, progress & dossiers",
    section: "Navigate",
    keywords: "mentees roster students progress dossier",
    href: "/mentor/dashboard?tab=mentees",
    eventDetail: { type: "mentor-tab", payload: "mentees" },
  },
  {
    id: "mentor-requests",
    label: "Requests Queue",
    hint: "Review student introductions",
    section: "Navigate",
    keywords: "requests introductions queue accept decline",
    href: "/mentor/dashboard?tab=requests",
    eventDetail: { type: "mentor-tab", payload: "requests" },
  },
  {
    id: "mentor-sessions",
    label: "Sessions & Materials",
    hint: "Upcoming calls, history & notes",
    section: "Navigate",
    keywords: "sessions meetings history notes materials",
    href: "/mentor/dashboard?tab=sessions",
    eventDetail: { type: "mentor-tab", payload: "sessions" },
  },
  {
    id: "mentor-jobs",
    label: "Job Board & Referrals",
    hint: "Post roles & review student referrals",
    section: "Navigate",
    keywords: "jobs referrals opportunities hiring",
    href: "/mentor/jobs",
  },
  {
    id: "mentor-profile",
    label: "Profile & Availability",
    hint: "Capacity limits, topics & bio",
    section: "Navigate",
    keywords: "profile bio availability capacity settings",
    href: "/mentor/profile",
  },
];

const STUDENT_ITEMS: QuickJumpActionItem[] = [
  {
    id: "student-find-mentors",
    label: "Find Verified Mentors",
    hint: "Filter alumni by skills & open seats",
    section: "Actions",
    keywords: "find mentors discover search alumni matching",
    href: "/student/mentors",
  },
  {
    id: "student-chat",
    label: "Open Chat drawer",
    hint: "Message your mentor directly",
    section: "Actions",
    keywords: "chat messages inbox mentor",
    opensChat: true,
  },
  {
    id: "student-overview",
    label: "Overview",
    hint: "Next call, connections & tasks",
    section: "Navigate",
    keywords: "overview dashboard home tasks",
    href: "/student/dashboard",
    eventDetail: { type: "student-tab", payload: "overview" },
  },
  {
    id: "student-mentorship",
    label: "My Mentorship Hub",
    hint: "Shared goals, notes & session ratings",
    section: "Navigate",
    keywords: "mentorship hub goals notes sessions",
    href: "/student/dashboard?tab=mentorship",
    eventDetail: { type: "student-tab", payload: "mentorship" },
  },
  {
    id: "student-analytics",
    label: "Performance & Momentum",
    hint: "12-month progress insights",
    section: "Navigate",
    keywords: "analytics momentum performance progress",
    href: "/student/dashboard?tab=analytics",
    eventDetail: { type: "student-tab", payload: "analytics" },
  },
  {
    id: "student-jobs",
    label: "Job Feed & Referrals",
    hint: "Browse alumni-shared opportunities",
    section: "Navigate",
    keywords: "jobs referrals feed internships",
    href: "/student/jobs",
  },
  {
    id: "student-profile",
    label: "Profile & Portfolio",
    hint: "Projects, target roles & links",
    section: "Navigate",
    keywords: "profile portfolio projects skills links",
    href: "/student/profile",
  },
];

const OFFICER_ITEMS: QuickJumpActionItem[] = [
  {
    id: "officer-overview",
    label: "Program Overview",
    hint: "KPIs, alerts & program health",
    section: "Navigate",
    keywords: "overview dashboard officer health",
    href: "/officer",
  },
  {
    id: "officer-verifications",
    label: "Alumni Verifications",
    hint: "Review pending degree proofs",
    section: "Navigate",
    keywords: "verifications approve alumni credentials",
    href: "/officer/verifications",
  },
  {
    id: "officer-momentum",
    label: "Relationship Momentum",
    hint: "Monitor stalled pairings",
    section: "Navigate",
    keywords: "momentum stalled nudges pairings",
    href: "/officer/momentum",
  },
  {
    id: "officer-capacity",
    label: "Capacity Watchdog",
    hint: "Mentor saturation & intake locks",
    section: "Navigate",
    keywords: "capacity limits saturation locks",
    href: "/officer/capacity",
  },
  {
    id: "officer-governance",
    label: "Governance Hub",
    hint: "Grievances, directories & broadcasts",
    section: "Navigate",
    keywords: "governance grievances directory broadcasts",
    href: "/officer/governance",
  },
  {
    id: "officer-reports",
    label: "Audit Reports",
    hint: "Compliance & accredited exports",
    section: "Navigate",
    keywords: "reports audit export compliance",
    href: "/officer/reports",
  },
  {
    id: "officer-support",
    label: "System Administration Support",
    hint: "Direct support channel",
    section: "Navigate",
    keywords: "support admin help",
    href: "/officer/support",
  },
  {
    id: "officer-profile",
    label: "Officer Profile",
    hint: "Account details & TOTP security",
    section: "Navigate",
    keywords: "profile account security totp",
    href: "/officer/profile",
  },
];

export function QuickJumpPalette({ role }: { role: QuickJumpRole }) {
  const router = useRouter();
  const pathname = usePathname();
  const chatDrawer = useChatDrawer();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo(() => {
    if (role === "mentor") return MENTOR_ITEMS;
    if (role === "student") return STUDENT_ITEMS;
    return OFFICER_ITEMS;
  }, [role]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [items, query]);

  const clampedActiveIdx = filtered.length > 0 ? Math.min(activeIdx, filtered.length - 1) : 0;

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const executeItem = (item: QuickJumpActionItem) => {
    setOpen(false);

    if (item.opensChat && chatDrawer) {
      chatDrawer.openChat();
      return;
    }

    if (item.eventDetail && typeof window !== "undefined") {
      const onTargetDashboard =
        (role === "mentor" && pathname === "/mentor/dashboard") ||
        (role === "student" && pathname === "/student/dashboard");

      if (onTargetDashboard) {
        window.dispatchEvent(
          new CustomEvent("alma:quick-action", { detail: item.eventDetail })
        );
        return;
      }
    }

    if (item.href) {
      router.push(item.href);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Quick jump and search (Command K)"
        title="Quick jump (⌘K)"
        className="min-h-[44px] min-w-[44px] sm:min-w-0 px-2.5 sm:px-3.5 py-2 rounded-full border border-[#E6DDD0] bg-white/85 hover:bg-white text-body hover:text-deep text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
      >
        <Search className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
        <span className="hidden md:inline">Quick jump</span>
        <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-muted bg-[#FAF6F0] border border-[#E6DDD0] rounded">
          ⌘K
        </kbd>
      </button>

      {open && (
        <ModalPortal>
          <div
            role="dialog"
          aria-modal="true"
          aria-label="Quick jump command palette"
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] p-4"
        >
          <div
            className="alma-backdrop-fade fixed inset-0 bg-deep/30 backdrop-blur-sm"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />

          <div className="alma-pop-in relative z-10 w-full max-w-lg rounded-2xl bg-white border border-[#E6DDD0] shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EFE7DA] flex items-center gap-3">
              <Search className="w-4 h-4 text-muted shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIdx((i) =>
                      filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
                    );
                  } else if (e.key === "Enter" && filtered[clampedActiveIdx]) {
                    e.preventDefault();
                    executeItem(filtered[clampedActiveIdx]);
                  }
                }}
                placeholder="Jump to workspace, sessions, chat, profile..."
                className="flex-1 bg-transparent text-sm text-deep placeholder:text-muted focus:outline-none min-h-[36px]"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close quick jump"
                className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-muted hover:text-deep hover:bg-[#FAF6F0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto py-2 px-2">
              {filtered.length > 0 ? (
                <div role="listbox" aria-label="Available destinations" className="space-y-0.5">
                  {filtered.map((item, idx) => {
                    const active = idx === clampedActiveIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => executeItem(item)}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          active ? "bg-[#FAF4EC] text-deep" : "text-deep hover:bg-[#FAF6F0]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-deep truncate">
                            {item.label}
                          </p>
                          <p className="text-xs text-muted truncate">{item.hint}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-muted">{item.section}</span>
                          <ArrowRight
                            className={`w-3.5 h-3.5 ${
                              active ? "text-primary-700" : "text-muted/60"
                            }`}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="py-8 text-center text-xs text-muted">
                  No matching pages or actions for &ldquo;{query}&rdquo;.
                </p>
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-[#EFE7DA] bg-[#FAF6F0]/60 flex items-center justify-between text-[11px] text-muted">
              <span>Use ↑↓ to move, Enter to open</span>
              <span>Esc to close</span>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </>
  );
}
