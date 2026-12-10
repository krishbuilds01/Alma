"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  Search,
  Sparkles,
  MapPin,
  Building2,
  Clock,
  ExternalLink,
  CheckCircle2,
  Filter,
  X,
  Send,
  Loader2,
  ShieldCheck,
  RotateCcw,
  ArrowUpDown,
  Calendar,
} from "lucide-react";
import {
  JOB_DOMAINS,
  JOB_TYPES,
  WORK_MODES,
  type JobDomain,
  type JobType,
  type WorkMode,
} from "@/lib/job-constants";
import { requestJobReferral, type StudentJobFeedItem } from "@/actions/jobs";

interface StudentJobsFeedProps {
  initialJobs: StudentJobFeedItem[];
  studentDefaults: {
    resumeUrl?: string;
    portfolioUrl?: string;
  };
}

type SortOption = "newest" | "referrals_first" | "company_az";

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const diffMins = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMins < 60) return diffMins <= 1 ? "Just now" : `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "1d ago";
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(isoDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export function StudentJobsFeed({
  initialJobs,
  studentDefaults,
}: StudentJobsFeedProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // View & Filter states
  const [activeTab, setActiveTab] = useState<"all" | "my_referrals">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [referralOnly, setReferralOnly] = useState(false);
  const [selectedDomain, setSelectedDomain] = useState<"All" | JobDomain>("All");
  const [selectedJobType, setSelectedJobType] = useState<"All" | JobType>("All");
  const [selectedWorkMode, setSelectedWorkMode] = useState<"All" | WorkMode>("All");
  const [locationQuery, setLocationQuery] = useState("");
  const [selectedTechs, setSelectedTechs] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<SortOption>("newest");

  // Detail & Referral Modal state
  const [activeJob, setActiveJob] = useState<StudentJobFeedItem | null>(null);
  const [referralModalJob, setReferralModalJob] = useState<StudentJobFeedItem | null>(null);
  const [referralNote, setReferralNote] = useState("");
  const [resumeUrl, setResumeUrl] = useState(studentDefaults.resumeUrl || "");
  const [portfolioUrl, setPortfolioUrl] = useState(studentDefaults.portfolioUrl || "");
  const [referralError, setReferralError] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (referralModalJob) {
          setReferralModalJob(null);
        } else if (activeJob) {
          setActiveJob(null);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeJob, referralModalJob]);

  const myReferrals = useMemo(
    () => initialJobs.filter((j) => Boolean(j.myReferralStatus)),
    [initialJobs]
  );

  const availableTechTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const job of initialJobs) {
      for (const tag of job.techStack) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 18)
      .map(([tag]) => tag);
  }, [initialJobs]);

  const filteredJobs = useMemo(() => {
    const base = activeTab === "my_referrals" ? myReferrals : initialJobs;
    const q = searchQuery.trim().toLowerCase();
    const locQ = locationQuery.trim().toLowerCase();

    const matched = base.filter((job) => {
      if (referralOnly && !job.offersReferral) return false;
      if (selectedDomain !== "All" && job.domain !== selectedDomain) return false;
      if (selectedJobType !== "All" && job.jobType !== selectedJobType) return false;
      if (selectedWorkMode !== "All" && job.workMode !== selectedWorkMode) return false;
      if (locQ && !job.location.toLowerCase().includes(locQ)) return false;

      if (selectedTechs.length > 0) {
        const jobTechLower = job.techStack.map((t) => t.toLowerCase());
        const hasAll = selectedTechs.every((t) => jobTechLower.includes(t.toLowerCase()));
        if (!hasAll) return false;
      }

      if (q) {
        const haystack = [
          job.title,
          job.company,
          job.domain,
          job.location,
          job.description,
          job.postedBy.name,
          ...job.techStack,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return [...matched].sort((a, b) => {
      if (sortBy === "referrals_first") {
        if (a.offersReferral !== b.offersReferral) return a.offersReferral ? -1 : 1;
      } else if (sortBy === "company_az") {
        return a.company.localeCompare(b.company);
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [
    activeTab,
    myReferrals,
    initialJobs,
    searchQuery,
    referralOnly,
    selectedDomain,
    selectedJobType,
    selectedWorkMode,
    locationQuery,
    selectedTechs,
    sortBy,
  ]);

  const hasActiveFilters =
    Boolean(searchQuery) ||
    referralOnly ||
    selectedDomain !== "All" ||
    selectedJobType !== "All" ||
    selectedWorkMode !== "All" ||
    Boolean(locationQuery) ||
    selectedTechs.length > 0;

  function resetFilters() {
    setSearchQuery("");
    setReferralOnly(false);
    setSelectedDomain("All");
    setSelectedJobType("All");
    setSelectedWorkMode("All");
    setLocationQuery("");
    setSelectedTechs([]);
  }

  function toggleTechFilter(tag: string) {
    setSelectedTechs((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  }

  function openReferralModal(job: StudentJobFeedItem) {
    setReferralError(null);
    setReferralNote("");
    setResumeUrl(studentDefaults.resumeUrl || "");
    setPortfolioUrl(studentDefaults.portfolioUrl || "");
    setReferralModalJob(job);
  }

  function handleReferralSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!referralModalJob) return;
    setReferralError(null);

    startTransition(async () => {
      const result = await requestJobReferral({
        jobPostId: referralModalJob.id,
        note: referralNote,
        resumeUrl,
        portfolioUrl,
      });

      if (result?.error) {
        setReferralError(result.error);
        return;
      }

      setReferralModalJob(null);
      setActiveJob(null);
      router.refresh();
    });
  }

  const referralJobsCount = initialJobs.filter((j) => j.offersReferral).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Hero Banner */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-2xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200/80 text-amber-800 text-xs font-semibold mb-2">
            <Briefcase className="w-3.5 h-3.5" />
            Alumni Career Feed
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900">
            Jobs &amp; Alumni Referrals
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Open to all students regardless of mentorship pairing — explore roles shared directly
            by verified alumni and request referrals inside Alma.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="px-4 py-2.5 rounded-xl bg-stone-50 border border-slate-200/80 text-center">
            <p className="text-lg font-bold text-stone-900">{initialJobs.length}</p>
            <p className="text-[11px] font-medium text-slate-500">Active Roles</p>
          </div>
          <div className="px-4 py-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-center">
            <p className="text-lg font-bold text-amber-800">{referralJobsCount}</p>
            <p className="text-[11px] font-medium text-amber-700">With Referrals</p>
          </div>
        </div>
      </div>

      {/* Top View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200/80 rounded-xl shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === "all"
                ? "bg-stone-900 text-white"
                : "text-slate-600 hover:text-stone-900 hover:bg-slate-50"
            }`}
          >
            All Opportunities ({initialJobs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("my_referrals")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === "my_referrals"
                ? "bg-stone-900 text-white"
                : "text-slate-600 hover:text-stone-900 hover:bg-slate-50"
            }`}
          >
            My Referral Requests
            {myReferrals.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                  activeTab === "my_referrals"
                    ? "bg-amber-400 text-stone-950"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {myReferrals.length}
              </span>
            )}
          </button>
        </div>

        <div className="inline-flex items-center gap-2 bg-white border border-slate-200/80 rounded-xl px-3 py-1.5 shadow-2xs">
          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
          <select
            aria-label="Sort jobs"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="text-xs font-semibold text-stone-800 bg-transparent focus:outline-none cursor-pointer"
          >
            <option value="newest">Newest First</option>
            <option value="referrals_first">Referrals First</option>
            <option value="company_az">Company A–Z</option>
          </select>
        </div>
      </div>

      {/* Filter Panel */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row gap-3">
          {/* Search */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by role, company, tech stack (e.g. React, PyTorch, AWS)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
          </div>

          {/* Location */}
          <div className="relative w-full lg:w-56">
            <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter location (e.g. Bengaluru)"
              value={locationQuery}
              onChange={(e) => setLocationQuery(e.target.value)}
              className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
          </div>

          {/* Referral Toggle */}
          <button
            type="button"
            onClick={() => setReferralOnly((v) => !v)}
            className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
              referralOnly
                ? "bg-amber-500 border-amber-500 text-white shadow-xs"
                : "bg-amber-50/60 border-amber-200 text-amber-800 hover:bg-amber-100/70"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Referral Available Only
          </button>
        </div>

        {/* One-Click Domain Quick Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setSelectedDomain("All")}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              selectedDomain === "All"
                ? "bg-stone-900 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
            }`}
          >
            All Domains
          </button>
          {JOB_DOMAINS.map((domain) => (
            <button
              key={domain}
              type="button"
              onClick={() =>
                setSelectedDomain((prev) => (prev === domain ? "All" : domain))
              }
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                selectedDomain === domain
                  ? "bg-stone-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
              }`}
            >
              {domain}
            </button>
          ))}
        </div>

        {/* Job Type & Work Mode Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Job Type
            </label>
            <select
              value={selectedJobType}
              onChange={(e) => setSelectedJobType(e.target.value as "All" | JobType)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            >
              <option value="All">All Job Types</option>
              {JOB_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Work Mode
            </label>
            <select
              value={selectedWorkMode}
              onChange={(e) => setSelectedWorkMode(e.target.value as "All" | WorkMode)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            >
              <option value="All">All Work Modes</option>
              {WORK_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Tech Stack Quick Chips */}
        {availableTechTags.length > 0 && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 mr-1">
              <Filter className="w-3 h-3" />
              Tech Stack:
            </span>
            {availableTechTags.map((tag) => {
              const active = selectedTechs.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTechFilter(tag)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-stone-900 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        )}

        {/* Active Filter Summary */}
        <div className="flex items-center justify-between pt-1 text-xs text-slate-500">
          <span>
            Showing <strong className="text-stone-900">{filteredJobs.length}</strong>{" "}
            {activeTab === "my_referrals" ? "referral requests" : "opportunities"}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Job Feed Grid */}
      {filteredJobs.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-stone-100 flex items-center justify-center mx-auto mb-3 text-stone-600">
            <Briefcase className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-stone-900">
            {activeTab === "my_referrals"
              ? "No referral requests submitted yet"
              : initialJobs.length === 0
              ? "No alumni job postings yet"
              : "No opportunities match your filters"}
          </h2>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            {activeTab === "my_referrals"
              ? "Browse active opportunities with the Referral Available badge to submit your first request."
              : initialJobs.length === 0
              ? "Check back soon as verified alumni share openings and referral opportunities."
              : "Try clearing some tech stack, location, or referral filters to see more roles."}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800 cursor-pointer"
            >
              Clear All Filters
            </button>
          ) : activeTab === "my_referrals" ? (
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800 cursor-pointer"
            >
              Browse All Opportunities
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredJobs.map((job) => {
            const slotsFull = Boolean(
              job.referralLimit && job.referralCount >= job.referralLimit
            );

            return (
              <div
                key={job.id}
                className="bg-white border border-slate-200/80 hover:border-slate-300 rounded-2xl p-5 sm:p-6 shadow-2xs transition-all flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  {/* Top Badges */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-stone-100 text-stone-800 border border-stone-200/70">
                        {job.domain}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-50 text-slate-700 border border-slate-200/80">
                        {job.jobType}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-50 text-slate-700 border border-slate-200/80">
                        {job.workMode}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {job.offersReferral ? (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                            slotsFull
                              ? "bg-slate-100 text-slate-600 border-slate-200"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          <Sparkles className="w-3 h-3" />
                          {slotsFull ? "Referral Slots Full" : "Referral Available"}
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-50 text-slate-500 border border-slate-200/80">
                          Direct Apply
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Title & Company */}
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-lg font-bold text-stone-900 leading-snug">
                        {job.title}
                      </h2>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 shrink-0 pt-0.5">
                        <Calendar className="w-3 h-3" />
                        {formatRelativeTime(job.createdAt)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600 mt-1">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-stone-800">
                        <Building2 className="w-3.5 h-3.5 text-slate-400" />
                        {job.company}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {job.location}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {job.experienceLevel}
                      </span>
                      {job.salaryRange && (
                        <span className="text-emerald-700 font-semibold">{job.salaryRange}</span>
                      )}
                    </div>
                  </div>

                  {/* Description preview */}
                  <p className="text-sm text-slate-600 line-clamp-3 leading-relaxed">
                    {job.description}
                  </p>

                  {/* Clickable Tech Stack */}
                  {job.techStack.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {job.techStack.slice(0, 7).map((tech) => {
                        const isSelected = selectedTechs.includes(tech);
                        return (
                          <button
                            key={tech}
                            type="button"
                            onClick={() => toggleTechFilter(tech)}
                            title={`Filter by ${tech}`}
                            className={`px-2 py-0.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-stone-900 text-white"
                                : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                            }`}
                          >
                            {tech}
                          </button>
                        );
                      })}
                      {job.techStack.length > 7 && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-50 text-slate-500 text-xs">
                          +{job.techStack.length - 7} more
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer: Alumni Poster + Actions */}
                <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-stone-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {job.postedBy.name
                        .split(/\s+/)
                        .map((p) => p[0])
                        .join("")
                        .slice(0, 2)
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-stone-900 truncate flex items-center gap-1">
                        {job.postedBy.name}
                        {job.postedBy.isVerified && (
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {[
                          job.postedBy.designation,
                          job.postedBy.company,
                          job.postedBy.graduationYear
                            ? `'${String(job.postedBy.graduationYear).slice(-2)}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Verified Alumni"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveJob(job)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-stone-800 transition-colors cursor-pointer"
                    >
                      View Details
                    </button>

                    {job.applyUrl && (
                      <a
                        href={job.applyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-stone-800 transition-colors"
                      >
                        Apply
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}

                    {job.offersReferral && (
                      <>
                        {job.myReferralStatus === "referred" ? (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Referred
                          </span>
                        ) : job.myReferralStatus === "pending" ? (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                            Referral Requested
                          </span>
                        ) : job.myReferralStatus === "declined" ? (
                          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-xs font-semibold">
                            Referral Declined
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={slotsFull}
                            onClick={() => openReferralModal(job)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-slate-300 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                            Request Referral
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Job Details Modal */}
      {activeJob && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 backdrop-blur-xs p-4 overflow-y-auto"
          onClick={() => setActiveJob(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-2xl my-8 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between px-6 py-5 border-b border-slate-200/80 gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-stone-100 text-stone-800">
                    {activeJob.domain}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                    {activeJob.jobType}
                  </span>
                  {activeJob.offersReferral && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                      <Sparkles className="w-3 h-3" />
                      Referral Available
                    </span>
                  )}
                </div>
                <h2 className="text-xl font-bold text-stone-900">{activeJob.title}</h2>
                <p className="text-sm text-slate-600 mt-0.5">
                  {activeJob.company} · {activeJob.location} ({activeJob.workMode})
                  {activeJob.salaryRange ? ` · ${activeJob.salaryRange}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveJob(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-stone-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[72vh] overflow-y-auto">
              <div className="rounded-xl bg-stone-50 border border-slate-200/80 p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-stone-900">
                    Posted by {activeJob.postedBy.name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {[
                      activeJob.postedBy.designation,
                      activeJob.postedBy.company,
                      activeJob.postedBy.graduationYear
                        ? `Class of ${activeJob.postedBy.graduationYear}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || "Verified Alumni"}
                  </p>
                </div>
                <span className="text-[11px] text-slate-500 font-medium">
                  {activeJob.experienceLevel} · {formatRelativeTime(activeJob.createdAt)}
                </span>
              </div>

              {activeJob.techStack.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Tech Stack
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {activeJob.techStack.map((tech) => (
                      <span
                        key={tech}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 text-xs font-medium"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                  Role Overview
                </h3>
                <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                  {activeJob.description}
                </p>
              </div>

              {activeJob.requirements && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    Requirements
                  </h3>
                  <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                    {activeJob.requirements}
                  </p>
                </div>
              )}

              {activeJob.offersReferral && (
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 p-4 space-y-1">
                  <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    Alumni Referral Information
                  </p>
                  <p className="text-xs text-amber-800">
                    {activeJob.referralNote ||
                      "This alumnus is open to referring qualified candidates through Alma."}
                  </p>
                  {activeJob.referralLimit && (
                    <p className="text-[11px] text-amber-700 font-medium">
                      Referral slots: {activeJob.referralCount} / {activeJob.referralLimit} used
                    </p>
                  )}
                </div>
              )}

              {activeJob.myReferralNote && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold text-stone-900">Alumni Response Note</p>
                  <p className="text-xs text-slate-600 mt-0.5">{activeJob.myReferralNote}</p>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200/80 bg-slate-50/60 flex flex-wrap items-center justify-end gap-3">
              {activeJob.applyUrl && (
                <a
                  href={activeJob.applyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-stone-800"
                >
                  Apply on Company Site
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              {activeJob.offersReferral &&
                !activeJob.myReferralStatus &&
                !(activeJob.referralLimit && activeJob.referralCount >= activeJob.referralLimit) && (
                  <button
                    type="button"
                    onClick={() => openReferralModal(activeJob)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    Request Referral
                  </button>
                )}
            </div>
          </div>
        </div>
      )}

      {/* Request Referral Modal */}
      {referralModalJob && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 backdrop-blur-xs p-4"
          onClick={() => setReferralModalJob(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80">
              <div>
                <h2 className="text-base font-bold text-stone-900">Request Alumni Referral</h2>
                <p className="text-xs text-slate-500">
                  {referralModalJob.title} at {referralModalJob.company}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReferralModalJob(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-stone-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleReferralSubmit} className="p-6 space-y-4">
              {referralError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {referralError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1">
                  Why are you a strong fit? *
                </label>
                <textarea
                  required
                  rows={4}
                  placeholder="Briefly highlight your relevant projects, tech stack, and why you are interested in this role..."
                  value={referralNote}
                  onChange={(e) => setReferralNote(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1">
                  Resume Link (Google Drive / PDF URL)
                </label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/..."
                  value={resumeUrl}
                  onChange={(e) => setResumeUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1">
                  GitHub / Portfolio / LinkedIn URL
                </label>
                <input
                  type="url"
                  placeholder="https://github.com/username"
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReferralModalJob(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {isPending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Send Referral Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
