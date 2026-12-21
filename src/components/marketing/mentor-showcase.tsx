"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Bookmark,
  ChevronDown,
  Lock,
  Search,
  X,
} from "lucide-react";
import { Reveal } from "@/components/shared/reveal";

interface ShowcaseMentor {
  id: string;
  name: string;
  photoUrl: string;
  gradYear: string;
  gradYearNum: number;
  degree: string;
  role: string;
  company: string;
  track: string;
  jobGroup: string;
  cadence: string;
  sessionsCompleted: number;
  activeMentees: number;
  maxMentees: number;
  bio: string;
  topics: string[];
  skills: string[];
}

const TRACK_FILTERS = [
  { id: "all", label: "All fields" },
  { id: "engineering", label: "Engineering" },
  { id: "product", label: "Product & Design" },
  { id: "data", label: "Data & AI" },
  { id: "cloud", label: "Cloud & Systems" },
  { id: "finance", label: "Finance" },
  { id: "startup", label: "Founders" },
];

const MENTORS: ShowcaseMentor[] = [
  {
    id: "priya-n",
    name: "Priya N.",
    photoUrl: "/mentors/priya-n.png",
    gradYear: "Class of '17",
    gradYearNum: 2017,
    degree: "B.Tech CSE",
    role: "Staff Software Engineer",
    company: "Atlassian",
    track: "engineering",
    jobGroup: "Staff / Senior Engineer",
    cadence: "Bi-weekly",
    sessionsCompleted: 24,
    activeMentees: 1,
    maxMentees: 2,
    bio: "Mentors final-year students on distributed backend systems, code reviews, and technical interviews.",
    topics: [
      "Mock backend architecture walkthroughs",
      "Structuring final-year capstone systems",
      "Navigating early-career engineering feedback",
    ],
    skills: ["System Design", "TypeScript", "Backend"],
  },
  {
    id: "arjun-m",
    name: "Arjun M.",
    photoUrl: "/mentors/arjun-m.png",
    gradYear: "Class of '15",
    gradYearNum: 2015,
    degree: "B.Des + MBA",
    role: "Principal Product Designer",
    company: "Razorpay",
    track: "product",
    jobGroup: "Design Lead",
    cadence: "Weekly",
    sessionsCompleted: 31,
    activeMentees: 2,
    maxMentees: 3,
    bio: "Helps product and design students turn class projects into strong case studies and defend product trade-offs.",
    topics: [
      "Portfolio & case study narrative critique",
      "Design systems and component architecture",
      "Product whiteboard interview rounds",
    ],
    skills: ["Product Strategy", "Portfolio Review", "Design Systems"],
  },
  {
    id: "ananya-s",
    name: "Ananya S.",
    photoUrl: "/mentors/ananya-s.png",
    gradYear: "Class of '18",
    gradYearNum: 2018,
    degree: "M.Tech Data Science",
    role: "Senior Applied Scientist",
    company: "Adobe Research",
    track: "data",
    jobGroup: "Data / ML Scientist",
    cadence: "Bi-weekly",
    sessionsCompleted: 19,
    activeMentees: 1,
    maxMentees: 3,
    bio: "Guides students moving from academic ML notebooks to production retrieval pipelines and evaluation harnesses.",
    topics: [
      "Evaluating retrieval and NLP pipelines",
      "Transitioning thesis work into research internships",
      "Writing reproducible ML experiment reports",
    ],
    skills: ["Machine Learning", "Python", "NLP & RAG"],
  },
  {
    id: "rohan-k",
    name: "Rohan K.",
    photoUrl: "/mentors/rohan-k.png",
    gradYear: "Class of '14",
    gradYearNum: 2014,
    degree: "B.Tech ECE",
    role: "Director of Cloud Platform",
    company: "Freshworks",
    track: "cloud",
    jobGroup: "Staff / Senior Engineer",
    cadence: "Monthly",
    sessionsCompleted: 28,
    activeMentees: 2,
    maxMentees: 2,
    bio: "Advises students targeting SRE and cloud infrastructure roles, from networking fundamentals to reliability.",
    topics: [
      "Linux & Kubernetes debugging drills",
      "Incident post-mortems and observability",
      "Preparing for SRE & platform internships",
    ],
    skills: ["Kubernetes", "Site Reliability", "AWS"],
  },
  {
    id: "meera-v",
    name: "Meera V.",
    photoUrl: "/mentors/meera-v.png",
    gradYear: "Class of '16",
    gradYearNum: 2016,
    degree: "BBA Finance",
    role: "VP, Product Analytics",
    company: "Paytm Money",
    track: "finance",
    jobGroup: "Product Manager",
    cadence: "Bi-weekly",
    sessionsCompleted: 15,
    activeMentees: 1,
    maxMentees: 2,
    bio: "Supports undergraduates preparing for fintech product analytics, SQL case studies, and career transitions.",
    topics: [
      "Fintech funnel and cohort metrics modeling",
      "SQL & analytical case interview prep",
      "Moving from engineering or commerce into analytics",
    ],
    skills: ["Financial Modeling", "SQL & Analytics", "Case Prep"],
  },
  {
    id: "kabir-d",
    name: "Kabir D.",
    photoUrl: "/mentors/kabir-d.png",
    gradYear: "Class of '13",
    gradYearNum: 2013,
    degree: "B.Tech IT",
    role: "Co-founder & CTO",
    company: "Kinetix Labs",
    track: "startup",
    jobGroup: "Founder / CTO",
    cadence: "Bi-weekly",
    sessionsCompleted: 22,
    activeMentees: 1,
    maxMentees: 2,
    bio: "Partners with student builders shipping side projects and early startups on MVP scoping and technical architecture.",
    topics: [
      "Scoping an MVP you can ship in two weeks",
      "Running honest customer discovery interviews",
      "Early engineering architecture trade-offs",
    ],
    skills: ["Startup 0-to-1", "TypeScript", "System Design"],
  },
];

