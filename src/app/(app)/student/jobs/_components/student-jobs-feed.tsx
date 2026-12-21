"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  MapPin,
  Filter,
  X,
  Loader2,
  ArrowUpDown,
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
import { WorkspaceBookmarks } from "@/components/shared/workspace-bookmarks";
import { ModalPortal } from "@/components/shared/modal-portal";

const ACTION_LINK_CLASS =
  "min-h-[40px] inline-flex items-center px-1 text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 decoration-primary-700/35 hover:decoration-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 rounded-md transition-colors cursor-pointer shrink-0";

type StudentJobsTab = "all" | "referrals" | "my_referrals";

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
  const [activeTab, setActiveTab] = useState<StudentJobsTab>("all");
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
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
    const base =
      activeTab === "my_referrals"
        ? myReferrals
        : activeTab === "referrals"
        ? initialJobs.filter((j) => j.offersReferral)
        : initialJobs;
    const q = searchQuery.trim().toLowerCase();
    const locQ = locationQuery.trim().toLowerCase();

    const matched = base.filter((job) => {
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
    selectedDomain,
    selectedJobType,
    selectedWorkMode,
    locationQuery,
    selectedTechs,
    sortBy,
  ]);

  const activeFilterCount =
    (selectedDomain !== "All" ? 1 : 0) +
    (selectedJobType !== "All" ? 1 : 0) +
    (selectedWorkMode !== "All" ? 1 : 0) +
    selectedTechs.length;

  const hasActiveFilters = Boolean(searchQuery) || Boolean(locationQuery) || activeFilterCount > 0;

  function resetFilters() {
    setSearchQuery("");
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
  const studentBookmarks: Array<{
    id: StudentJobsTab;
    label: string;
    count?: number;
    highlight?: boolean;
  }> = [
    { id: "all", label: "All opportunities", count: initialJobs.length },
    { id: "referrals", label: "With referrals", count: referralJobsCount },
    {
      id: "my_referrals",
      label: "My requests",
      count: myReferrals.length,
      highlight: myReferrals.some((j) => j.myReferralStatus === "referred"),
    },
  ];

  return (
    <div className="max-w-[1440px] mx-auto space-y-6">
      {/* Editorial Header */}
      <header className="alma-enter pb-5 border-b border-[#E6DDD0]">
        <div className="space-y-1">
          <p className="text-xs font-medium text-primary-700 tabular-nums">
            {initialJobs.length} active {initialJobs.length === 1 ? "role" : "roles"} &middot;{" "}
            {referralJobsCount} with referrals
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold font-serif tracking-tight text-deep">
            Jobs &amp; Alumni Referrals
          </h1>
          <p className="text-sm text-body max-w-2xl">
            Open to all students regardless of mentorship pairing — explore roles shared directly
            by verified alumni and request referrals inside Alma.
          </p>
        </div>
      </header>

      {/* Vertical Bookmarks Rail + Filter Bar & Digestible Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-[212px_minmax(0,1fr)] gap-6 items-start">
        <aside aria-label="Job feed categories">
          <WorkspaceBookmarks
            items={studentBookmarks}
            activeId={activeTab}
            onSelect={setActiveTab}
            ariaLabel="Student Job Views"
          />
        </aside>

        <div className="min-w-0 space-y-5">
          {/* Compact Search & Filter Bar */}
          <div className="bg-white border border-[#E6DDD0] rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(34,20,43,0.03)] space-y-3">
            <div className="flex flex-col lg:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search role, company, or tech stack..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] text-sm text-deep placeholder:text-muted focus:bg-white focus:outline-none focus:border-primary-600 transition-colors"
                />
              </div>

              <div className="relative w-full lg:w-48">
                <MapPin className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Location"
                  value={locationQuery}
                  onChange={(e) => setLocationQuery(e.target.value)}
                  className="w-full min-h-[42px] pl-10 pr-3 py-2 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] text-sm text-deep placeholder:text-muted focus:bg-white focus:outline-none focus:border-primary-600 transition-colors"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="min-h-[42px] inline-flex items-center gap-1.5 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl px-3">
                  <ArrowUpDown className="w-3.5 h-3.5 text-muted" />
                  <select
                    aria-label="Sort jobs"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="text-xs font-medium text-deep bg-transparent focus:outline-none cursor-pointer"
                  >
                    <option value="newest">Newest</option>
                    <option value="referrals_first">Referrals first</option>
                    <option value="company_az">Company A–Z</option>
                  </select>
                </div>

                <button
                  type="button"
                  aria-expanded={showFilters}
                  onClick={() => setShowFilters((v) => !v)}
                  className={`min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 ${
                    showFilters || activeFilterCount > 0
                      ? "bg-[#FAF4EC] border-primary-600/50 text-deep"
                      : "bg-white border-[#E6DDD0] text-body hover:text-deep hover:bg-[#FAF6F0]"
                  }`}
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-primary-600 text-white text-[10px] font-semibold inline-flex items-center justify-center tabular-nums">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {showFilters && (
              <div className="alma-step-enter pt-3 border-t border-[#EFE7DA] space-y-3">
                {/* Domain Quick Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setSelectedDomain("All")}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      selectedDomain === "All"
                        ? "bg-deep text-parchment"
                        : "bg-[#FAF6F0] border border-[#E6DDD0] text-body hover:text-deep"
                    }`}
                  >
                    All domains
                  </button>
                  {JOB_DOMAINS.map((domain) => (
                    <button
                      key={domain}
                      type="button"
                      onClick={() =>
                        setSelectedDomain((prev) => (prev === domain ? "All" : domain))
                      }
                      className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        selectedDomain === domain
                          ? "bg-deep text-parchment"
                          : "bg-[#FAF6F0] border border-[#E6DDD0] text-body hover:text-deep"
                      }`}
                    >
                      {domain}
                    </button>
                  ))}
                </div>

                {/* Job Type & Work Mode */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    aria-label="Filter by job type"
                    value={selectedJobType}
                    onChange={(e) => setSelectedJobType(e.target.value as "All" | JobType)}
                    className="w-full min-h-[40px] rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3 py-2 text-xs font-medium text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                  >
                    <option value="All">All job types</option>
                    {JOB_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by work mode"
                    value={selectedWorkMode}
                    onChange={(e) => setSelectedWorkMode(e.target.value as "All" | WorkMode)}
                    className="w-full min-h-[40px] rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3 py-2 text-xs font-medium text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                  >
                    <option value="All">All work modes</option>
                    {WORK_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tech Stack Chips */}
                {availableTechTags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-medium text-muted mr-1">
                      Tech stack:
                    </span>
                    {availableTechTags.slice(0, 12).map((tag) => {
                      const active = selectedTechs.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleTechFilter(tag)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? "bg-deep border-deep text-parchment"
                              : "bg-[#FAF6F0] border-[#EFE7DA] text-body hover:text-deep"
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between text-xs text-muted tabular-nums">
              <span>
                Showing <strong className="font-medium text-deep">{filteredJobs.length}</strong>{" "}
                {activeTab === "my_referrals" ? "referral requests" : "opportunities"}
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className={ACTION_LINK_CLASS}
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {/* Job Feed Grid */}
          {filteredJobs.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D8CEC0] rounded-2xl p-10 text-center space-y-3">
              <h2 className="text-lg font-semibold font-serif text-deep">
                {activeTab === "my_referrals"
                  ? "No referral requests submitted yet"
                  : initialJobs.length === 0
                  ? "No alumni job postings yet"
                  : "No opportunities match your filters"}
              </h2>
              <p className="text-sm text-body max-w-md mx-auto">
                {activeTab === "my_referrals"
                  ? "Browse roles with referral support to submit your first request."
                  : initialJobs.length === 0
                  ? "Check back soon as verified alumni share openings and referral opportunities."
                  : "Try clearing some search, location, or stack filters to see more roles."}
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="min-h-[44px] inline-flex items-center px-5 py-2 rounded-full bg-deep hover:bg-plum text-white text-xs font-medium cursor-pointer"
                >
                  Clear all filters
                </button>
              ) : activeTab !== "all" ? (
                <button
                  type="button"
                  onClick={() => setActiveTab("all")}
                  className={ACTION_LINK_CLASS}
                >
                  Browse all opportunities
                </button>
              ) : null}
            </div>
          ) : (
            <div key={activeTab} className="alma-step-enter grid grid-cols-1 xl:grid-cols-2 gap-4">
              {filteredJobs.map((job) => {
                const slotsFull = Boolean(
                  job.referralLimit && job.referralCount >= job.referralLimit
                );
                const visibleTechs = job.techStack.slice(0, 4);
                const hiddenTechCount = Math.max(0, job.techStack.length - 4);

                return (
                  <article
                    key={job.id}
                    className="bg-white border border-[#E6DDD0] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(34,20,43,0.03)] flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      {/* 1. Eyebrow + Single Status */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-muted">
                          {[job.domain, job.jobType, job.workMode].filter(Boolean).join(" · ")}
                        </p>
                        <div className="flex items-center gap-2.5">
                          <span className="text-xs text-muted tabular-nums">
                            {formatRelativeTime(job.createdAt)}
                          </span>
                          {job.myReferralStatus === "referred" ? (
                            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-[#FAF4EC] text-deep border border-[#E6DDD0]">
                              Referred
                            </span>
                          ) : job.myReferralStatus === "pending" ? (
                            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-[#FAF4EC] text-primary-700 border border-[#E6DDD0]">
                              Requested
                            </span>
                          ) : job.myReferralStatus === "declined" ? (
                            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-[#FAF6F0] text-muted border border-[#E6DDD0]">
                              Declined
                            </span>
                          ) : job.offersReferral ? (
                            <span
                              className={`px-2.5 py-0.5 rounded-md text-[11px] font-medium border tabular-nums ${
                                slotsFull
                                  ? "bg-[#FAF6F0] text-muted border-[#E6DDD0]"
                                  : "bg-[#FAF4EC] text-primary-700 border-[#E6DDD0]"
                              }`}
                            >
                              {slotsFull
                                ? "Referral full"
                                : job.referralLimit
                                ? `Referral · ${Math.max(0, job.referralLimit - job.referralCount)} left`
                                : "Referral open"}
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-[#FAF6F0] text-muted border border-[#E6DDD0]">
                              Direct apply
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 2. Title & Digestible Metadata */}
                      <div className="space-y-1">
                        <h2 className="text-xl font-semibold font-serif text-deep leading-snug">
                          <button
                            type="button"
                            onClick={() => setActiveJob(job)}
                            className="text-left hover:text-primary-700 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 rounded-md"
                          >
                            {job.title}
                          </button>
                        </h2>
                        <p className="text-sm text-body tabular-nums">
                          <span className="font-medium text-deep">{job.company}</span>
                          {" · "}
                          {job.location}
                          {" · "}
                          {job.experienceLevel}
                          {job.salaryRange ? ` · ${job.salaryRange}` : ""}
                        </p>
                      </div>

                      {/* 3. Concise 2-Line Description + Compact Stack */}
                      <p className="text-sm text-body line-clamp-2 leading-relaxed">
                        {job.description}
                      </p>

                      {visibleTechs.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {visibleTechs.map((tech) => {
                            const isSelected = selectedTechs.includes(tech);
                            return (
                              <button
                                key={tech}
                                type="button"
                                onClick={() => toggleTechFilter(tech)}
                                title={`Filter by ${tech}`}
                                className={`px-2.5 py-0.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                                  isSelected
                                    ? "bg-deep border-deep text-parchment"
                                    : "bg-[#FAF6F0] border-[#EFE7DA] text-body hover:text-deep"
                                }`}
                              >
                                {tech}
                              </button>
                            );
                          })}
                          {hiddenTechCount > 0 && (
                            <span className="text-xs text-muted pl-1">
                              +{hiddenTechCount} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 4. Clean Attribution + Action Footer */}
                    <div className="pt-3.5 border-t border-[#EFE7DA] flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-muted truncate max-w-[260px]">
                        Shared by{" "}
                        <span className="font-medium text-deep">{job.postedBy.name}</span>
                        {job.postedBy.company ? ` · ${job.postedBy.company}` : ""}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveJob(job)}
                          className={ACTION_LINK_CLASS}
                        >
                          Details
                        </button>

                        {job.applyUrl && (
                          <a
                            href={job.applyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={ACTION_LINK_CLASS}
                          >
                            Apply
                          </a>
                        )}

                        {job.offersReferral && !job.myReferralStatus && (
                          <button
                            type="button"
                            disabled={slotsFull}
                            onClick={() => openReferralModal(job)}
                            className="min-h-[38px] px-4 py-1.5 rounded-full bg-deep hover:bg-plum disabled:bg-[#EFE7DA] disabled:text-muted text-white text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
                          >
                            Request referral
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Job Details Modal (Portaled) */}
      {activeJob && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-deep/30 backdrop-blur-sm p-4 overflow-y-auto"
            onClick={() => setActiveJob(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              className="alma-pop-in bg-white border border-[#E6DDD0] rounded-2xl shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] w-full max-w-2xl my-8 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between px-6 py-5 border-b border-[#EFE7DA] gap-4">
                <div className="space-y-1">
                  <p className="text-xs text-muted">
                    {[activeJob.domain, activeJob.jobType, activeJob.workMode]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <h2 className="text-2xl font-semibold font-serif text-deep">
                    {activeJob.title}
                  </h2>
                  <p className="text-sm text-body">
                    {activeJob.company} · {activeJob.location}
                    {activeJob.salaryRange ? ` · ${activeJob.salaryRange}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveJob(null)}
                  aria-label="Close job details"
                  className="min-w-[40px] min-h-[40px] -mr-2 -mt-1 flex items-center justify-center rounded-full text-muted hover:text-deep hover:bg-[#FAF4EC] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">
                <div className="rounded-xl bg-[#FAF6F0] border border-[#E6DDD0] p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-deep">
                      Shared by {activeJob.postedBy.name}
                    </p>
                    <p className="text-xs text-muted">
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
                  <span className="text-xs text-muted tabular-nums">
                    {activeJob.experienceLevel} · {formatRelativeTime(activeJob.createdAt)}
                  </span>
                </div>

                {activeJob.techStack.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-medium text-muted">Tech stack</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {activeJob.techStack.map((tech) => (
                        <span
                          key={tech}
                          className="px-2.5 py-1 rounded-full bg-[#FAF6F0] border border-[#EFE7DA] text-body text-xs font-medium"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <h3 className="text-xs font-medium text-muted">Role overview</h3>
                  <p className="text-sm text-body whitespace-pre-line leading-relaxed">
                    {activeJob.description}
                  </p>
                </div>

                {activeJob.requirements && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-medium text-muted">Requirements</h3>
                    <p className="text-sm text-body whitespace-pre-line leading-relaxed">
                      {activeJob.requirements}
                    </p>
                  </div>
                )}

                {activeJob.offersReferral && (
                  <div className="rounded-2xl border border-[#E6DDD0] bg-[#FAF4EC]/85 p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-deep">
                        Alumni referral support
                      </span>
                      {activeJob.referralLimit && (
                        <span className="text-xs font-medium text-primary-700 tabular-nums">
                          {Math.max(0, activeJob.referralLimit - activeJob.referralCount)} of{" "}
                          {activeJob.referralLimit} slots remaining
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-body leading-relaxed">
                      {activeJob.referralNote ||
                        "This alumnus is open to referring qualified candidates directly inside Alma."}
                    </p>
                  </div>
                )}

                {activeJob.myReferralNote && (
                  <div className="rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] p-3.5">
                    <p className="text-xs font-medium text-deep">Alumni response note</p>
                    <p className="text-xs text-body mt-0.5">{activeJob.myReferralNote}</p>
                  </div>
                )}
              </div>

              <div className="px-6 py-4 border-t border-[#EFE7DA] bg-[#FAF6F0] flex flex-wrap items-center justify-end gap-3">
                {activeJob.applyUrl && (
                  <a
                    href={activeJob.applyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={ACTION_LINK_CLASS}
                  >
                    Apply on company site
                  </a>
                )}
                {activeJob.offersReferral &&
                  !activeJob.myReferralStatus &&
                  !(
                    activeJob.referralLimit &&
                    activeJob.referralCount >= activeJob.referralLimit
                  ) && (
                    <button
                      type="button"
                      onClick={() => openReferralModal(activeJob)}
                      className="min-h-[40px] px-5 py-2 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium cursor-pointer transition-colors"
                    >
                      Request referral
                    </button>
                  )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Request Referral Modal (Portaled) */}
      {referralModalJob && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-deep/30 backdrop-blur-sm p-4 overflow-y-auto"
            onClick={() => setReferralModalJob(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              className="alma-pop-in bg-white border border-[#E6DDD0] rounded-2xl shadow-[0_24px_60px_-15px_rgba(34,20,43,0.22)] w-full max-w-lg my-6 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between px-6 py-5 border-b border-[#EFE7DA] gap-4">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-medium text-primary-700 tabular-nums">
                    {referralModalJob.company}
                    {referralModalJob.referralLimit
                      ? ` · ${Math.max(0, referralModalJob.referralLimit - referralModalJob.referralCount)} of ${referralModalJob.referralLimit} slots left`
                      : " · Referrals open"}
                  </p>
                  <h2 className="text-xl font-semibold font-serif text-deep">
                    Request alumni referral
                  </h2>
                  <p className="text-xs text-body truncate">
                    For <strong className="font-medium text-deep">{referralModalJob.title}</strong>{" "}
                    &middot; reviewed by {referralModalJob.postedBy.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReferralModalJob(null)}
                  aria-label="Close referral modal"
                  className="min-w-[40px] min-h-[40px] -mr-2 -mt-1 flex items-center justify-center rounded-full text-muted hover:text-deep hover:bg-[#FAF4EC] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleReferralSubmit} className="p-6 space-y-4">
                {referralModalJob.referralNote && (
                  <div className="rounded-xl bg-[#FAF4EC] border border-[#E6DDD0] p-3.5 space-y-0.5">
                    <p className="text-[11px] font-medium text-primary-700">
                      Mentor guidance
                    </p>
                    <p className="text-xs text-deep leading-relaxed">
                      {referralModalJob.referralNote}
                    </p>
                  </div>
                )}

                {referralError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                    {referralError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-deep">
                      Why are you a strong fit? *
                    </label>
                    <span className="text-[11px] text-muted tabular-nums">
                      {referralNote.trim().length} chars
                    </span>
                  </div>
                  <textarea
                    required
                    rows={4}
                    placeholder="Highlight 1–2 relevant projects, matching skills from the stack, and why you want to join..."
                    value={referralNote}
                    onChange={(e) => setReferralNote(e.target.value)}
                    className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-deep placeholder:text-muted focus:bg-white focus:outline-none focus:border-primary-600 resize-none transition-colors"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-deep mb-1.5">
                      Resume link
                    </label>
                    <input
                      type="url"
                      placeholder="https://drive.google.com/..."
                      value={resumeUrl}
                      onChange={(e) => setResumeUrl(e.target.value)}
                      className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2 text-xs text-deep placeholder:text-muted focus:bg-white focus:outline-none focus:border-primary-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-deep mb-1.5">
                      GitHub / LinkedIn
                    </label>
                    <input
                      type="url"
                      placeholder="https://github.com/username"
                      value={portfolioUrl}
                      onChange={(e) => setPortfolioUrl(e.target.value)}
                      className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2 text-xs text-deep placeholder:text-muted focus:bg-white focus:outline-none focus:border-primary-600"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#EFE7DA]">
                  <button
                    type="button"
                    onClick={() => setReferralModalJob(null)}
                    className="min-h-[40px] px-3 py-2 text-xs font-medium text-muted hover:text-deep cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isPending}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white text-xs font-medium disabled:opacity-60 cursor-pointer transition-all"
                  >
                    {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Send referral request
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
