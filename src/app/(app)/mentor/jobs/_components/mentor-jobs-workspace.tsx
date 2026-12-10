"use client";

import React, { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  Plus,
  MapPin,
  Sparkles,
  CheckCircle2,
  XCircle,
  Pencil,
  Copy,
  Trash2,
  PauseCircle,
  PlayCircle,
  ExternalLink,
  Users,
  X,
  Loader2,
  Building2,
  Clock,
  FileText,
  ChevronDown,
  ChevronUp,
  Calendar,
} from "lucide-react";
import {
  JOB_DOMAINS,
  JOB_TYPES,
  WORK_MODES,
  EXPERIENCE_LEVELS,
  type JobDomain,
  type JobType,
  type WorkMode,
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
};

export function MentorJobsWorkspace({
  initialJobs,
  defaultCompany = "",
}: MentorJobsWorkspaceProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [form, setForm] = useState<CreateJobInput>({
    ...EMPTY_FORM,
    company: defaultCompany,
  });
  const [techInput, setTechInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [expandedJobId, setExpandedJobId] = useState<string | null>(
    initialJobs.find((j) => j.referralRequests.some((r) => r.status === "pending"))?.id ?? null
  );
  const [responseNotes, setResponseNotes] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "closed">("all");
  const [pendingOnly, setPendingOnly] = useState(false);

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
  const totalReferrals = initialJobs.reduce((sum, j) => sum + j.referralRequests.length, 0);
  const pendingReferrals = initialJobs.reduce(
    (sum, j) => sum + j.referralRequests.filter((r) => r.status === "pending").length,
    0
  );

  const visibleJobs = initialJobs.filter((job) => {
    if (statusFilter !== "all" && job.status !== statusFilter) return false;
    if (pendingOnly && !job.referralRequests.some((r) => r.status === "pending")) {
      return false;
    }
    return true;
  });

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
    setForm({ ...EMPTY_FORM, company: defaultCompany });
    setTechInput("");
    setFormError(null);
    setIsModalOpen(true);
  }

  function openEditModal(job: MentorJobPostItem) {
    setEditingJobId(job.id);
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
    });
    setTechInput("");
    setFormError(null);
    setIsModalOpen(true);
  }

  function openDuplicateModal(job: MentorJobPostItem) {
    setEditingJobId(null);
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

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200/80 rounded-2xl p-6 shadow-2xs">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200/80 text-amber-800 text-xs font-semibold mb-2">
            <Briefcase className="w-3.5 h-3.5" />
            Alumni Opportunity Board
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900">
            Job Postings &amp; Referrals
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Share verified roles from your team or network with all students at your institution,
            and manage in-platform referral requests without exposing your personal contact details.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold shadow-xs transition-colors shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Post Opportunity
        </button>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Active Listings</p>
          <p className="text-2xl font-bold text-stone-900 mt-1">{activeCount}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Closed Listings</p>
          <p className="text-2xl font-bold text-slate-700 mt-1">{closedCount}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Pending Referrals</p>
          <p className="text-2xl font-bold text-amber-700 mt-1">{pendingReferrals}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Total Referral Requests</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1">{totalReferrals}</p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200/80 rounded-xl">
            {(["all", "active", "closed"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                  statusFilter === tab
                    ? "bg-stone-900 text-white"
                    : "text-slate-600 hover:text-stone-900 hover:bg-slate-50"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPendingOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
              pendingOnly
                ? "bg-amber-500 border-amber-500 text-white"
                : "bg-white border-slate-200/80 text-slate-700 hover:bg-amber-50/60"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Pending Referrals ({pendingReferrals})
          </button>
        </div>
        <span className="text-xs text-slate-500 font-medium">
          Showing {visibleJobs.length} {visibleJobs.length === 1 ? "posting" : "postings"}
        </span>
      </div>

      {/* Job Postings List */}
      {visibleJobs.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200/70 flex items-center justify-center mx-auto mb-3 text-amber-700">
            <Briefcase className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-stone-900">No job postings yet</h2>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Post an opening from your company or network to help students discover relevant roles
            and request referrals.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 text-white text-sm font-semibold hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create Your First Job Post
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleJobs.map((job) => {
            const pendingCount = job.referralRequests.filter(
              (r) => r.status === "pending"
            ).length;
            const isExpanded = expandedJobId === job.id;

            return (
              <div
                key={job.id}
                className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          job.status === "active"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                            : "bg-slate-100 text-slate-600 border border-slate-200"
                        }`}
                      >
                        {job.status === "active" ? "Active" : "Closed"}
                      </span>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-stone-100 text-stone-700 border border-stone-200/80">
                        {job.domain}
                      </span>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-50 text-slate-700 border border-slate-200/80">
                        {job.jobType}
                      </span>
                      {job.offersReferral ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                          <Sparkles className="w-3 h-3" />
                          Referral Available
                          {job.referralLimit
                            ? ` (${job.referralRequests.filter((r) => r.status !== "declined").length}/${job.referralLimit})`
                            : ""}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-50 text-slate-500 border border-slate-200/80">
                          No Referral
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
                        <Calendar className="w-3 h-3" />
                        {formatRelativeTime(job.createdAt)}
                      </span>
                    </div>

                    <div>
                      <h2 className="text-lg font-bold text-stone-900">{job.title}</h2>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600 mt-0.5">
                        <span className="inline-flex items-center gap-1.5 font-medium text-stone-800">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          {job.company}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {job.location} ({job.workMode})
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {job.experienceLevel}
                        </span>
                        {job.salaryRange && (
                          <span className="text-emerald-700 font-medium">{job.salaryRange}</span>
                        )}
                      </div>
                    </div>

                    {job.techStack.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {job.techStack.map((tech) => (
                          <span
                            key={tech}
                            className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-medium"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(job)}
                      disabled={isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => openDuplicateModal(job)}
                      disabled={isPending}
                      title="Duplicate this posting"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(job)}
                      disabled={isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                    >
                      {job.status === "active" ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                          Close
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                          Reopen
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(job.id)}
                      disabled={isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50/60 hover:bg-rose-100/70 text-xs font-semibold text-rose-700 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>

                {/* Referral Requests Toggle */}
                {job.offersReferral && (
                  <div className="pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setExpandedJobId(isExpanded ? null : job.id)}
                      className="w-full flex items-center justify-between text-left py-1.5 px-3 rounded-xl bg-slate-50 hover:bg-slate-100/80 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800">
                        <Users className="w-4 h-4 text-amber-600" />
                        Referral Requests ({job.referralRequests.length})
                        {pendingCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                            {pendingCount} pending
                          </span>
                        )}
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-slate-500" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="mt-3 space-y-3">
                        {job.referralRequests.length === 0 ? (
                          <p className="text-xs text-slate-500 px-3 py-2">
                            No referral requests received for this listing yet.
                          </p>
                        ) : (
                          job.referralRequests.map((req) => (
                            <div
                              key={req.id}
                              className="border border-slate-200/80 rounded-xl p-4 bg-stone-50/50 space-y-3"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                <div>
                                  <p className="text-sm font-semibold text-stone-900">
                                    {req.studentName}
                                  </p>
                                  <p className="text-xs text-slate-500">
                                    {[
                                      req.studentMajor,
                                      req.studentGraduationYear
                                        ? `Class of ${req.studentGraduationYear}`
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ") || "Student"}
                                  </p>
                                </div>
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold self-start ${
                                    req.status === "referred"
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      : req.status === "declined"
                                      ? "bg-rose-50 text-rose-700 border border-rose-200"
                                      : "bg-amber-50 text-amber-800 border border-amber-200"
                                  }`}
                                >
                                  {req.status === "referred"
                                    ? "Referred"
                                    : req.status === "declined"
                                    ? "Declined"
                                    : "Pending Review"}
                                </span>
                              </div>

                              <p className="text-sm text-slate-700 whitespace-pre-line">{req.note}</p>

                              {(req.resumeUrl || req.portfolioUrl) && (
                                <div className="flex flex-wrap gap-3 text-xs">
                                  {req.resumeUrl && (
                                    <a
                                      href={req.resumeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-semibold text-stone-800 hover:text-amber-700 underline underline-offset-2"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      Resume
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                  {req.portfolioUrl && (
                                    <a
                                      href={req.portfolioUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-semibold text-stone-800 hover:text-amber-700 underline underline-offset-2"
                                    >
                                      Portfolio / LinkedIn
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              )}

                              {req.status === "pending" && (
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                                  <input
                                    type="text"
                                    placeholder="Optional note for student (e.g. Submitted referral!)"
                                    value={responseNotes[req.id] || ""}
                                    onChange={(e) =>
                                      setResponseNotes((prev) => ({
                                        ...prev,
                                        [req.id]: e.target.value,
                                      }))
                                    }
                                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                                  />
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={isPending}
                                      onClick={() => handleReferralDecision(req.id, "referred")}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      Mark Referred
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isPending}
                                      onClick={() => handleReferralDecision(req.id, "declined")}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold transition-colors cursor-pointer"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      Decline
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-2xl my-8 overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80">
              <div>
                <h2 className="text-lg font-bold text-stone-900">
                  {editingJobId ? "Edit Job Opportunity" : "Post a New Job Opportunity"}
                </h2>
                <p className="text-xs text-slate-500">
                  Visible to all students in your institution. Your personal email and phone remain private.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-stone-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1">
                    Job Title *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Software Engineer II (Full Stack)"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1">
                    Company *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Stripe"
                    value={form.company}
                    onChange={(e) => setForm({ ...form, company: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1">
                    Domain / Track *
                  </label>
                  <select
                    value={form.domain}
                    onChange={(e) => setForm({ ...form, domain: e.target.value as JobDomain })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  >
                    {JOB_DOMAINS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1">
                    Job Type *
                  </label>
                  <select
                    value={form.jobType}
                    onChange={(e) => setForm({ ...form, jobType: e.target.value as JobType })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  >
                    {JOB_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1">
                    Work Mode *
                  </label>
                  <select
                    value={form.workMode}
                    onChange={(e) => setForm({ ...form, workMode: e.target.value as WorkMode })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  >
                    {WORK_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1">
                    Location *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Bengaluru / Remote"
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1">
                    Experience Level
                  </label>
                  <select
                    value={form.experienceLevel}
                    onChange={(e) =>
                      setForm({ ...form, experienceLevel: e.target.value as ExperienceLevel })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  >
                    {EXPERIENCE_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1">
                    Compensation (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. ₹18–24 LPA or $130k+"
                    value={form.salaryRange || ""}
                    onChange={(e) => setForm({ ...form, salaryRange: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>
              </div>

              {/* Tech Stack */}
              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1">
                  Tech Stack (Press Enter or click quick tags)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Add a technology (e.g. Next.js, Kafka, Terraform)"
                    value={techInput}
                    onChange={(e) => setTechInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === ",") {
                        e.preventDefault();
                        addTechTag(techInput);
                      }
                    }}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                  <button
                    type="button"
                    onClick={() => addTechTag(techInput)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-stone-800 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
                {form.techStack.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {form.techStack.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-900 text-white text-xs font-medium"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() => removeTechTag(tag)}
                          className="hover:text-amber-300 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {QUICK_TECH_TAGS.filter(
                    (t) => !form.techStack.some((x) => x.toLowerCase() === t.toLowerCase())
                  ).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => addTechTag(tag)}
                      className="px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-200 text-[11px] font-medium text-slate-600 cursor-pointer"
                    >
                      + {tag}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1">
                  Role Overview &amp; Responsibilities *
                </label>
                <textarea
                  required
                  rows={4}
                  placeholder="Describe the team, key projects, and what makes this role exciting..."
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1">
                  Requirements / Preferred Qualifications (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Key skills, degree background, or portfolio expectations..."
                  value={form.requirements || ""}
                  onChange={(e) => setForm({ ...form, requirements: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-1">
                  Official Application URL (Optional)
                </label>
                <input
                  type="url"
                  placeholder="https://careers.company.com/jobs/123"
                  value={form.applyUrl || ""}
                  onChange={(e) => setForm({ ...form, applyUrl: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              {/* Referral Section */}
              <div className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-4 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.offersReferral}
                    onChange={(e) => setForm({ ...form, offersReferral: e.target.checked })}
                    className="mt-0.5 h-4 w-4 rounded border-amber-300 text-stone-900 focus:ring-amber-500"
                  />
                  <div>
                    <span className="text-sm font-semibold text-stone-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-600" />
                      I am offering referrals for this role
                    </span>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Students can submit an in-platform referral request with their resume and pitch.
                    </p>
                  </div>
                </label>

                {form.offersReferral && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-stone-800 mb-1">
                        Referral Criteria / Note (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Share GitHub + resume; happy to refer strong fits"
                        value={form.referralNote || ""}
                        onChange={(e) => setForm({ ...form, referralNote: e.target.value })}
                        className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-800 mb-1">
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
                        className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingJobId ? "Save Changes" : "Publish Job Post"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
