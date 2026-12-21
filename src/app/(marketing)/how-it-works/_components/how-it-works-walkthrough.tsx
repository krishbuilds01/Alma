"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Lock, Pause, Play, RotateCcw } from "lucide-react";

type RoleLens = "student" | "alumni" | "coordinator";

interface Chapter {
  id: string;
  number: string;
  shortTitle: string;
  stakeholder: string;
  title: string;
  summary: string;
  lenses: Record<RoleLens, string>;
}

const CHAPTERS: Chapter[] = [
  {
    id: "verification",
    number: "01",
    shortTitle: "Verification",
    stakeholder: "Alumni & Registrar",
    title: "Verified graduates only.",
    summary:
      "Alma checks degree year and standing before an alumnus appears in discovery.",
    lenses: {
      student: "Browse confirmed alumni—never guess credentials on public social profiles.",
      alumni: "Verify once across semesters without sharing private contact handles.",
      coordinator: "Approve or revoke alumni status from one university ledger.",
    },
  },
  {
    id: "capacity",
    number: "02",
    shortTitle: "Seat limits",
    stakeholder: "Alumni Mentors",
    title: "Firm mentor seat limits.",
    summary:
      "Mentors cap concurrent mentees between 1 and 4 and pause requests anytime.",
    lenses: {
      student: "Live seat counts show which mentors have bandwidth right now.",
      alumni: "Protect your workweek while staying present for paired mentees.",
      coordinator: "Spot high-demand tracks where more alumni mentors are needed.",
    },
  },
  {
    id: "discovery",
    number: "03",
    shortTitle: "Discovery",
    stakeholder: "Students",
    title: "Matched by real goals.",
    summary:
      "Recommendations weigh discipline, skills, and open seats—and explain every score.",
    lenses: {
      student: "See why an alumnus fits your semester target before writing an intro.",
      alumni: "Receive focused notes tied directly to your mentoring topics.",
      coordinator: "Give every major equal access beyond personal campus networks.",
    },
  },
  {
    id: "pairing",
    number: "04",
    shortTitle: "Pairing lock",
    stakeholder: "Requests & Atomicity",
    title: "One seat, zero overbooking.",
    summary:
      "Acceptance checks seat capacity atomically; unanswered requests expire in 14 days.",
    lenses: {
      student: "No infinite waiting—expired intros free up your queue automatically.",
      alumni: "Simultaneous requests for a final seat never double-book your roster.",
      coordinator: "Enforce hard seat integrity and fast request turnaround across cohorts.",
    },
  },
  {
    id: "workspace",
    number: "05",
    shortTitle: "Mentorship room",
    stakeholder: "Active Pairings",
    title: "Shared room, shielded contacts.",
    summary:
      "Sessions, checklists, and chat live in Alma; phone and email stay server-side.",
    lenses: {
      student: "Track prep checklists, milestones, and scoped messages in one space.",
      alumni: "Guide students directly without exposing your personal inbox or number.",
      coordinator: "Keep conversations inside an auditable university channel.",
    },
  },
  {
    id: "health",
    number: "06",
    shortTitle: "Cohort health",
    stakeholder: "Engagement & Nudges",
    title: "Quiet when thriving, timed nudges.",
    summary:
      "Healthy pairs stay untouched; 14 days of silence triggers one gentle check-in.",
    lenses: {
      student: "Stay on track across midterms and recruiting deadlines with timely prompts.",
      alumni: "See session readiness and open action items without extra status forms.",
      coordinator: "Track cohort momentum and export clean institutional outcomes.",
    },
  },
];

const LENS_TABS: { id: RoleLens; label: string }[] = [
  { id: "student", label: "Student" },
  { id: "alumni", label: "Alumnus" },
  { id: "coordinator", label: "Coordinator" },
];

const TOUR_DURATION_MS = 6500;