function HeroCohortHighlight({
  onSelectMentor,
}: {
  onSelectMentor: (mentor: ShowcaseMentor) => void;
}) {
  return (
    <div className="space-y-6 lg:pl-6">
      {/* Overlapping 3D avatar strip across the active alumni cohort */}
      <div className="flex flex-wrap items-center gap-3.5">
        <div className="flex items-center -space-x-2.5">
          {MENTORS.map((mentor) => (
            <button
              key={mentor.id}
              type="button"
              onClick={() => onSelectMentor(mentor)}
              title={`${mentor.name} · ${mentor.role}`}
              className="w-11 h-11 rounded-full overflow-hidden ring-2 ring-[#FAF6F0] bg-[#FAF4EC] relative transition-transform duration-150 hover:-translate-y-1 hover:z-10 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary-600 cursor-pointer"
            >
              <Image
                src={mentor.photoUrl}
                alt={mentor.name}
                fill
                sizes="44px"
                className="object-cover"
              />
            </button>
          ))}
        </div>

        <div className="text-xs leading-snug">
          <p className="font-semibold text-deep">
            {MENTORS.length} verified LPU alumni
          </p>
          <p className="text-body">2–3 active mentees max per mentor</p>
        </div>
      </div>

      {/* Editorial quote highlighting why capped rosters matter */}
      <blockquote className="border-l-2 border-primary-600 pl-5 space-y-3">
        <p className="font-serif text-xl sm:text-[22px] text-deep leading-[1.38]">
          &ldquo;Capping my roster at two students means I can read every capstone doc beforehand and show up prepared for every call.&rdquo;
        </p>
        <footer className="text-xs text-body">
          <span className="font-semibold text-deep">Priya N.</span> · Staff Software Engineer, Atlassian · Class of &apos;17
        </footer>
      </blockquote>

      {/* Simple contrast without box borders */}
      <div className="pt-4 border-t border-[#E6DDD0] grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div>
          <span className="text-body/75 block">Cold outreach</span>
          <span className="text-body">Sent blind into full inboxes</span>
        </div>
        <div>
          <span className="text-primary-700 font-medium block">Inside Alma</span>
          <span className="text-deep font-medium">Open seats verified upfront</span>
        </div>
      </div>
    </div>
  );
}

