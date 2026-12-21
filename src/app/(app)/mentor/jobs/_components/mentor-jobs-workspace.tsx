"use client";

import React, { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Plus, X, ChevronDown, ExternalLink } from "lucide-react";
import {
  JOB_DOMAINS,
  JOB_TYPES,
  WORK_MODES,
  EXPERIENCE_LEVELS,
  type JobDomain,
  type ExperienceLevel,
} from "@/lib/job-constants";
import {
  createJobPost,
  updateJobPost,
  toggleJobPostStatus,
  deleteJobPost,
  respondToReferralRequest,
  type MentorJobPostItem,
  type CreateJobInput,
} from "@/actions/jobs";
import { MultiStepModal } from "@/components/shared/multi-step-modal";
import { WorkspaceBookmarks } from "@/components/shared/workspace-bookmarks";

const ACTION_LINK_CLASS =
  "min-h-[40px] inline-flex items-center px-1 text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 decoration-primary-700/35 hover:decoration-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 rounded-md transition-colors cursor-pointer shrink-0";

type MentorJobsTab = "all" | "active" | "pending" | "closed";

const JOB_MODAL_STEPS = [
  { id: "basics", label: "Role & Logistics", description: "Title, company, mode, and location" },
  { id: "details", label: "Stack & Scope", description: "Tech stack and responsibilities" },
  { id: "referrals", label: "Link & Referrals", description: "Application URL and referral slots" },
];

const QUICK_TECH_TAGS = [
  "React",
  "Next.js",
  "TypeScript",
  "Node.js",
  "Python",
  "PyTorch",
  "AWS",
  "Docker",
  "Kubernetes",
  "PostgreSQL",
  "MongoDB",
  "Go",
];

function defaultJobExpiration(): string {
  return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
}