/* -------------------------------------------------------------------------- */
/*  1. DEGREE VERIFICATION VISUAL                                             */
/* -------------------------------------------------------------------------- */
function StageVisualVerification() {
  const [state, setState] = useState<"pending" | "verified">("verified");
  const isVerified = state === "verified";

  return (
    <div className="flex flex-col justify-center h-full gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-serif text-xl font-medium text-deep">
          Credential gate
        </h3>
        <div
          role="group"
          aria-label="Toggle verification stage"
          className="inline-flex rounded-lg border border-[#E6DDD0] bg-white p-0.5"
        >
          <button
            type="button"
            onClick={() => setState("pending")}
            aria-pressed={!isVerified}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              !isVerified
                ? "bg-deep text-white"
                : "text-body hover:text-deep"
            }`}
          >
            Pending
          </button>
          <button
            type="button"
            onClick={() => setState("verified")}
            aria-pressed={isVerified}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              isVerified
                ? "bg-primary-600 text-white"
                : "text-body hover:text-deep"
            }`}
          >
            Verified
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-[#E6DDD0] bg-white p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
          <div className="space-y-0.5">
            <p className="text-xs text-body">Degree record</p>
            <p className="font-serif text-lg font-medium text-deep">
              B.Tech CS &apos;19
            </p>
          </div>

          <div className="hidden sm:flex items-center justify-center px-2">
            <svg viewBox="0 0 120 24" className="w-full h-6" aria-hidden="true">
              <line
                x1="4"
                y1="12"
                x2="112"
                y2="12"
                stroke="#E6DDD0"
                strokeWidth="1.5"
              />
              <line
                x1="4"
                y1="12"
                x2="112"
                y2="12"
                stroke={isVerified ? "#E56A13" : "#A84E15"}
                strokeWidth="1.75"
                strokeDasharray="108"
                strokeDashoffset={isVerified ? 0 : 62}
                style={{ transition: "stroke-dashoffset 500ms var(--ease-out)" }}
              />
              <circle
                cx={isVerified ? 110 : 50}
                cy="12"
                r="4"
                fill={isVerified ? "#E56A13" : "#22142B"}
                style={{ transition: "cx 500ms var(--ease-out), fill 300ms ease" }}
              />
            </svg>
          </div>

          <div className="space-y-0.5 sm:text-right">
            <p className="text-xs text-primary-700 font-medium">
              {isVerified ? "Registrar approved" : "Awaiting sign-off"}
            </p>
            <p className="font-serif text-lg font-medium text-deep">
              {isVerified ? "Directory live" : "Hidden in queue"}
            </p>
          </div>
        </div>

        <div className="border-t border-[#EEE6DA] pt-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-serif text-base font-medium text-deep">
              Ananya Rao · Distributed Systems
            </p>
            <p className="text-xs text-body">Staff Software Engineer</p>
          </div>

          <div
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors duration-300 ${
              isVerified
                ? "border-primary-600/35 bg-primary-600/[0.06] text-primary-800"
                : "border-[#E6DDD0] bg-parchment/70 text-body"
            }`}
          >
            {isVerified ? (
              <>
                <Check className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" />
                <span>Visible to students</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-body" aria-hidden="true" />
                <span>Withheld from search</span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  2. CAPACITY & SEAT GATE VISUAL                                            */
/* -------------------------------------------------------------------------- */
function StageVisualCapacity() {
  const [maxSeats, setMaxSeats] = useState<number>(3);
  const [filledCount, setFilledCount] = useState<number>(2);

  const clampedFilled = Math.min(filledCount, maxSeats);
  const openSeats = Math.max(0, maxSeats - clampedFilled);
  const ratio = maxSeats > 0 ? clampedFilled / maxSeats : 0;

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - ratio);
  const atCapacity = openSeats === 0;

  return (
    <div className="flex flex-col justify-center h-full gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-serif text-xl font-medium text-deep">
          Capacity ceiling
        </h3>
        <div
          role="group"
          aria-label="Maximum concurrent mentees"
          className="inline-flex items-center gap-1 rounded-lg border border-[#E6DDD0] bg-white p-0.5"
        >
          {[1, 2, 3, 4].map((count) => (
            <button
              key={count}
              type="button"
              onClick={() => {
                setMaxSeats(count);
                if (filledCount > count) setFilledCount(count);
              }}
              aria-pressed={maxSeats === count}
              className={`px-2.5 py-1 rounded-md text-xs font-medium tabular-nums transition-colors ${
                maxSeats === count
                  ? "bg-deep text-white"
                  : "text-body hover:text-deep"
              }`}
            >
              Max {count}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-[#E6DDD0] bg-white p-6 grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
        <div className="sm:col-span-5 flex flex-col items-center justify-center">
          <div className="relative w-36 h-36 flex items-center justify-center">
            <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90" aria-hidden="true">
              <circle
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke="#EEE6DA"
                strokeWidth="8"
              />
              <circle
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={atCapacity ? "#22142B" : "#E56A13"}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                style={{ transition: "stroke-dashoffset 420ms var(--ease-out), stroke 250ms ease" }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-serif text-2xl font-medium text-deep tabular-nums">
                {clampedFilled} / {maxSeats}
              </span>
              <span className="text-xs text-body">
                {atCapacity
                  ? "Full"
                  : `${openSeats} open`}
              </span>
            </div>
          </div>
        </div>

        <div className="sm:col-span-7 space-y-2.5">
          <div className="divide-y divide-[#EEE6DA] border-y border-[#EEE6DA]">
            {Array.from({ length: maxSeats }).map((_, idx) => {
              const occupied = idx < clampedFilled;
              const sampleNames = ["Ayush Kumar", "Meera Nair", "Devansh Roy", "Sana Khan"];
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setFilledCount(occupied ? idx : idx + 1)}
                  className="w-full py-2.5 px-2 text-left flex items-center justify-between gap-3 hover:bg-parchment/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-xs font-medium text-body tabular-nums">
                      0{idx + 1}
                    </span>
                    <span
                      className={`text-sm font-medium ${
                        occupied ? "text-deep" : "text-primary-700"
                      }`}
                    >
                      {occupied ? sampleNames[idx] : "Open seat"}
                    </span>
                  </div>
                  <span className="text-xs text-body shrink-0">
                    {occupied ? "Remove" : "Pair"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="text-xs text-body">Student directory button</span>
        <span
          className={`inline-flex items-center rounded-lg px-3.5 py-2 text-xs font-medium transition-colors duration-300 ${
            atCapacity
              ? "bg-[#EFEAE2] text-body"
              : "bg-primary-600 text-white"
          }`}
        >
          {atCapacity ? "At capacity — paused" : "Request introduction"}
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  3. EXPLAINABLE DISCOVERY VISUAL                                           */
/* -------------------------------------------------------------------------- */
const MATCH_CRITERIA = [
  {
    id: "track",
    label: "Target discipline",
    weight: 40,
    scoreA: 38,
    scoreB: 28,
    rationaleA: "Same branch & Backend Systems track.",
    rationaleB: "Adjacent Cloud track with API overlap.",
  },
  {
    id: "skills",
    label: "Shared skills",
    weight: 30,
    scoreA: 27,
    scoreB: 26,
    rationaleA: "Matches Go, PostgreSQL, and system design.",
    rationaleB: "Strong overlap on caching and reliability.",
  },
  {
    id: "bandwidth",
    label: "Open seat & cadence",
    weight: 20,
    scoreA: 20,
    scoreB: 16,
    rationaleA: "2 seats open with biweekly schedule.",
    rationaleB: "1 final seat open monthly.",
  },
  {
    id: "cohort",
    label: "Cohort affinity",
    weight: 10,
    scoreA: 9,
    scoreB: 10,
    rationaleA: "Same department alumnus within 6 years.",
    rationaleB: "Previously mentored 4 cohort peers.",
  },
];

function StageVisualMatching() {
  const [selectedCriterion, setSelectedCriterion] = useState<string>("track");
  const [activeMentor, setActiveMentor] = useState<"A" | "B">("A");

  const criterion =
    MATCH_CRITERIA.find((c) => c.id === selectedCriterion) ?? MATCH_CRITERIA[0];
  const totalScore = MATCH_CRITERIA.reduce(
    (sum, item) => sum + (activeMentor === "A" ? item.scoreA : item.scoreB),
    0
  );

  return (
    <div className="flex flex-col justify-center h-full gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-serif text-xl font-medium text-deep">
          Ranking breakdown
        </h3>
        <div
          role="group"
          aria-label="Compare recommended mentors"
          className="inline-flex rounded-lg border border-[#E6DDD0] bg-white p-0.5"
        >
          <button
            type="button"
            onClick={() => setActiveMentor("A")}
            aria-pressed={activeMentor === "A"}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeMentor === "A"
                ? "bg-deep text-white"
                : "text-body hover:text-deep"
            }`}
          >
            Kabir Mehta · 94%
          </button>
          <button
            type="button"
            onClick={() => setActiveMentor("B")}
            aria-pressed={activeMentor === "B"}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              activeMentor === "B"
                ? "bg-deep text-white"
                : "text-body hover:text-deep"
            }`}
          >
            Ananya Rao · 80%
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-[#E6DDD0] bg-white p-6 space-y-5">
        <div className="flex items-baseline justify-between gap-4 border-b border-[#EEE6DA] pb-3.5">
          <div>
            <p className="font-serif text-lg font-medium text-deep">
              {activeMentor === "A"
                ? "Kabir Mehta · Backend Systems"
                : "Ananya Rao · Infrastructure"}
            </p>
          </div>
          <span className="font-serif text-2xl font-medium text-primary-700 tabular-nums">
            {totalScore}%
          </span>
        </div>

        <div className="space-y-2.5">
          {MATCH_CRITERIA.map((item) => {
            const score = activeMentor === "A" ? item.scoreA : item.scoreB;
            const pct = Math.round((score / item.weight) * 100);
            const focused = item.id === selectedCriterion;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedCriterion(item.id)}
                className={`w-full text-left rounded-lg px-3 py-2 transition-colors ${
                  focused ? "bg-parchment" : "hover:bg-parchment/50"
                }`}
              >
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-deep">{item.label}</span>
                  <span className="tabular-nums text-body">
                    {score} / {item.weight}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#EEE6DA] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ease-out ${
                      focused ? "bg-primary-600" : "bg-deep/75"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        <p
          key={`${activeMentor}-${criterion.id}`}
          className="alma-step-enter border-l-2 border-primary-600 pl-3.5 text-sm text-deep"
        >
          {activeMentor === "A" ? criterion.rationaleA : criterion.rationaleB}
        </p>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  4. ATOMIC PAIRING LOCK VISUAL                                             */
/* -------------------------------------------------------------------------- */
function StageVisualAtomicLock() {
  const [phase, setPhase] = useState<"idle" | "checking" | "committed">("committed");
  const timerRef = useRef<number | null>(null);

  const runSimulation = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setPhase("idle");
    timerRef.current = window.setTimeout(() => {
      setPhase("checking");
      timerRef.current = window.setTimeout(() => {
        setPhase("committed");
      }, 650);
    }, 80);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const seatsDisplay = phase === "committed" ? "2 / 2 seats" : "1 / 2 seats";

  return (
    <div className="flex flex-col justify-center h-full gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-serif text-xl font-medium text-deep">
          Concurrent seat lock
        </h3>
        <button
          type="button"
          onClick={runSimulation}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DDD0] bg-white px-3 py-1.5 text-xs font-medium text-deep hover:border-deep/40 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Replay handoff</span>
        </button>
      </div>

      <div className="rounded-xl border border-[#E6DDD0] bg-white p-6">
        <div className="grid grid-cols-1 md:grid-cols-11 gap-4 items-center">
          <div className="md:col-span-5 space-y-3">
            <div
              className={`rounded-lg border p-3.5 transition-all duration-300 ${
                phase === "committed"
                  ? "border-primary-600/45 bg-primary-600/[0.04]"
                  : "border-[#E6DDD0] bg-parchment/50"
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-medium text-deep">Riya Sharma</span>
                <span className="tabular-nums text-body">14:02:11.04</span>
              </div>
              <p className="text-xs text-primary-800 font-medium">
                {phase === "committed"
                  ? "1 < 2 passed · Paired"
                  : phase === "checking"
                  ? "Checking seat lock..."
                  : "Queued first"}
              </p>
            </div>

            <div
              className={`rounded-lg border p-3.5 transition-all duration-300 ${
                phase === "committed"
                  ? "border-[#E6DDD0] bg-[#FAF6F0]/60 opacity-75"
                  : "border-[#E6DDD0] bg-parchment/50"
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-medium text-deep">Aarav Patel</span>
                <span className="tabular-nums text-body">14:02:11.09</span>
              </div>
              <p className="text-xs text-body">
                {phase === "committed"
                  ? "2 < 2 false · Closed"
                  : phase === "checking"
                  ? "Waiting..."
                  : "Queued 50ms later"}
              </p>
            </div>
          </div>

          <div className="hidden md:flex md:col-span-2 items-center justify-center">
            <svg viewBox="0 0 80 120" className="w-full h-28" aria-hidden="true">
              <path
                d="M 4 28 C 36 28, 42 60, 76 60"
                fill="none"
                stroke={phase === "idle" ? "#E6DDD0" : "#E56A13"}
                strokeWidth="1.75"
                strokeDasharray="110"
                strokeDashoffset={phase === "idle" ? 110 : 0}
                style={{ transition: "stroke-dashoffset 550ms var(--ease-out)" }}
              />
              <path
                d="M 4 92 C 36 92, 42 60, 76 60"
                fill="none"
                stroke="#D9CEBF"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              <circle
                cx="76"
                cy="60"
                r="4.5"
                fill={phase === "committed" ? "#22142B" : "#E56A13"}
              />
            </svg>
          </div>

          <div className="md:col-span-4 rounded-lg border border-[#E6DDD0] bg-parchment/70 p-4 space-y-2.5">
            <p className="text-xs font-medium text-primary-800">
              Atomic write
            </p>
            <p className="font-serif text-lg font-medium text-deep">
              Meera Nair
            </p>
            <div className="border-t border-[#E6DDD0] pt-2.5 space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-body">Roster</span>
                <span className="font-medium text-deep tabular-nums">
                  {seatsDisplay}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-body">Overbooking</span>
                <span className="font-medium text-deep">0%</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  5. PRIVACY BOUNDARY & SCOPED WORKSPACE VISUAL                             */
/* -------------------------------------------------------------------------- */
const ROOM_CHANNELS = [
  {
    id: "sessions",
    label: "1:1 Sessions",
    detail: "Tue 16:00 · Video room generated inside Alma.",
  },
  {
    id: "goals",
    label: "Shared Goals",
    detail: "Milestone 2 / 3 · Portfolio architecture critique.",
  },
  {
    id: "messages",
    label: "Scoped Chat",
    detail: "Thread visible strictly to this paired mentor & mentee.",
  },
];

function StageVisualPrivacyRoom() {
  const [channelId, setChannelId] = useState<string>("sessions");
  const activeChannel =
    ROOM_CHANNELS.find((c) => c.id === channelId) ?? ROOM_CHANNELS[0];

  return (
    <div className="flex flex-col justify-center h-full gap-5">
      <h3 className="font-serif text-xl font-medium text-deep">
        Server privacy boundary
      </h3>

      <div className="rounded-xl border border-[#E6DDD0] bg-white p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch">
        <div className="md:col-span-7 flex flex-col justify-between space-y-4">
          <p className="text-xs font-medium text-primary-800">
            Shared inside Alma
          </p>

          <div className="space-y-2">
            {ROOM_CHANNELS.map((item) => {
              const selected = item.id === channelId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setChannelId(item.id)}
                  aria-pressed={selected}
                  className={`w-full text-left rounded-lg border px-3.5 py-2.5 transition-colors flex items-center justify-between ${
                    selected
                      ? "border-primary-600/45 bg-parchment/85 text-deep"
                      : "border-[#EEE6DA] text-body hover:text-deep hover:border-[#D7CBB9]"
                  }`}
                >
                  <span className="text-sm font-medium">{item.label}</span>
                  <span className="text-xs text-primary-700">
                    {selected ? "Open" : "View"}
                  </span>
                </button>
              );
            })}
          </div>

          <p
            key={activeChannel.id}
            className="alma-step-enter border-l-2 border-primary-600 pl-3.5 text-xs text-deep"
          >
            {activeChannel.detail}
          </p>
        </div>

        <div className="md:col-span-5 md:border-l md:border-[#E6DDD0] md:pl-6 flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-2 text-xs font-medium text-deep">
            <Lock className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" />
            <span>Stripped on server</span>
          </div>

          <div className="divide-y divide-[#EEE6DA] border-y border-[#EEE6DA]">
            {[
              { field: "Personal email", mask: "Never serialized" },
              { field: "Phone number", mask: "Withheld in API" },
              { field: "Street address", mask: "Server-only record" },
            ].map((row) => (
              <div key={row.field} className="py-3 space-y-0.5">
                <p className="text-sm font-medium text-deep/55 line-through decoration-[#C9BAA5]">
                  {row.field}
                </p>
                <p className="text-xs text-body">{row.mask}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  6. COHORT HEALTH & NUDGE TIMELINE VISUAL                                  */
/* -------------------------------------------------------------------------- */
const HEALTH_MILESTONES = [
  {
    day: 1,
    x: 24,
    y: 108,
    status: "Day 1 · Paired",
    note: "First goal set and intro call booked.",
  },
  {
    day: 14,
    x: 112,
    y: 72,
    status: "Day 14 · Active",
    note: "Session 1 logged with action items.",
  },
  {
    day: 32,
    x: 210,
    y: 96,
    status: "Day 32 · Gentle nudge",
    note: "14 quiet days detected; soft check-in sent.",
  },
  {
    day: 54,
    x: 302,
    y: 52,
    status: "Day 54 · Back on pace",
    note: "Mock interview completed cleanly.",
  },
  {
    day: 90,
    x: 386,
    y: 28,
    status: "Day 90 · Cohort wrap",
    note: "Outcomes recorded for program metrics.",
  },
];

function StageVisualCohortHealth() {
  const [selectedIdx, setSelectedIdx] = useState<number>(2);
  const current = HEALTH_MILESTONES[selectedIdx];

  return (
    <div className="flex flex-col justify-center h-full gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-serif text-xl font-medium text-deep">
          90-day momentum
        </h3>
        <span className="text-xs font-medium text-primary-700 tabular-nums">
          {current.status}
        </span>
      </div>

      <div className="rounded-xl border border-[#E6DDD0] bg-white p-6 space-y-5">
        <svg
          viewBox="0 0 410 140"
          className="w-full h-36 overflow-visible"
          aria-label="90-day mentorship momentum timeline"
        >
          <line x1="16" y1="30" x2="394" y2="30" stroke="#F3EDE4" strokeWidth="1" />
          <line x1="16" y1="75" x2="394" y2="75" stroke="#F3EDE4" strokeWidth="1" />
          <line x1="16" y1="120" x2="394" y2="120" stroke="#E6DDD0" strokeWidth="1" />

          <path
            d="M 24 108 C 60 88, 82 74, 112 72 C 150 70, 174 98, 210 96 C 246 94, 270 64, 302 52 C 336 40, 362 32, 386 28"
            fill="none"
            stroke="#22142B"
            strokeWidth="2"
            strokeLinecap="round"
          />

          <circle
            cx={current.x}
            cy={current.y}
            r="11"
            fill="#E56A13"
            fillOpacity="0.14"
            style={{ transition: "cx 380ms var(--ease-out), cy 380ms var(--ease-out)" }}
          />

          {HEALTH_MILESTONES.map((point, idx) => {
            const active = idx === selectedIdx;
            return (
              <g
                key={point.day}
                className="cursor-pointer"
                onClick={() => setSelectedIdx(idx)}
              >
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={active ? 5.5 : 4}
                  fill={active ? "#E56A13" : "#FFFFFF"}
                  stroke={active ? "#E56A13" : "#22142B"}
                  strokeWidth="2"
                  style={{ transition: "all 240ms var(--ease-out)" }}
                />
                <text
                  x={point.x}
                  y="135"
                  textAnchor="middle"
                  className="fill-[#5A4E66] text-[11px] font-medium"
                >
                  D{point.day}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="flex flex-wrap gap-2">
          {HEALTH_MILESTONES.map((point, idx) => {
            const active = idx === selectedIdx;
            return (
              <button
                key={point.day}
                type="button"
                onClick={() => setSelectedIdx(idx)}
                aria-pressed={active}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors tabular-nums ${
                  active
                    ? "border-primary-600 bg-primary-600/8 text-primary-800"
                    : "border-[#E6DDD0] text-body hover:text-deep hover:border-[#CFC2B0]"
                }`}
              >
                Day {point.day}
              </button>
            );
          })}
        </div>

        <p
          key={current.day}
          className="alma-step-enter border-l-2 border-primary-600 pl-3.5 text-sm text-deep"
        >
          {current.note}
        </p>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  MAIN INTERACTIVE WALKTHROUGH COMPONENT                                    */