const HOW_IT_WORKS_STEPS = [
  {
    number: "01",
    title: "Find an alumnus with open seats",
    description:
      "Browse accredited Lovely Professional University graduates by discipline, topics covered, and live remaining bandwidth.",
  },
  {
    number: "02",
    title: "Send one focused introduction",
    description:
      "Active pending requests are capped per student and expire after 14 days, keeping mentor inboxes quiet and responsive.",
  },
  {
    number: "03",
    title: "Meet and track goals in Alma",
    description:
      "Keep agendas, checklists, and messages inside your mentorship room while personal emails and phone numbers stay private.",
  },
];

const COHORT_QUOTES = [
  {
    quote:
      "I could see Priya had one seat left before writing my note. Two architecture reviews with her fixed gaps in my capstone project I had missed for months.",
    author: "Raghav Sharma",
    role: "B.Tech CSE · Class of 2026",
  },
  {
    quote:
      "Monthly infrastructure drills with two students are sustainable even during incident weeks—every session starts with clear prep notes.",
    author: "Rohan K.",
    role: "Director of Cloud Platform, Freshworks · Class of '14",
  },
  {
    quote:
      "Having an alumnus critique our design trade-offs on the same shared checklist each fortnight gave me concrete talking points for internship loops.",
    author: "Sneha Kulkarni",
    role: "B.Des Product Design · Class of 2025",
  },
];

const FAQS = [
  {
    q: "How are LPU alumni credentials verified before joining?",
    a: "University staff review graduation year, degree record, and employment details before an alumni profile appears in student search.",
  },
  {
    q: "How does Alma stop mentors from getting overwhelmed?",
    a: "Every alumnus sets a firm active mentee cap (for example, 2 seats). Once full, new requests stop automatically and intake can be paused anytime.",
  },
  {
    q: "Are alumni emails or phone numbers shared with students?",
    a: "No. Personal contact details stay stripped on the server boundary. Discovery, scheduling, goal tracking, and chat run completely inside Alma.",
  },
];

function SeatMeter({
  activeMentees,
  maxMentees,
}: {
  activeMentees: number;
  maxMentees: number;
}) {
  const safeMax = Math.max(1, maxMentees);
  const clampedActive = Math.min(safeMax, Math.max(0, activeMentees));
  const openSeats = Math.max(0, safeMax - clampedActive);

  return (
    <div className="inline-flex items-center gap-2 text-xs tabular-nums shrink-0">
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        {Array.from({ length: safeMax }).map((_, index) => {
          const isOccupied = index < clampedActive;
          return (
            <span
              key={index}
              className={`w-2 h-2 rounded-[2px] ${
                isOccupied ? "bg-deep/25" : "bg-primary-600"
              }`}
            />
          );
        })}
      </span>
      <span className={openSeats > 0 ? "font-semibold text-deep" : "font-medium text-body"}>
        {openSeats === 0
          ? `Full (${clampedActive}/${safeMax})`
          : `${openSeats} of ${safeMax} open`}
      </span>
    </div>
  );
}

