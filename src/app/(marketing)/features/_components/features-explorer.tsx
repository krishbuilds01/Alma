"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

type CapabilityGroup = "all" | "discovery" | "mentoring" | "governance";

interface CapabilityItem {
  number: string;
  title: string;
  group: Exclude<CapabilityGroup, "all">;
  audience: string;
  description: string;
  detail: string;
}

const GROUP_TABS: { id: CapabilityGroup; label: string }[] = [
  { id: "all", label: "All modules (10)" },
  { id: "discovery", label: "Discovery & Fit" },
  { id: "mentoring", label: "1:1 Workspace" },
  { id: "governance", label: "Trust & Scale" },
];

const CAPABILITIES: CapabilityItem[] = [
  {
    number: "01",
    title: "Alumni degree verification",
    group: "governance",
    audience: "Registrar & Alumni",
    description:
      "Graduation year, degree credential, and current role are reviewed before a mentor ever appears in search.",
    detail: "Pending or rejected profiles stay hidden from student views.",
  },
  {
    number: "02",
    title: "Hard mentee capacity limits",
    group: "governance",
    audience: "Alumni Mentors",
    description:
      "Graduates cap active mentees between 1 and 4 seats and can pause intake cleanly between work sprints.",
    detail: "Atomic database writes prevent concurrent overbooking.",
  },
  {
    number: "03",
    title: "Structured career profiles",
    group: "discovery",
    audience: "Students",
    description:
      "Target industries, skill gaps, graduation timeline, and portfolio links shape high-signal mentor matches.",
    detail: "Replaces vague cold messages with shared context.",
  },
  {
    number: "04",
    title: "Explainable mentor matching",
    group: "discovery",
    audience: "Students",
    description:
      "Multi-factor ranking scores discipline alignment, shared skills, and open bandwidth with plain rationales.",
    detail: "Students see why an alumnus fits alongside live seat counts.",
  },
  {
    number: "05",
    title: "Throttled request queues",
    group: "discovery",
    audience: "Students & Mentors",
    description:
      "Pending introductions are bounded per student and expire cleanly after 14 days if unreviewed.",
    detail: "Prevents inbox overload and stale unanswered waits.",
  },
  {
    number: "06",
    title: "Structured 1:1 sessions",
    group: "mentoring",
    audience: "Active Pairings",
    description:
      "Shared agendas, integrated video room links, attendance tracking, and private post-call notes.",
    detail: "Every call starts with clear preparation items.",
  },
  {
    number: "07",
    title: "Bilateral goals & checklists",
    group: "mentoring",
    audience: "Active Pairings",
    description:
      "Mutually tracked milestones, due dates, action checkboxes, and post-session feedback loops.",
    detail: "Turns conversation advice into steady weekly execution.",
  },
  {
    number: "08",
    title: "Scoped in-platform chat",
    group: "mentoring",
    audience: "Active Pairings",
    description:
      "Private messaging strictly bounded to paired students and alumni without revealing personal contacts.",
    detail: "Personal email and phone fields never leave the server.",
  },
  {
    number: "09",
    title: "Momentum health nudges",
    group: "mentoring",
    audience: "Retention & Care",
    description:
      "Quiet when pairings stay active; flags 14+ day silent streaks with gentle check-in prompts.",
    detail: "Protects cohort follow-through without reading private notes.",
  },
  {
    number: "10",
    title: "Cohort analytics & audit logs",
    group: "governance",
    audience: "Institution Staff",
    description:
      "Tenant-isolated reporting covering capacity utilization, response times, satisfaction, and CSV exports.",
    detail: "Accreditation-ready program visibility per campus.",
  },
];