function toDateTimeLocal(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

interface MentorJobsWorkspaceProps {
  initialJobs: MentorJobPostItem[];
  defaultCompany?: string;
}

const EMPTY_FORM: CreateJobInput = {
  title: "",
  company: "",
  domain: "Full Stack",
  jobType: "Full-time",
  workMode: "Hybrid",
  location: "",
  experienceLevel: "Entry / New Grad",
  techStack: [],
  salaryRange: "",
  description: "",
  requirements: "",
  applyUrl: "",
  offersReferral: true,
  referralNote: "",
  referralLimit: null,
  expiresAt: defaultJobExpiration(),
};

export function MentorJobsWorkspace({
  initialJobs,
  defaultCompany = "",
}: MentorJobsWorkspaceProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalStep, setModalStep] = useState(0);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [form, setForm] = useState<CreateJobInput>({
    ...EMPTY_FORM,
    company: defaultCompany,
    expiresAt: defaultJobExpiration(),
  });
  const [techInput, setTechInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [expandedJobId, setExpandedJobId] = useState<string | null>(
    initialJobs.find((j) => j.referralRequests.some((r) => r.status === "pending"))?.id ?? null
  );
  const [responseNotes, setResponseNotes] = useState<Record<string, string>>({});
  const [jobsTab, setJobsTab] = useState<MentorJobsTab>("all");

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && isModalOpen) {
        setIsModalOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isModalOpen]);

  const activeCount = initialJobs.filter((j) => j.status === "active").length;
  const closedCount = initialJobs.filter((j) => j.status === "closed").length;
  const pendingJobsCount = initialJobs.filter((j) =>
    j.referralRequests.some((r) => r.status === "pending")
  ).length;
  const pendingReferrals = initialJobs.reduce(
    (sum, j) => sum + j.referralRequests.filter((r) => r.status === "pending").length,
    0
  );

  const visibleJobs = initialJobs.filter((job) => {
    if (jobsTab === "active") return job.status === "active";
    if (jobsTab === "closed") return job.status === "closed";
    if (jobsTab === "pending") {
      return job.referralRequests.some((r) => r.status === "pending");
    }
    return true;
  });

  const jobBookmarks: Array<{
    id: MentorJobsTab;
    label: string;
    count?: number;
    highlight?: boolean;
  }> = [
    { id: "all", label: "All postings", count: initialJobs.length },
    { id: "active", label: "Active", count: activeCount },
    {
      id: "pending",
      label: "Pending review",
      count: pendingJobsCount,
      highlight: pendingReferrals > 0,
    },
    { id: "closed", label: "Closed", count: closedCount },
  ];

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

  function openCreateModal() {
    setEditingJobId(null);
    setModalStep(0);
    setForm({ ...EMPTY_FORM, company: defaultCompany, expiresAt: defaultJobExpiration() });
    setTechInput("");
    setFormError(null);
    setIsModalOpen(true);
  }

  function openEditModal(job: MentorJobPostItem) {
    setEditingJobId(job.id);
    setModalStep(0);
    setForm({
      title: job.title,
      company: job.company,
      domain: job.domain,
      jobType: job.jobType,
      workMode: job.workMode,
      location: job.location,
      experienceLevel: job.experienceLevel,
      techStack: job.techStack,
      salaryRange: job.salaryRange || "",
      description: job.description,
      requirements: job.requirements || "",
      applyUrl: job.applyUrl || "",
      offersReferral: job.offersReferral,
      referralNote: job.referralNote || "",
      referralLimit: job.referralLimit ?? null,
      expiresAt: job.expiresAt,
    });
    setTechInput("");
    setFormError(null);
    setIsModalOpen(true);
  }

  function openDuplicateModal(job: MentorJobPostItem) {
    setEditingJobId(null);
    setModalStep(0);
    setForm({
      title: `${job.title} (Copy)`,
      company: job.company,
      domain: job.domain,
      jobType: job.jobType,
      workMode: job.workMode,
      location: job.location,
      experienceLevel: job.experienceLevel,
      techStack: job.techStack,
      salaryRange: job.salaryRange || "",
      description: job.description,
      requirements: job.requirements || "",
      applyUrl: job.applyUrl || "",
      offersReferral: job.offersReferral,
      referralNote: job.referralNote || "",
      referralLimit: job.referralLimit ?? null,
      expiresAt: defaultJobExpiration(),
    });
    setTechInput("");
    setFormError(null);
    setIsModalOpen(true);
  }

  function addTechTag(raw: string) {
    const clean = raw.trim().replace(/,$/, "");
    if (!clean) return;
    if (form.techStack.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setTechInput("");
      return;
    }
    if (form.techStack.length >= 15) {
      setFormError("Maximum 15 tech stack tags allowed.");
      return;
    }
    setForm((prev) => ({ ...prev, techStack: [...prev.techStack, clean] }));
    setTechInput("");
  }

  function removeTechTag(tag: string) {
    setForm((prev) => ({
      ...prev,
      techStack: prev.techStack.filter((t) => t !== tag),
    }));
  }

  function handleModalStepChange(nextStep: number) {
    setFormError(null);
    if (nextStep > modalStep) {
      if (modalStep === 0) {
        if (!form.title.trim() || !form.company.trim() || !form.location.trim()) {
          setFormError("Please enter role title, company, and location before continuing.");
          return;
        }
      }
      if (modalStep === 1 && !form.description.trim()) {
        setFormError("Please provide a brief role overview before continuing.");
        return;
      }
    }
    setModalStep(nextStep);
  }

  function handleSubmit() {
    setFormError(null);

    startTransition(async () => {
      const result = editingJobId
        ? await updateJobPost(editingJobId, form)
        : await createJobPost(form);

      if (result?.error) {
        setFormError(result.error);
        return;
      }
      setIsModalOpen(false);
      router.refresh();
    });
  }

  function handleToggleStatus(job: MentorJobPostItem) {
    const nextStatus = job.status === "active" ? "closed" : "active";
    startTransition(async () => {
      await toggleJobPostStatus(job.id, nextStatus);
      router.refresh();
    });
  }

  function handleDelete(jobId: string) {
    if (!window.confirm("Delete this job post and its referral history?")) return;
    startTransition(async () => {
      await deleteJobPost(jobId);
      router.refresh();
    });
  }

  function handleReferralDecision(requestId: string, status: "referred" | "declined") {
    startTransition(async () => {
      await respondToReferralRequest({
        requestId,
        status,
        mentorResponseNote: responseNotes[requestId] || "",
      });
      router.refresh();
    });
  }

  return (
    <div className="max-w-[1440px] mx-auto space-y-6">
      {/* Header Banner */}
      <header className="alma-enter flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#E6DDD0]">
        <div className="space-y-1">
          <p className="text-xs font-medium text-primary-700 tabular-nums">
            {activeCount} active &middot; {pendingReferrals} pending{" "}
            {pendingReferrals === 1 ? "referral" : "referrals"}
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold font-serif tracking-tight text-deep">
            Job Postings &amp; Referrals
          </h1>
          <p className="text-sm text-body max-w-2xl">
            Share roles from your team or network with students across your institution without
            exposing personal contact details.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium transition-colors shrink-0 self-start sm:self-auto cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
        >
          <Plus className="w-4 h-4" />
          Post opportunity
        </button>
      </header>

      {/* Vertical Bookmarks Rail + Digestible Job Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-[212px_minmax(0,1fr)] gap-6 items-start">
        <aside aria-label="Job posting filters">
          <WorkspaceBookmarks
            items={jobBookmarks}
            activeId={jobsTab}
            onSelect={setJobsTab}
            ariaLabel="Mentor Job Views"
          />
        </aside>

        <div className="min-w-0 space-y-4">
          {visibleJobs.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D8CEC0] rounded-2xl p-10 text-center space-y-3">
              <h2 className="text-lg font-semibold font-serif text-deep">
                {jobsTab === "all"
                  ? "No job postings yet"
                  : jobsTab === "pending"
                  ? "No referrals awaiting review"
                  : `No ${jobsTab} postings`}
              </h2>
              <p className="text-sm text-body max-w-md mx-auto">
                {jobsTab === "all"
                  ? "Post an opening from your team or network to help students discover relevant roles and request referrals."
                  : "Switch bookmarks on the left or publish a new opportunity."}
              </p>
              {jobsTab === "all" ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-full bg-primary-600 hover:bg-primary-700 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Post your first opportunity
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setJobsTab("all")}
                  className={ACTION_LINK_CLASS}
                >
                  View all postings
                </button>
              )}
            </div>
          ) : (
            <div key={jobsTab} className="alma-step-enter space-y-4">
              {visibleJobs.map((job) => {
                const pendingCount = job.referralRequests.filter(
                  (r) => r.status === "pending"
                ).length;
                const usedCount = job.referralRequests.filter(
                  (r) => r.status !== "declined"
                ).length;
                const isExpanded = expandedJobId === job.id;
                const visibleTechs = job.techStack.slice(0, 4);
                const hiddenTechCount = Math.max(0, job.techStack.length - 4);

                return (
                  <article
                    key={job.id}
                    className="bg-white border border-[#E6DDD0] rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(34,20,43,0.03)] space-y-4"
                  >
                    {/* 1. Eyebrow + Single Status */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted">
                        {[job.domain, job.jobType, job.workMode].filter(Boolean).join(" · ")}
                      </p>
                      <div className="flex items-center gap-3 flex-wrap justify-end">
                        <span className="text-xs text-muted tabular-nums">
                          {formatRelativeTime(job.createdAt)}
                        </span>
                        {job.offersReferral && (
                          <span className="text-xs text-muted tabular-nums">
                            {job.referralLimit
                              ? `${usedCount}/${job.referralLimit} slots`
                              : "Referrals open"}
                          </span>
                        )}
                        <span
                          className={`text-xs font-medium px-2.5 py-0.5 rounded-md border ${
                            job.status === "active"
                              ? "bg-[#FAF4EC] text-deep border-[#E6DDD0]"
                              : "bg-[#FAF6F0] text-muted border-[#E6DDD0]"
                          }`}
                        >
                          {job.status === "active" ? "Active" : "Closed"}
                        </span>
                      </div>
                    </div>

                    {/* 2. Title & Digestible Subline */}
                    <div className="space-y-1">
                      <h2 className="text-xl font-semibold font-serif text-deep leading-snug">
                        {job.title}
                      </h2>
                      <p className="text-sm text-body tabular-nums">
                        <span className="font-medium text-deep">{job.company}</span>
                        {" · "}
                        {job.location}
                        {" · "}
                        {job.experienceLevel}
                        {job.salaryRange ? ` · ${job.salaryRange}` : ""}
                        {" · "}
                        <span className="text-muted">
                          Expires{" "}
                          {new Date(job.expiresAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </p>
                    </div>

                    {/* 3. Compact Tech Stack */}
                    {visibleTechs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {visibleTechs.map((tech) => (
                          <span
                            key={tech}
                            className="px-2.5 py-0.5 rounded-full bg-[#FAF6F0] border border-[#EFE7DA] text-body text-xs font-medium"
                          >
                            {tech}
                          </span>
                        ))}
                        {hiddenTechCount > 0 && (
                          <span className="text-xs text-muted pl-1">
                            +{hiddenTechCount} more
                          </span>
                        )}
                      </div>
                    )}

                    {/* 4. Clean Action & Referral Bar */}
                    <div className="pt-3.5 border-t border-[#EFE7DA] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {job.offersReferral ? (
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedJobId(isExpanded ? null : job.id)}
                            className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-[#E6DDD0] bg-[#FAF6F0] hover:bg-[#FAF4EC] text-xs font-medium text-deep transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700"
                          >
                            <span>
                              Referral requests ({job.referralRequests.length})
                            </span>
                            {pendingCount > 0 && (
                              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-primary-600 text-white text-[10px] font-semibold inline-flex items-center justify-center tabular-nums">
                                {pendingCount}
                              </span>
                            )}
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-muted transition-transform duration-150 ${
                                isExpanded ? "rotate-180 text-deep" : ""
                              }`}
                            />
                          </button>
                        ) : (
                          <span className="text-xs text-muted">Direct application only</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <button
                          type="button"
                          onClick={() => openEditModal(job)}
                          disabled={isPending}
                          className={ACTION_LINK_CLASS}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openDuplicateModal(job)}
                          disabled={isPending}
                          className={ACTION_LINK_CLASS}
                        >
                          Duplicate
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(job)}
                          disabled={isPending}
                          className={ACTION_LINK_CLASS}
                        >
                          {job.status === "active" ? "Close" : "Reopen"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(job.id)}
                          disabled={isPending}
                          className="min-h-[40px] inline-flex items-center px-1 text-xs font-medium text-rose-700 hover:text-rose-900 underline underline-offset-4 decoration-rose-700/30 hover:decoration-rose-900 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 rounded-md transition-colors"
                        >
                          Delete
                        </button>
                      </div>
                    </div>

                    {/* Expanded Referral Review Panel */}
                    {job.offersReferral && isExpanded && (
                      <div className="alma-step-enter pt-3 border-t border-[#EFE7DA] space-y-3">
                        {job.referralRequests.length === 0 ? (
                          <div className="rounded-xl bg-[#FAF6F0]/80 border border-dashed border-[#D8CEC0] px-4 py-5 text-center space-y-1">
                            <p className="text-sm font-medium font-serif text-deep">
                              No referral requests yet
                            </p>
                            <p className="text-xs text-muted">
                              Interested students will submit their fit note, resume, and portfolio here.
                            </p>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted tabular-nums">
                              <span>
                                Referral pipeline &middot;{" "}
                                <strong className="font-medium text-deep">
                                  {pendingCount} pending
                                </strong>{" "}
                                &middot;{" "}
                                {job.referralRequests.filter((r) => r.status === "referred").length} referred
                              </span>
                              {job.referralLimit && (
                                <span>
                                  {usedCount} of {job.referralLimit} slots reserved
                                </span>
                              )}
                            </div>

                            <div className="space-y-3">
                              {job.referralRequests.map((req) => {
                                const applicantInitials = (req.studentName || "Student")
                                  .split(/\s+/)
                                  .map((p) => p[0])
                                  .join("")
                                  .slice(0, 2)
                                  .toUpperCase();

                                return (
                                  <div
                                    key={req.id}
                                    className="rounded-2xl border border-[#E6DDD0] bg-[#FAF6F0]/70 p-4 sm:p-5 space-y-3.5"
                                  >
                                    {/* Applicant Header */}
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                      <div className="flex items-center gap-3 min-w-0">
                                        {req.studentAvatarUrl ? (
                                          <div className="relative w-10 h-10 rounded-xl overflow-hidden border border-[#E6DDD0] shrink-0">
                                            <Image
                                              src={req.studentAvatarUrl}
                                              alt={req.studentName}
                                              fill
                                              sizes="40px"
                                              className="object-cover"
                                            />
                                          </div>
                                        ) : (
                                          <div className="w-10 h-10 rounded-xl bg-white border border-[#E6DDD0] text-deep font-serif font-semibold text-xs flex items-center justify-center shrink-0">
                                            {applicantInitials}
                                          </div>
                                        )}
                                        <div className="min-w-0">
                                          <p className="text-base font-semibold font-serif text-deep truncate leading-snug">
                                            {req.studentName}
                                          </p>
                                          <p className="text-xs text-muted truncate tabular-nums">
                                            {[
                                              req.studentMajor || "Student",
                                              req.studentGraduationYear
                                                ? `Class of ${req.studentGraduationYear}`
                                                : null,
                                              req.createdAt
                                                ? `Requested ${formatRelativeTime(req.createdAt)}`
                                                : null,
                                            ]
                                              .filter(Boolean)
                                              .join(" · ")}
                                          </p>
                                        </div>
                                      </div>

                                      <span
                                        className={`px-2.5 py-0.5 rounded-md text-[11px] font-medium border shrink-0 ${
                                          req.status === "referred"
                                            ? "bg-white text-deep border-[#E6DDD0]"
                                            : req.status === "declined"
                                            ? "bg-rose-50 text-rose-700 border-rose-200"
                                            : "bg-[#FAF4EC] text-primary-700 border-[#E6DDD0]"
                                        }`}
                                      >
                                        {req.status === "referred"
                                          ? "Referred"
                                          : req.status === "declined"
                                          ? "Declined"
                                          : "Pending review"}
                                      </span>
                                    </div>

                                    {/* Inset Candidate Pitch */}
                                    <div className="rounded-xl bg-white border border-[#EFE7DA] p-3.5 space-y-1">
                                      <p className="text-[11px] font-medium text-muted">
                                        Candidate pitch
                                      </p>
                                      <p className="text-sm text-body whitespace-pre-line leading-relaxed">
                                        {req.note}
                                      </p>
                                    </div>

                                    {/* Attachments & Decision Bar */}
                                    {(req.resumeUrl || req.portfolioUrl) && (
                                      <div className="flex flex-wrap items-center gap-2">
                                        {req.resumeUrl && (
                                          <a
                                            href={req.resumeUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E6DDD0] hover:border-primary-600/50 hover:bg-[#FAF4EC] text-xs font-medium text-deep transition-colors"
                                          >
                                            <span>Resume</span>
                                            <ExternalLink className="w-3 h-3 text-muted" />
                                          </a>
                                        )}
                                        {req.portfolioUrl && (
                                          <a
                                            href={req.portfolioUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E6DDD0] hover:border-primary-600/50 hover:bg-[#FAF4EC] text-xs font-medium text-deep transition-colors"
                                          >
                                            <span>Portfolio</span>
                                            <ExternalLink className="w-3 h-3 text-muted" />
                                          </a>
                                        )}
                                      </div>
                                    )}

                                    {req.status === "pending" ? (
                                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-3 border-t border-[#EFE7DA]">
                                        <input
                                          type="text"
                                          placeholder="Optional response note (e.g. Submitted your referral link)"
                                          value={responseNotes[req.id] || ""}
                                          onChange={(e) =>
                                            setResponseNotes((prev) => ({
                                              ...prev,
                                              [req.id]: e.target.value,
                                            }))
                                          }
                                          className="flex-1 min-h-[40px] rounded-xl border border-[#E6DDD0] bg-white px-3.5 py-1.5 text-xs text-deep placeholder:text-muted focus:outline-none focus:border-primary-600"
                                        />
                                        <div className="flex items-center gap-2 shrink-0">
                                          <button
                                            type="button"
                                            disabled={isPending}
                                            onClick={() => handleReferralDecision(req.id, "referred")}
                                            className="min-h-[40px] px-4 py-1.5 rounded-full bg-deep hover:bg-plum text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                                          >
                                            Approve &amp; refer
                                          </button>
                                          <button
                                            type="button"
                                            disabled={isPending}
                                            onClick={() => handleReferralDecision(req.id, "declined")}
                                            className="min-h-[40px] px-3.5 py-1.5 rounded-full border border-[#E6DDD0] bg-white hover:bg-rose-50 text-rose-700 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                                          >
                                            Decline
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      req.mentorResponseNote && (
                                        <p className="text-xs text-muted pt-2 border-t border-[#EFE7DA]">
                                          <span className="font-medium text-deep">Your note:</span>{" "}
                                          {req.mentorResponseNote}
                                        </p>
                                      )
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Multi-Step Modal */}
      <MultiStepModal
        isOpen={isModalOpen}
        onClose={() => !isPending && setIsModalOpen(false)}
        title={editingJobId ? "Edit job opportunity" : "Post a job opportunity"}
        subtitle="Visible to all students in your institution. Your personal email and phone remain private."
        steps={JOB_MODAL_STEPS}
        currentStep={modalStep}
        onStepChange={handleModalStepChange}
        isSubmitting={isPending}
        submitLabel={editingJobId ? "Save changes" : "Publish job post"}
        onSubmit={handleSubmit}
        error={formError}
        maxWidthClass="max-w-2xl"
      >
        {modalStep === 0 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-deep mb-1">
                  Job Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Software Engineer II (Full Stack)"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-deep mb-1">
                  Company *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Stripe"
                  value={form.company}
                  onChange={(e) => setForm({ ...form, company: e.target.value })}
                  className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Work Mode *
                </label>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
                  {WORK_MODES.map((m) => {
                    const active = form.workMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setForm({ ...form, workMode: m })}
                        className={`py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? "bg-white text-deep shadow-2xs border border-[#E6DDD0]"
                            : "text-body hover:text-deep"
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-deep mb-1.5">
                  Job Type *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
                  {JOB_TYPES.map((t) => {
                    const active = form.jobType === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setForm({ ...form, jobType: t })}
                        className={`py-1.5 px-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer truncate ${
                          active
                            ? "bg-white text-deep shadow-2xs border border-[#E6DDD0]"
                            : "text-body hover:text-deep"
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-deep mb-1">
                  Domain / Track *
                </label>
                <select
                  value={form.domain}
                  onChange={(e) => setForm({ ...form, domain: e.target.value as JobDomain })}
                  className="w-full rounded-xl border border-[#E6DDD0] px-3 py-2.5 text-sm text-deep bg-[#FAF6F0] focus:bg-white focus:outline-none focus:border-primary-600"
                >
                  {JOB_DOMAINS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-deep mb-1">
                  Experience Level
                </label>
                <select
                  value={form.experienceLevel}
                  onChange={(e) =>
                    setForm({ ...form, experienceLevel: e.target.value as ExperienceLevel })
                  }
                  className="w-full rounded-xl border border-[#E6DDD0] px-3 py-2.5 text-sm text-deep bg-[#FAF6F0] focus:bg-white focus:outline-none focus:border-primary-600"
                >
                  {EXPERIENCE_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-deep mb-1">
                  Location *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Bengaluru / Remote"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-deep mb-1">
                  Compensation (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. ₹18–24 LPA or $130k+"
                  value={form.salaryRange || ""}
                  onChange={(e) => setForm({ ...form, salaryRange: e.target.value })}
                  className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                />
              </div>
            </div>
          </div>
        )}

        {modalStep === 1 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-deep mb-1.5">
                Tech stack
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Type a skill and press Enter (e.g. TypeScript, PyTorch)"
                  value={techInput}
                  onChange={(e) => setTechInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      addTechTag(techInput);
                    }
                  }}
                  className="flex-1 rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2 text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
                />
                <button
                  type="button"
                  onClick={() => addTechTag(techInput)}
                  className="px-4 py-2 rounded-full border border-[#E6DDD0] bg-white hover:bg-[#FAF4EC] text-xs font-medium text-deep cursor-pointer"
                >
                  Add
                </button>
              </div>
              {form.techStack.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {form.techStack.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-deep text-parchment text-xs font-medium"
                    >
                      {tag}
                      <button
                        type="button"
                        onClick={() => removeTechTag(tag)}
                        className="hover:text-primary-300 cursor-pointer"
                        aria-label={`Remove ${tag}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {techInput.trim().length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {QUICK_TECH_TAGS.filter(
                    (t) =>
                      t.toLowerCase().includes(techInput.trim().toLowerCase()) &&
                      !form.techStack.some((x) => x.toLowerCase() === t.toLowerCase())
                  )
                    .slice(0, 5)
                    .map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => addTechTag(tag)}
                        className="px-2.5 py-0.5 rounded-full border border-[#E6DDD0] bg-white hover:bg-[#FAF4EC] text-[11px] font-medium text-body hover:text-deep cursor-pointer"
                      >
                        + {tag}
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-deep mb-1">
                Role Overview &amp; Responsibilities *
              </label>
              <textarea
                required
                rows={4}
                placeholder="Describe the team, key projects, and what makes this role exciting..."
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-deep mb-1">
                Requirements / Preferred Qualifications (Optional)
              </label>
              <textarea
                rows={2}
                placeholder="Key skills, degree background, or portfolio expectations..."
                value={form.requirements || ""}
                onChange={(e) => setForm({ ...form, requirements: e.target.value })}
                className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-deep focus:bg-white focus:outline-none focus:border-primary-600"
              />
            </div>
          </div>
        )}

        {modalStep === 2 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-deep mb-1">
                Official Application URL (Optional)
              </label>
              <input
                type="url"
                placeholder="https://careers.company.com/jobs/123"
                value={form.applyUrl || ""}
                onChange={(e) => setForm({ ...form, applyUrl: e.target.value })}
                className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3.5 py-2.5 text-sm text-deep font-mono focus:bg-white focus:outline-none focus:border-primary-600"
              />
            </div>

            <div className="max-w-sm">
              <label className="block text-xs font-semibold text-deep mb-1">
                Listing deadline
              </label>
              <input
                type="datetime-local"
                required
                min={toDateTimeLocal(new Date().toISOString())}
                value={toDateTimeLocal(form.expiresAt)}
                onChange={(e) =>
                  setForm({
                    ...form,
                    expiresAt: e.target.value ? new Date(e.target.value).toISOString() : "",
                  })
                }
                className="w-full rounded-xl border border-[#E6DDD0] px-3.5 py-2.5 text-xs font-mono text-deep bg-[#FAF6F0] focus:bg-white focus:outline-none focus:border-primary-600"
              />
              <p className="mt-1 text-[11px] text-muted">
                Defaults to 30 days from posting. The listing closes automatically after this time.
              </p>
            </div>

            <div className="rounded-xl border border-[#E6DDD0] bg-[#FAF4EC] p-4 space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.offersReferral}
                  onChange={(e) => setForm({ ...form, offersReferral: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-[#D8CEC0] text-primary-600 focus:ring-primary-500"
                />
                <div>
                  <span className="text-sm font-semibold text-deep">
                    I am offering referrals for this role
                  </span>
                  <p className="text-xs text-body mt-0.5">
                    Students can submit an in-platform referral request with their resume and pitch.
                  </p>
                </div>
              </label>

              {form.offersReferral && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-deep mb-1">
                      Referral Criteria / Note (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Share GitHub + resume; happy to refer strong fits"
                      value={form.referralNote || ""}
                      onChange={(e) => setForm({ ...form, referralNote: e.target.value })}
                      className="w-full rounded-xl border border-[#E6DDD0] bg-white px-3 py-2 text-xs text-deep focus:outline-none focus:border-primary-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-deep mb-1">
                      Max Referral Slots
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      placeholder="e.g. 5"
                      value={form.referralLimit ?? ""}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          referralLimit: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      className="w-full rounded-xl border border-[#E6DDD0] bg-white px-3 py-2 text-xs text-deep focus:outline-none focus:border-primary-600"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </MultiStepModal>
    </div>
  );
}