export function MentorShowcase() {
  const searchParams = useSearchParams();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [heroQuery, setHeroQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTrack, setSelectedTrack] = useState("all");
  const [selectedRole, setSelectedRole] = useState("all");
  const [selectedSkill, setSelectedSkill] = useState<string | null>(null);
  const [openSeatsOnly, setOpenSeatsOnly] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<"recommended" | "sessions" | "newest" | "name">(
    "recommended"
  );

  const [selectedMentor, setSelectedMentor] = useState<ShowcaseMentor | null>(null);
  const [introDraft, setIntroDraft] = useState("");

  useEffect(() => {
    const q = searchParams.get("q");
    const track = searchParams.get("track");
    if (q) {
      setSearchQuery(q);
      setHeroQuery(q);
    }
    if (track) setSelectedTrack(track);
  }, [searchParams]);

  // Light-dismiss fallback for browsers lacking <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const openMentorDialog = (mentor: ShowcaseMentor) => {
    setSelectedMentor(mentor);
    setIntroDraft(
      `Hi ${mentor.name.split(" ")[0]}, I'm studying ${mentor.degree.split(" ")[0]} at LPU and would love advice on ${mentor.skills[0].toLowerCase()} and preparing for upcoming roles.`
    );
    requestAnimationFrame(() => {
      dialogRef.current?.showModal();
    });
  };

  const closeMentorDialog = () => {
    dialogRef.current?.close();
  };

  const toggleSaved = (id: string) => {
    setSavedIds((prev) => {
      const next = prev.includes(id)
        ? prev.filter((item) => item !== id)
        : [...prev, id];
      if (next.length === 0) {
        setSavedOnly(false);
      }
      return next;
    });
  };

  const roleOptions = useMemo(
    () => Array.from(new Set(MENTORS.map((m) => m.jobGroup))),
    []
  );

  const filteredMentors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = MENTORS.filter((mentor) => {
      if (selectedTrack !== "all" && mentor.track !== selectedTrack) return false;
      if (selectedRole !== "all" && mentor.jobGroup !== selectedRole) return false;
      if (selectedSkill && !mentor.skills.includes(selectedSkill)) return false;
      if (openSeatsOnly && mentor.activeMentees >= mentor.maxMentees) return false;
      if (savedOnly && !savedIds.includes(mentor.id)) return false;
      if (!q) return true;

      const haystack = [
        mentor.name,
        mentor.role,
        mentor.company,
        mentor.degree,
        mentor.bio,
        ...mentor.skills,
      ]
        .join(" ")
        .toLowerCase();

      return q
        .split(/\s+/)
        .filter(Boolean)
        .every((token) => haystack.includes(token));
    });

    return [...list].sort((a, b) => {
      if (sortBy === "sessions") return b.sessionsCompleted - a.sessionsCompleted;
      if (sortBy === "newest") return b.gradYearNum - a.gradYearNum;
      if (sortBy === "name") return a.name.localeCompare(b.name);
      // Recommended: prioritize balanced mentor activity + availability
      const openA = a.maxMentees - a.activeMentees > 0 ? 1 : 0;
      const openB = b.maxMentees - b.activeMentees > 0 ? 1 : 0;
      return openB - openA || b.sessionsCompleted - a.sessionsCompleted;
    });
  }, [
    searchQuery,
    selectedTrack,
    selectedRole,
    selectedSkill,
    openSeatsOnly,
    savedOnly,
    savedIds,
    sortBy,
  ]);

  const totalOpenSeats = useMemo(
    () =>
      filteredMentors.reduce(
        (sum, mentor) => sum + Math.max(0, mentor.maxMentees - mentor.activeMentees),
        0
      ),
    [filteredMentors]
  );

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedTrack !== "all" ||
    selectedRole !== "all" ||
    Boolean(selectedSkill) ||
    openSeatsOnly ||
    savedOnly;

  const clearAllFilters = () => {
    setHeroQuery("");
    setSearchQuery("");
    setSelectedTrack("all");
    setSelectedRole("all");
    setSelectedSkill(null);
    setOpenSeatsOnly(false);
    setSavedOnly(false);
  };

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchQuery(heroQuery.trim());
    document.getElementById("directory")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div>
      {/* =====================================================================
          1. COMPACT EDITORIAL HERO WITH REAL MENTOR PREVIEWS
      ====================================================================== */}
      <section className="max-w-[1380px] mx-auto px-4 sm:px-6 pt-8 sm:pt-11 pb-8 sm:pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-4">
            <h1
              style={{ "--stagger": 0 } as React.CSSProperties}
              className="alma-enter font-serif text-[34px] sm:text-[46px] lg:text-[50px] font-medium tracking-[-0.025em] leading-[1.07] text-deep text-balance"
            >
              Connect with alumni who have time to mentor.
            </h1>

            <p
              style={{ "--stagger": 1 } as React.CSSProperties}
              className="alma-enter text-sm sm:text-base text-body max-w-xl leading-relaxed"
            >
              Browse Lovely Professional University graduates by major, role, and open seats. Set shared goals and message inside Alma—with personal contact details kept private.
            </p>

            <form
              onSubmit={handleHeroSearch}
              style={{ "--stagger": 2 } as React.CSSProperties}
              className="alma-enter flex flex-col sm:flex-row items-stretch sm:items-center gap-3 max-w-xl pt-0.5"
            >
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-body/55 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={heroQuery}
                  onChange={(e) => setHeroQuery(e.target.value)}
                  placeholder="Search by skill, company, or major"
                  aria-label="Search alumni mentors"
                  className="w-full h-11 pl-10 pr-4 rounded-xl bg-white border border-[#DED4C5] text-sm text-deep placeholder:text-body/55 focus:outline-none focus:border-primary-600"
                />
              </div>
              <button
                type="submit"
                className="h-11 px-6 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 active:scale-[0.98]"
              >
                <span>Browse mentors</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>

            <div
              style={{ "--stagger": 3 } as React.CSSProperties}
              className="alma-enter pt-0.5"
            >
              <Link
                href="/register"
                className="text-sm font-semibold text-primary-700 hover:text-primary-800 inline-flex items-center gap-1 group"
              >
                <span>Apply as an alumni mentor</span>
                <ArrowRight
                  className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>

          {/* Right: Editorial Cohort Strip & Quote */}
          <div
            style={{ "--stagger": 2 } as React.CSSProperties}
            className="alma-enter lg:col-span-5"
          >
            <HeroCohortHighlight onSelectMentor={openMentorDialog} />
          </div>
        </div>
      </section>

      {/* =====================================================================
          2. INTERACTIVE 2-COLUMN ALUMNI DIRECTORY
      ====================================================================== */}
      <section
        id="directory"
        aria-label="Alumni mentor directory"
        className="scroll-mt-20 max-w-[1380px] mx-auto px-4 sm:px-6 py-8 sm:py-10 border-t border-[#E6DDD0]"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
          <div>
            <h2 className="font-serif text-3xl font-medium text-deep tracking-tight">
              Alumni directory
            </h2>
            <p className="text-sm text-body mt-1">
              See topics, save mentors or send an introduction.
            </p>
          </div>
          <p className="text-sm font-medium text-primary-700 tabular-nums shrink-0">
            {filteredMentors.length} {filteredMentors.length === 1 ? "mentor" : "mentors"} ·{" "}
            {totalOpenSeats} open {totalOpenSeats === 1 ? "seat" : "seats"}
          </p>
        </div>

        {/* Clean Horizontal Filter & Sort Controls */}
        <div className="space-y-3.5 mb-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6DDD0] pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {TRACK_FILTERS.map((track) => {
                const active = selectedTrack === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => setSelectedTrack(track.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors active:scale-[0.97] ${
                      active
                        ? "bg-deep text-parchment"
                        : "text-body hover:text-deep hover:bg-parchment-strong/70"
                    }`}
                  >
                    {track.label}
                  </button>
                );
              })}
            </div>

            {savedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSavedOnly((v) => !v)}
                className={`alma-pop-in inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors active:scale-[0.97] ${
                  savedOnly
                    ? "border-primary-600 bg-primary-50 text-primary-900"
                    : "border-[#E2D8C8] bg-white text-body hover:text-deep"
                }`}
              >
                <Bookmark
                  className={`w-3.5 h-3.5 ${
                    savedOnly ? "fill-primary-600 text-primary-600" : "fill-primary-600/20 text-primary-700"
                  }`}
                  aria-hidden="true"
                />
                <span className="tabular-nums">Shortlist ({savedIds.length})</span>
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-body/55 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by skill, company, or degree"
                aria-label="Filter mentors by skill, company, or degree"
                className="w-full h-10.5 pl-10 pr-4 rounded-xl bg-white border border-[#E2D8C8] text-sm text-deep placeholder:text-body/55 focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="relative">
              <select
                value={selectedRole}
                onChange={(e) => setSelectedRole(e.target.value)}
                aria-label="Filter by mentor role"
                className="appearance-none w-full sm:w-auto h-10.5 pl-3.5 pr-9 py-2 leading-normal rounded-xl bg-white border border-[#E2D8C8] text-sm text-deep focus:outline-none focus:border-primary-600 cursor-pointer"
              >
                <option value="all">All roles</option>
                {roleOptions.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="w-4 h-4 text-body/65 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
            </div>

            <div className="relative">
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as "recommended" | "sessions" | "newest" | "name"
                  )
                }
                aria-label="Sort mentors"
                className="appearance-none w-full sm:w-auto h-10.5 pl-3.5 pr-9 py-2 leading-normal rounded-xl bg-white border border-[#E2D8C8] text-sm text-deep focus:outline-none focus:border-primary-600 cursor-pointer"
              >
                <option value="recommended">Recommended</option>
                <option value="sessions">Most sessions</option>
                <option value="newest">Newest class year</option>
                <option value="name">Name (A–Z)</option>
              </select>
              <ChevronDown
                className="w-4 h-4 text-body/65 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
            </div>

            <label className="h-10.5 px-3.5 rounded-xl bg-white border border-[#E2D8C8] inline-flex items-center gap-2.5 text-xs font-medium text-deep cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={openSeatsOnly}
                onChange={(e) => setOpenSeatsOnly(e.target.checked)}
                className="w-4 h-4 accent-primary-600 rounded-xs cursor-pointer"
              />
              <span>Open seats only</span>
            </label>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="h-10.5 px-3.5 rounded-xl border border-[#E2D8C8] bg-white text-xs font-medium text-body hover:text-deep inline-flex items-center justify-center gap-1.5 shrink-0 active:scale-95"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>

          {selectedSkill && (
            <div className="alma-step-enter flex items-center gap-2 text-xs text-body">
              <span>Filtering by skill:</span>
              <button
                type="button"
                onClick={() => setSelectedSkill(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-primary-100 text-primary-900 font-medium"
              >
                <span>{selectedSkill}</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* 2-Column Mentor Card Grid */}
        {filteredMentors.length === 0 ? (
          <div className="alma-step-enter rounded-2xl bg-white border border-[#E6DDD0] p-12 text-center space-y-3">
            <h3 className="font-serif text-2xl font-medium text-deep">
              No mentors match those filters
            </h3>
            <p className="text-sm text-body max-w-md mx-auto">
              Clear your active filters or broaden your search to see all verified alumni.
            </p>
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-semibold bg-primary-600 hover:bg-primary-700 text-white active:scale-95"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div
            key={`${selectedTrack}-${selectedRole}-${sortBy}-${savedOnly}-${openSeatsOnly}`}
            className="grid grid-cols-1 md:grid-cols-2 gap-6"
          >
            {filteredMentors.map((mentor, index) => {
              const remaining = Math.max(0, mentor.maxMentees - mentor.activeMentees);
              const isFull = remaining === 0;
              const isSaved = savedIds.includes(mentor.id);

              return (
                <article
                  key={mentor.id}
                  style={{ "--stagger": Math.min(index, 5) } as React.CSSProperties}
                  className="alma-enter alma-card-interactive rounded-2xl bg-white border border-[#E6DDD0] hover:border-[#CBBBA4] p-6 sm:p-7 flex flex-col justify-between gap-5 shadow-2xs"
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-12 h-12 rounded-full overflow-hidden ring-1 ring-[#E6DDD0] bg-[#FAF4EC] shrink-0 relative">
                          <Image
                            src={mentor.photoUrl}
                            alt={mentor.name}
                            fill
                            sizes="48px"
                            className="object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-serif text-xl sm:text-2xl font-semibold text-deep truncate">
                            {mentor.name}
                          </h3>
                          <p className="text-xs text-body">
                            {mentor.degree} · {mentor.gradYear}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 pt-1">
                        <SeatMeter
                          activeMentees={mentor.activeMentees}
                          maxMentees={mentor.maxMentees}
                        />
                        <button
                          type="button"
                          onClick={() => toggleSaved(mentor.id)}
                          aria-label={
                            isSaved
                              ? `Remove ${mentor.name} from shortlist`
                              : `Save ${mentor.name} to shortlist`
                          }
                          aria-pressed={isSaved}
                          className={`p-1.5 rounded-lg border transition-colors active:scale-90 ${
                            isSaved
                              ? "border-primary-300 bg-primary-50 text-primary-700"
                              : "border-transparent text-body/55 hover:text-deep hover:bg-parchment"
                          }`}
                        >
                          <Bookmark
                            key={isSaved ? "saved" : "unsaved"}
                            className={`w-4 h-4 ${
                              isSaved ? "alma-pop-in fill-primary-600" : ""
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-sm font-semibold text-deep">
                        {mentor.role} · {mentor.company}
                      </p>
                      <p className="text-sm text-body leading-relaxed">{mentor.bio}</p>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {mentor.skills.map((skill) => (
                        <button
                          key={skill}
                          type="button"
                          onClick={() =>
                            setSelectedSkill((prev) => (prev === skill ? null : skill))
                          }
                          className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors active:scale-95 ${
                            selectedSkill === skill
                              ? "bg-primary-600 text-white"
                              : "bg-parchment text-deep/90 border border-[#EAE0D2] hover:bg-primary-50"
                          }`}
                        >
                          {skill}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[#EFE7DB] flex items-center justify-between gap-4 text-xs">
                    <span className="text-body tabular-nums">
                      {mentor.sessionsCompleted} sessions · {mentor.cadence}
                    </span>

                    <button
                      type="button"
                      onClick={() => openMentorDialog(mentor)}
                      className={`inline-flex items-center gap-1 font-semibold group ${
                        isFull
                          ? "text-body hover:text-deep"
                          : "text-primary-700 hover:text-primary-800"
                      }`}
                    >
                      <span>{isFull ? "View profile" : "Preview & intro"}</span>
                      <ArrowRight
                        className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* =====================================================================
          3. THREE-STEP HOW IT WORKS
      ====================================================================== */}
      <section className="max-w-[1380px] mx-auto px-4 sm:px-6 py-14 sm:py-16 border-t border-[#E6DDD0]">
        <Reveal>
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="font-serif text-3xl font-medium text-deep tracking-tight">
                  How it works
                </h2>
                <p className="text-sm text-body">
                  Three safeguards that keep mentoring responsive for students and alumni alike.
                </p>
              </div>
              <Link
                href="/how-it-works"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-700 hover:text-primary-800 shrink-0"
              >
                <span>Open interactive walkthrough</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="rounded-2xl bg-white border border-[#E6DDD0] grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E6DDD0]">
              {HOW_IT_WORKS_STEPS.map((step) => (
                <div key={step.number} className="p-7 sm:p-8 space-y-2.5">
                  <span className="font-serif text-2xl font-normal text-deep/25 tabular-nums block">
                    {step.number}
                  </span>
                  <h3 className="font-serif text-xl font-medium text-deep">
                    {step.title}
                  </h3>
                  <p className="text-sm text-body leading-relaxed">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Reveal>
      </section>

      {/* =====================================================================
          4. COHORT VOICES (QUOTES)
      ====================================================================== */}
      <section className="max-w-[1380px] mx-auto px-4 sm:px-6 py-14 sm:py-16 border-t border-[#E6DDD0]">
        <Reveal>
          <div className="space-y-8">
            <h2 className="font-serif text-3xl font-medium text-deep tracking-tight">
              From students and alumni mentors
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {COHORT_QUOTES.map((item) => (
                <blockquote
                  key={item.author}
                  className="rounded-2xl bg-white border border-[#E6DDD0] p-7 flex flex-col justify-between gap-6"
                >
                  <p className="font-serif text-lg text-deep leading-relaxed">
                    &ldquo;{item.quote}&rdquo;
                  </p>
                  <footer className="pt-4 border-t border-[#EEE6DA] space-y-0.5">
                    <p className="text-sm font-semibold text-deep">{item.author}</p>
                    <p className="text-xs text-body">{item.role}</p>
                  </footer>
                </blockquote>
              ))}
            </div>
          </div>
        </Reveal>
      </section>

      {/* =====================================================================
          5. COMMON QUESTIONS & CLOSING CALL TO ACTION
      ====================================================================== */}
      <section
        aria-labelledby="faq-heading"
        className="max-w-[1380px] mx-auto px-4 sm:px-6 py-14 sm:py-16 border-t border-[#E6DDD0] space-y-14"
      >
        <Reveal>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-4 space-y-2">
              <h2 id="faq-heading" className="font-serif text-3xl font-medium text-deep">
                Common questions
              </h2>
              <p className="text-sm text-body">
                Verification, seat limits, and privacy across your LPU cohort.
              </p>
            </div>

            <div className="lg:col-span-8 alma-faq divide-y divide-[#E6DDD0] border-y border-[#E6DDD0]">
              {FAQS.map((item, idx) => (
                <details key={item.q} open={idx === 0} className="group py-4">
                  <summary className="flex items-center justify-between gap-4 cursor-pointer text-left text-sm sm:text-base font-medium text-deep hover:text-primary-700 py-1">
                    <span>{item.q}</span>
                    <ChevronDown
                      className="w-4 h-4 text-body/65 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="pt-2.5 pb-1 text-sm text-body leading-relaxed max-w-[65ch]">
                    {item.a}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </Reveal>

        {/* Closing Call to Action */}
        <div className="rounded-2xl border border-[#E6DDD0] bg-white px-7 py-8 sm:px-10 sm:py-9 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-xl">
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-deep tracking-tight">
              Start a conversation with an alumnus who has room to help.
            </h2>
            <p className="text-sm text-body">
              Explore open seats across Lovely Professional University alumni or register to send your first intro.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() =>
                document
                  .getElementById("directory")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
              className="inline-flex items-center gap-2 rounded-full bg-primary-600 hover:bg-primary-700 px-6 py-3 text-sm font-semibold text-white transition-colors"
            >
              <span>Browse mentors</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <Link
              href="/register"
              className="inline-flex items-center justify-center rounded-full border border-[#D5C9B6] bg-white px-6 py-3 text-sm font-medium text-deep hover:border-deep/40 transition-colors"
            >
              Create an account
            </Link>
          </div>
        </div>
      </section>

      {/* =====================================================================
          6. NATIVE <DIALOG> MENTOR QUICK-VIEW & INTRO COMPOSER
      ====================================================================== */}
      <dialog
        ref={dialogRef}
        closedby="any"
        aria-labelledby="mentor-dialog-title"
        className="alma-dialog m-auto w-[min(92vw,560px)] rounded-2xl bg-white text-deep border border-[#E6DDD0] p-0 shadow-2xl"
      >
        {selectedMentor && (
          <div className="p-6 sm:p-7 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-full overflow-hidden ring-1 ring-[#E6DDD0] bg-[#FAF4EC] shrink-0 relative">
                  <Image
                    src={selectedMentor.photoUrl}
                    alt={selectedMentor.name}
                    fill
                    sizes="48px"
                    className="object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <h2
                    id="mentor-dialog-title"
                    className="font-serif text-2xl font-semibold text-deep"
                  >
                    {selectedMentor.name}
                  </h2>
                  <p className="text-xs text-body">
                    {selectedMentor.role} · {selectedMentor.company} ({selectedMentor.gradYear})
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeMentorDialog}
                aria-label="Close mentor preview"
                className="p-2 rounded-lg text-body hover:text-deep hover:bg-parchment active:scale-95"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-[#EEE6DA]">
              <SeatMeter
                activeMentees={selectedMentor.activeMentees}
                maxMentees={selectedMentor.maxMentees}
              />
              <span className="text-xs text-body tabular-nums">
                {selectedMentor.sessionsCompleted} sessions · {selectedMentor.cadence} cadence
              </span>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-deep">Topics covered</p>
              <ul className="space-y-1.5 text-sm text-body">
                {selectedMentor.topics.map((topic) => (
                  <li key={topic} className="flex items-start gap-2">
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-primary-600 mt-2 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{topic}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="intro-draft-textarea" className="font-semibold text-deep">
                  Draft an intro note
                </label>
                <span className="text-body tabular-nums">{introDraft.length}/280</span>
              </div>

              <textarea
                id="intro-draft-textarea"
                rows={3}
                maxLength={280}
                value={introDraft}
                onChange={(e) => setIntroDraft(e.target.value)}
                autoFocus
                className="w-full rounded-xl bg-parchment/50 border border-[#DED4C5] p-3 text-sm text-deep placeholder:text-body/55 focus:outline-none focus:border-primary-600"
              />

              <div className="flex flex-wrap gap-1.5">
                {selectedMentor.skills.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() =>
                      setIntroDraft(
                        `Hi ${selectedMentor.name.split(" ")[0]}, I'm targeting roles involving ${skill} and would value 20 minutes to review my prep plan.`
                      )
                    }
                    className="px-2.5 py-1 rounded-md text-xs bg-parchment border border-[#E6DDD0] text-deep hover:bg-primary-50 active:scale-95"
                  >
                    Use “{skill}” opener
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-body inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-primary-700" aria-hidden="true" />
                <span>Sent privately inside Alma</span>
              </span>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={closeMentorDialog}
                  className="px-4 py-2 rounded-full text-xs font-medium border border-[#DACFBE] text-deep hover:bg-parchment active:scale-95"
                >
                  Close
                </button>
                <Link
                  href="/register"
                  onClick={closeMentorDialog}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-semibold bg-primary-600 hover:bg-primary-700 text-white active:scale-95"
                >
                  <span>Continue to send</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