/* -------------------------------------------------------------------------- */
export function HowItWorksWalkthrough() {
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [direction, setDirection] = useState<"next" | "prev">("next");
  const [lens, setLens] = useState<RoleLens>("student");
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const chapter = CHAPTERS[activeIndex];
  const activeLensIndex = useMemo(
    () => LENS_TABS.findIndex((t) => t.id === lens),
    [lens]
  );

  const goTo = useCallback(
    (nextIdx: number) => {
      const normalized =
        ((nextIdx % CHAPTERS.length) + CHAPTERS.length) % CHAPTERS.length;
      if (normalized === activeIndex) return;
      setDirection(normalized > activeIndex ? "next" : "prev");
      setActiveIndex(normalized);
    },
    [activeIndex]
  );

  const goNext = useCallback(() => {
    setDirection("next");
    setActiveIndex((prev) => (prev + 1) % CHAPTERS.length);
  }, []);

  const goPrev = useCallback(() => {
    setDirection("prev");
    setActiveIndex((prev) => (prev - 1 + CHAPTERS.length) % CHAPTERS.length);
  }, []);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setTimeout(() => {
      setDirection("next");
      setActiveIndex((prev) => (prev + 1) % CHAPTERS.length);
    }, TOUR_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [isPlaying, activeIndex]);

  const handleStageKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setIsPlaying(false);
      goNext();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setIsPlaying(false);
      goPrev();
    }
  };

  const renderVisual = () => {
    switch (chapter.id) {
      case "verification":
        return <StageVisualVerification />;
      case "capacity":
        return <StageVisualCapacity />;
      case "discovery":
        return <StageVisualMatching />;
      case "pairing":
        return <StageVisualAtomicLock />;
      case "workspace":
        return <StageVisualPrivacyRoom />;
      case "health":
        return <StageVisualCohortHealth />;
      default:
        return null;
    }
  };

  return (
    <div
      className="space-y-5 focus:outline-none"
      onKeyDown={handleStageKeyDown}
      tabIndex={0}
      aria-roledescription="interactive walkthrough"
      aria-label="How Alma mentorship works across six stages"
    >
      {/* Top chapter navigation rail */}
      <nav aria-label="Walkthrough chapters" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {CHAPTERS.map((item, idx) => {
          const isActive = idx === activeIndex;
          const isCompleted = idx < activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setIsPlaying(false);
                goTo(idx);
              }}
              aria-current={isActive ? "step" : undefined}
              className={`group text-left py-2 px-1 rounded-md transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary-600/45 ${
                isActive ? "text-deep" : "text-body hover:text-deep"
              }`}
            >
              <div className="flex items-baseline gap-2 mb-2">
                <span
                  className={`font-serif text-base tabular-nums transition-colors ${
                    isActive ? "text-primary-700 font-medium" : "text-body/65"
                  }`}
                >
                  {item.number}
                </span>
                <span className="text-sm font-medium truncate">
                  {item.shortTitle}
                </span>
              </div>

              <div className="relative h-[2px] w-full bg-[#E6DDD0] overflow-hidden rounded-full">
                {isActive && isPlaying ? (
                  <span
                    key={`progress-${activeIndex}`}
                    className="alma-tour-progress absolute inset-0 bg-primary-600 rounded-full"
                  />
                ) : (
                  <span
                    className={`absolute inset-0 rounded-full transition-transform duration-300 origin-left ${
                      isActive
                        ? "bg-primary-600 scale-x-100"
                        : isCompleted
                        ? "bg-deep/35 scale-x-100"
                        : "bg-transparent scale-x-0 group-hover:bg-[#CFC2B0] group-hover:scale-x-100"
                    }`}
                  />
                )}
              </div>
            </button>
          );
        })}
      </nav>

      {/* Main architectural walkthrough canvas */}
      <div className="rounded-2xl border border-[#E6DDD0] bg-white/95 overflow-hidden shadow-[0_1px_3px_rgba(34,20,43,0.03)]">
        <div
          key={chapter.id}
          className={`grid grid-cols-1 lg:grid-cols-12 min-h-[450px] lg:min-h-[470px] ${
            direction === "next" ? "alma-slide-next" : "alma-slide-prev"
          }`}
        >
          {/* Left editorial column */}
          <div className="lg:col-span-5 p-5 sm:p-7 lg:p-8 flex flex-col justify-between gap-5">
            <div className="space-y-5">
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-serif text-3xl font-normal text-deep/20 tabular-nums leading-none">
                  {chapter.number}
                </span>
                <span className="text-xs font-medium text-primary-700">
                  {chapter.stakeholder}
                </span>
              </div>

              <div className="space-y-2.5">
                <h2 className="font-serif text-2xl sm:text-[32px] font-medium text-deep tracking-[-0.02em] leading-[1.12]">
                  {chapter.title}
                </h2>
                <p className="text-sm sm:text-[15px] text-body leading-relaxed">
                  {chapter.summary}
                </p>
              </div>

              {/* Sliding underline Role Lens */}
              <div className="pt-2 space-y-3">
                <div
                  role="tablist"
                  aria-label="Inspect stage by role"
                  className="relative grid grid-cols-3 border-b border-[#E6DDD0]"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-1/3 bg-primary-600 transition-transform duration-300 ease-out"
                    style={{
                      transform: `translateX(${activeLensIndex * 100}%)`,
                    }}
                  />
                  {LENS_TABS.map((tab) => {
                    const selected = tab.id === lens;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setLens(tab.id)}
                        className={`py-2 text-xs sm:text-sm font-medium transition-colors ${
                          selected ? "text-deep" : "text-body hover:text-deep"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <p
                  key={`${chapter.id}-${lens}`}
                  className="alma-step-enter text-sm text-deep leading-relaxed min-h-[48px]"
                >
                  {chapter.lenses[lens]}
                </p>
              </div>
            </div>

            {/* Slideshow transport */}
            <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#EEE6DA]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPlaying((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DDD0] bg-parchment/70 px-3 py-1.5 text-xs font-medium text-deep hover:border-deep/35 transition-colors"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Auto-play</span>
                    </>
                  )}
                </button>
                <span className="text-xs text-body tabular-nums pl-1">
                  {chapter.number} / 0{CHAPTERS.length}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    goPrev();
                  }}
                  aria-label="Previous chapter"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#E6DDD0] bg-white text-deep hover:border-deep/35 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    goNext();
                  }}
                  aria-label="Next chapter"
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-deep text-white text-xs font-medium hover:bg-primary-600 transition-colors"
                >
                  <span>
                    {activeIndex === CHAPTERS.length - 1 ? "Restart" : "Next"}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {/* Right interactive architectural schematic canvas */}
          <div className="lg:col-span-7 bg-[#FCF9F4] border-t lg:border-t-0 lg:border-l border-[#E6DDD0] p-5 sm:p-7 lg:p-8">
            {renderVisual()}
          </div>
        </div>
      </div>

      {/* Minimal link row */}
      <div className="flex items-center justify-end px-1">
        <Link
          href="/#directory"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:text-primary-800 transition-colors"
        >
          <span>Browse live mentor directory</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