export function FeaturesExplorer() {
  const [activeGroup, setActiveGroup] = useState<CapabilityGroup>("all");
  const [selectedId, setSelectedId] = useState<string>("02");

  const activeTabIndex = useMemo(
    () => GROUP_TABS.findIndex((t) => t.id === activeGroup),
    [activeGroup]
  );

  const visibleItems = useMemo(() => {
    if (activeGroup === "all") return CAPABILITIES;
    return CAPABILITIES.filter((item) => item.group === activeGroup);
  }, [activeGroup]);

  return (
    <div className="space-y-14">
      {/* Two core architectural guarantees — clean visual specimens, zero icon boxes */}
      <section aria-label="Core architectural guarantees" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Guarantee 1: Atomic Capacity */}
        <div className="rounded-2xl border border-[#E6DDD0] bg-white/95 p-7 sm:p-8 flex flex-col justify-between gap-7">
          <div className="space-y-2.5">
            <span className="text-xs font-medium text-primary-700">
              Invariant 01 · Workload protection
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-deep tracking-[-0.02em]">
              Mentor capacity cannot be exceeded.
            </h2>
            <p className="text-sm sm:text-base text-body leading-relaxed">
              Accepting a request executes atomically against the mentor&apos;s declared limit. Simultaneous approvals never push an alumnus past capacity.
            </p>
          </div>

          <div className="rounded-xl border border-[#EEE6DA] bg-[#FCF9F4] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5" aria-hidden="true">
              <span className="h-3 w-8 rounded-full bg-deep" />
              <span className="h-3 w-8 rounded-full bg-deep" />
              <span className="h-3 w-8 rounded-full bg-primary-600/35 border border-primary-600" />
              <span className="h-3 w-8 rounded-full bg-[#EFEAE2]" />
            </div>
            <p className="text-xs font-medium text-deep tabular-nums">
              2 active · 1 open · max 3 seats
            </p>
          </div>
        </div>

        {/* Guarantee 2: Privacy Boundary */}
        <div className="rounded-2xl border border-[#E6DDD0] bg-white/95 p-7 sm:p-8 flex flex-col justify-between gap-7">
          <div className="space-y-2.5">
            <span className="text-xs font-medium text-primary-700">
              Invariant 02 · Contact boundary
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-deep tracking-[-0.02em]">
              Personal contact details stay private.
            </h2>
            <p className="text-sm sm:text-base text-body leading-relaxed">
              Emails, phone numbers, and street addresses are stripped at the server boundary before any payload reaches student interfaces.
            </p>
          </div>

          <div className="rounded-xl border border-[#EEE6DA] bg-[#FCF9F4] px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="space-y-0.5">
              <p className="text-xs text-primary-800 font-medium">Shared in room</p>
              <p className="text-xs text-deep">Sessions, goals &amp; scoped chat</p>
            </div>
            <div className="sm:border-l sm:border-[#E6DDD0] sm:pl-4 space-y-0.5">
              <p className="text-xs text-body">Withheld on server</p>
              <p className="text-xs text-deep/60 line-through decoration-[#C9BAA5]">
                Email · Phone · Address
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial 2-Column Module Ledger with Interactive Group Filter */}
      <section aria-labelledby="capabilities-heading" className="pt-4 space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-[#E6DDD0] pb-6">
          <div className="space-y-1.5">
            <h2
              id="capabilities-heading"
              className="font-serif text-3xl font-medium text-deep tracking-[-0.02em]"
            >
              Platform architecture
            </h2>
            <p className="text-sm text-body">
              Filter by workflow stage or select any module row to read its rule.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filter platform modules"
            className="relative grid grid-cols-2 sm:grid-cols-4 border-b border-[#E6DDD0] w-full lg:w-[540px]"
          >
            <span
              aria-hidden="true"
              className="hidden sm:block pointer-events-none absolute bottom-0 left-0 h-[2px] w-1/4 bg-primary-600 transition-transform duration-300 ease-out"
              style={{
                transform: `translateX(${activeTabIndex * 100}%)`,
              }}
            />
            {GROUP_TABS.map((tab) => {
              const selected = tab.id === activeGroup;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveGroup(tab.id)}
                  className={`py-2.5 px-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                    selected
                      ? "text-deep sm:text-deep border-b-2 sm:border-b-0 border-primary-600"
                      : "text-body hover:text-deep"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean 2-column hairline grid — zero boxed icon grids */}
        <div
          key={activeGroup}
          className="alma-step-enter grid grid-cols-1 md:grid-cols-2 border-t border-l border-[#E6DDD0] rounded-2xl overflow-hidden bg-white/85"
        >
          {visibleItems.map((item) => {
            const isSelected = selectedId === item.number;
            return (
              <button
                key={item.number}
                type="button"
                onClick={() => setSelectedId(item.number)}
                aria-pressed={isSelected}
                className={`text-left p-6 sm:p-7 border-r border-b border-[#E6DDD0] transition-colors flex flex-col justify-between gap-4 ${
                  isSelected
                    ? "bg-[#FCF9F4]"
                    : "hover:bg-parchment/45"
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-4">
                    <span
                      className={`font-serif text-xl tabular-nums transition-colors ${
                        isSelected ? "text-primary-700 font-medium" : "text-deep/30"
                      }`}
                    >
                      {item.number}
                    </span>
                    <span className="text-xs font-medium text-primary-700">
                      {item.audience}
                    </span>
                  </div>

                  <h3 className="font-serif text-xl font-medium text-deep">
                    {item.title}
                  </h3>

                  <p className="text-sm text-body leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <p
                  className={`text-xs transition-colors border-l-2 pl-3 ${
                    isSelected
                      ? "border-primary-600 text-deep font-medium"
                      : "border-[#E6DDD0] text-body"
                  }`}
                >
                  {item.detail}
                </p>
              </button>
            );
          })}

          {visibleItems.length % 2 === 1 && (
            <Link
              href="/how-it-works"
              className="group p-6 sm:p-7 border-r border-b border-[#E6DDD0] bg-[#FCF9F4] hover:bg-parchment/70 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <span className="text-xs font-medium text-primary-700">
                  Interactive tour
                </span>
                <h3 className="font-serif text-xl font-medium text-deep">
                  Step through this stage live
                </h3>
                <p className="text-sm text-body leading-relaxed">
                  Explore how verification, capacity gates, and scoped workspaces interact in real time.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-700 group-hover:text-primary-800">
                <span>Open walkthrough</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          )}
        </div>
      </section>

      {/* Closing bar */}
      <section className="rounded-2xl border border-[#E6DDD0] bg-white/90 px-7 py-8 sm:px-9 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1">
          <h2 className="font-serif text-2xl sm:text-3xl font-medium text-deep tracking-[-0.02em]">
            See the lifecycle in action.
          </h2>
          <p className="text-sm text-body">
            Step through all six stages interactively or browse open alumni mentors right now.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Link
            href="/how-it-works"
            className="inline-flex items-center gap-2 rounded-full bg-primary-600 px-6 py-3 text-sm font-medium text-white hover:bg-primary-700 transition-colors"
          >
            <span>Open interactive tour</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
          <Link
            href="/#directory"
            className="inline-flex items-center justify-center rounded-full border border-[#E6DDD0] bg-white px-6 py-3 text-sm font-medium text-deep hover:border-deep/35 transition-colors"
          >
            Browse mentors
          </Link>
        </div>
      </section>
    </div>
  );
}
