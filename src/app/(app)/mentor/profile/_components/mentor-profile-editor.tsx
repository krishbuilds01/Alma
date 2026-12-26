"use client";

import React, { useState, useTransition, useEffect } from "react";
import {
  ShieldCheck,
  Star,
  Users,
  Video,
  Plus,
  Trash2,
  Edit3,
  X,
  Check,
  ExternalLink,
  Clock,
  Lock,
  ShieldAlert,
  AlertCircle,
} from "lucide-react";
import { ImageUpload } from "@/components/shared/ImageUpload";
import { ModalPortal } from "@/components/shared/modal-portal";
import { useToast } from "@/components/shared/toast-provider";
import { sortExperienceDescending } from "@/lib/utils/profile-view";
import {
  updateAvatarUrl,
  updateBannerUrl,
  updateMentorProfile,
  addMentorSkill,
  removeMentorSkill,
  addMentorshipArea,
  deleteMentorshipArea,
  addMentorExperience,
  deleteMentorExperience,
  addMentorFeaturedWork,
  deleteMentorFeaturedWork,
} from "@/actions/profile";

export interface MentorProfileData {
  name: string;
  email?: string;
  avatarUrl?: string;
  bannerUrl?: string;
  headline?: string;
  bio?: string;
  company?: string;
  jobTitle?: string;
  industry?: string;
  availability: "open" | "stopped" | "waitlist";
  intakeStoppedByOfficer?: boolean;
  intakeStopReason?: string;
  intakeStoppedAt?: string;
  intakeStoppedByName?: string;
  totalMentees: number;
  activeMentees?: number;
  maxMentees?: number;
  sessionsCompleted: number;
  averageRating: number | null;
  reviewCount: number;
  skills: Array<{ name: string; endorsements: number }>;
  mentorshipAreas: Array<{ title: string; description?: string; icon?: string }>;
  experience: Array<{
    role: string;
    company: string;
    type?: string;
    location?: string;
    startDate?: string;
    endDate?: string;
    bullets: string[];
    skills: string[];
  }>;
  featuredWork: Array<{
    title: string;
    description?: string;
    thumbnailUrl?: string;
    tags: string[];
    link?: string;
  }>;
}

export function formatDuration(
  startDate?: string | Date,
  endDate?: string | Date
): string {
  if (!startDate) return "";
  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : new Date();

  let months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1;
  if (months < 1) months = 1;

  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} yr${years > 1 ? "s" : ""}`);
  if (remainingMonths > 0) parts.push(`${remainingMonths} mo${remainingMonths > 1 ? "s" : ""}`);

  return parts.join(" ") || "1 mo";
}

export function MentorProfileEditor({
  initialData,
  maxAllowedMentees,
}: {
  initialData: MentorProfileData;
  maxAllowedMentees?: number;
}) {
  const { showToast } = useToast();
  const [data, setData] = useState<MentorProfileData>(initialData);
  const [isPending, startTransition] = useTransition();
  const [profileNotice, setProfileNotice] = useState<{ type: "error" | "success"; text: string } | null>(
    null
  );

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  // Editing position, company, headline & bio
  const [editingHeader, setEditingHeader] = useState(false);
  const [jobTitleInput, setJobTitleInput] = useState(data.jobTitle || "");
  const [companyInput, setCompanyInput] = useState(data.company || "");
  const [headlineInput, setHeadlineInput] = useState(data.headline || "");
  const [bioInput, setBioInput] = useState(data.bio || "");
  const [headerError, setHeaderError] = useState<string | null>(null);

  // Editing capacity max limit
  const currentActiveMentees = data.activeMentees ?? 0;
  const minAllowedMentees = Math.max(1, currentActiveMentees);
  const maxAllowedLimit = maxAllowedMentees ?? 5;
  const displayedMaxMentees = Math.min(data.maxMentees ?? 5, maxAllowedLimit);
  const [editingCapacity, setEditingCapacity] = useState(false);
  const [maxMenteesInput, setMaxMenteesInput] = useState<string>(
    String(displayedMaxMentees)
  );

  // Modal states
  const [newSkill, setNewSkill] = useState("");
  const [showAddAreaModal, setShowAddAreaModal] = useState(false);
  const [areaForm, setAreaForm] = useState({ title: "", description: "", icon: "compass" });

  const [showAddExpModal, setShowAddExpModal] = useState(false);
  const [expForm, setExpForm] = useState({
    role: "",
    company: "",
    type: "Full-time",
    location: "",
    startDate: "",
    endDate: "",
    current: false,
    bullets: "",
    skills: "",
  });

  const [showAddWorkModal, setShowAddWorkModal] = useState(false);
  const [workForm, setWorkForm] = useState({
    title: "",
    description: "",
    thumbnailUrl: "",
    tags: "",
    link: "",
  });

  // Banner & Avatar
  const handleBannerUpload = async (url: string, publicId?: string) => {
    setData((prev) => ({ ...prev, bannerUrl: url }));
    await updateBannerUrl(url, publicId);
  };

  const handleAvatarUpload = async (url: string, publicId?: string) => {
    setData((prev) => ({ ...prev, avatarUrl: url }));
    await updateAvatarUrl(url, publicId);
  };

  // Availability toggle: "open" (Accepting Mentees) <-> "stopped" (Stopped)
  const handleToggleAvailability = () => {
    if (data.intakeStoppedByOfficer) return;
    setProfileNotice(null);
    const nextAvailability = data.availability === "open" ? "stopped" : "open";
    startTransition(async () => {
      const res = await updateMentorProfile({ availability: nextAvailability });
      if (res?.success) {
        setData((prev) => ({ ...prev, availability: nextAvailability }));
      } else {
        setProfileNotice({
          type: "error",
          text: res?.error || "Unable to update mentorship availability.",
        });
      }
    });
  };

  // Save max mentees limit
  const handleSaveCapacity = () => {
    const trimmed = maxMenteesInput.trim();
    if (!/^\d+$/.test(trimmed)) {
      showToast({
        variant: "error",
        message: "Please enter a valid whole number for mentee capacity.",
      });
      return;
    }

    const parsedLimit = Number(trimmed);
    if (parsedLimit < 1) {
      showToast({
        variant: "error",
        message: "Maximum mentee capacity must be at least 1.",
      });
      return;
    }
    if (parsedLimit < currentActiveMentees) {
      showToast({
        variant: "error",
        message: `Capacity cannot be less than your current active mentees (${currentActiveMentees}).`,
      });
      return;
    }
    if (parsedLimit > maxAllowedLimit) {
      showToast({
        variant: "error",
        message: `Maximum allowed mentee capacity is ${maxAllowedLimit}.`,
      });
      return;
    }

    setProfileNotice(null);
    startTransition(async () => {
      const res = await updateMentorProfile({ maxMentees: parsedLimit });
      if (res?.success) {
        setData((prev) => ({ ...prev, maxMentees: parsedLimit }));
        setEditingCapacity(false);
        showToast({
          variant: "success",
          message: `Mentee capacity updated to ${parsedLimit}.`,
        });
      } else {
        showToast({
          variant: "error",
          message: res?.error || "Unable to update mentee capacity limit.",
        });
      }
    });
  };

  const handleOpenHeaderEdit = () => {
    setJobTitleInput(data.jobTitle || "");
    setCompanyInput(data.company || "");
    setHeadlineInput(data.headline || "");
    setBioInput(data.bio || "");
    setHeaderError(null);
    setProfileNotice(null);
    setEditingHeader(true);
  };

  // Save position, company, headline & bio
  const handleSaveHeader = () => {
    const cleanJobTitle = jobTitleInput.trim();
    const cleanCompany = companyInput.trim();
    const cleanHeadline = headlineInput.trim();
    const cleanBio = bioInput.trim();

    if (!cleanJobTitle || !cleanCompany) {
      setHeaderError("Position and company cannot be empty.");
      return;
    }
    if (cleanJobTitle.length > 100 || cleanCompany.length > 100) {
      setHeaderError("Position and company must be 100 characters or fewer.");
      return;
    }

    setHeaderError(null);
    setProfileNotice(null);
    startTransition(async () => {
      const res = await updateMentorProfile({
        jobTitle: cleanJobTitle,
        company: cleanCompany,
        headline: cleanHeadline,
        bio: cleanBio,
      });
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          jobTitle: cleanJobTitle,
          company: cleanCompany,
          headline: cleanHeadline,
          bio: cleanBio,
        }));
        setEditingHeader(false);
      } else {
        setHeaderError(res?.error || "Failed to update mentor profile.");
      }
    });
  };

  // Skill handlers
  const handleAddSkill = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newSkill.trim();
    if (!clean || data.skills.some((s) => s.name.toLowerCase() === clean.toLowerCase())) return;
    setProfileNotice(null);

    startTransition(async () => {
      const res = await addMentorSkill(clean);
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          skills: [...prev.skills, { name: clean, endorsements: 0 }],
        }));
        setNewSkill("");
      } else {
        setProfileNotice({ type: "error", text: res?.error || "Failed to add skill." });
      }
    });
  };

  const handleRemoveSkill = (name: string) => {
    setProfileNotice(null);
    startTransition(async () => {
      const res = await removeMentorSkill(name);
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          skills: prev.skills.filter((s) => s.name !== name),
        }));
      } else {
        setProfileNotice({ type: "error", text: res?.error || "Failed to remove skill." });
      }
    });
  };

  // Mentorship Area handlers
  const handleAddArea = (e: React.FormEvent) => {
    e.preventDefault();
    if (!areaForm.title.trim()) return;
    setProfileNotice(null);

    const newArea = {
      title: areaForm.title.trim(),
      description: areaForm.description.trim(),
      icon: areaForm.icon.trim() || "compass",
    };

    startTransition(async () => {
      const res = await addMentorshipArea(newArea);
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          mentorshipAreas: [...prev.mentorshipAreas, newArea],
        }));
        setAreaForm({ title: "", description: "", icon: "compass" });
        setShowAddAreaModal(false);
      } else {
        setProfileNotice({ type: "error", text: res?.error || "Failed to add mentorship area." });
      }
    });
  };

  const handleDeleteArea = (title: string) => {
    setProfileNotice(null);
    startTransition(async () => {
      const res = await deleteMentorshipArea(title);
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          mentorshipAreas: prev.mentorshipAreas.filter((a) => a.title !== title),
        }));
      } else {
        setProfileNotice({ type: "error", text: res?.error || "Failed to delete mentorship area." });
      }
    });
  };

  // Experience handlers
  const handleAddExperience = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expForm.role.trim() || !expForm.company.trim()) return;
    setProfileNotice(null);

    const bulletsList = expForm.bullets
      .split("\n")
      .map((b) => b.trim())
      .filter(Boolean);

    const skillsList = expForm.skills
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const newExp = {
      role: expForm.role.trim(),
      company: expForm.company.trim(),
      type: expForm.type.trim(),
      location: expForm.location.trim(),
      startDate: expForm.startDate,
      endDate: expForm.current ? undefined : expForm.endDate,
      bullets: bulletsList,
      skills: skillsList,
    };

    startTransition(async () => {
      const res = await addMentorExperience(newExp);
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          experience: [newExp, ...prev.experience],
        }));
        setExpForm({
          role: "",
          company: "",
          type: "Full-time",
          location: "",
          startDate: "",
          endDate: "",
          current: false,
          bullets: "",
          skills: "",
        });
        setShowAddExpModal(false);
      } else {
        setProfileNotice({ type: "error", text: res?.error || "Failed to add experience." });
      }
    });
  };

  const handleDeleteExperience = (company: string, role: string) => {
    setProfileNotice(null);
    startTransition(async () => {
      const res = await deleteMentorExperience(company, role);
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          experience: prev.experience.filter((e) => !(e.company === company && e.role === role)),
        }));
      } else {
        setProfileNotice({ type: "error", text: res?.error || "Failed to delete experience." });
      }
    });
  };

  // Featured Work handlers
  const handleAddWork = (e: React.FormEvent) => {
    e.preventDefault();
    if (!workForm.title.trim()) return;
    setProfileNotice(null);

    const tagsList = workForm.tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const newWork = {
      title: workForm.title.trim(),
      description: workForm.description.trim(),
      thumbnailUrl: workForm.thumbnailUrl.trim(),
      tags: tagsList,
      link: workForm.link.trim(),
    };

    startTransition(async () => {
      const res = await addMentorFeaturedWork(newWork);
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          featuredWork: [...prev.featuredWork, newWork],
        }));
        setWorkForm({ title: "", description: "", thumbnailUrl: "", tags: "", link: "" });
        setShowAddWorkModal(false);
      } else {
        setProfileNotice({ type: "error", text: res?.error || "Failed to add featured work." });
      }
    });
  };

  const handleDeleteWork = (title: string) => {
    setProfileNotice(null);
    startTransition(async () => {
      const res = await deleteMentorFeaturedWork(title);
      if (res?.success) {
        setData((prev) => ({
          ...prev,
          featuredWork: prev.featuredWork.filter((w) => w.title !== title),
        }));
      } else {
        setProfileNotice({ type: "error", text: res?.error || "Failed to delete featured work." });
      }
    });
  };

  return (
    <div className="max-w-[1440px] mx-auto space-y-6">
      {/* HEADER HERO WITH BANNER & OVERLAPPING AVATAR */}
      <section className="alma-enter bg-white rounded-2xl border border-[#E6DDD0] overflow-hidden shadow-[0_1px_2px_rgba(34,20,43,0.04)]">
        <div className="relative">
          <ImageUpload
            variant="banner"
            currentUrl={data.bannerUrl}
            onUploadSuccess={handleBannerUpload}
            label="Mentor Profile Banner"
          />
        </div>

        <div className="px-6 pb-6 pt-2 relative">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-16 sm:-mt-20 mb-4">
            <div className="flex items-end gap-5">
              <div className="relative z-10 shrink-0">
                <ImageUpload
                  variant="avatar"
                  currentUrl={data.avatarUrl}
                  onUploadSuccess={handleAvatarUpload}
                  label={data.name}
                />
              </div>

              <div className="pt-2 sm:pt-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-semibold font-serif text-deep tracking-tight">
                    {data.name}
                  </h1>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#FAF4EC] text-deep border border-[#E6DDD0] text-xs font-medium">
                    <ShieldCheck className="w-3.5 h-3.5 text-primary-600" />
                    Verified Alumni
                  </span>
                </div>
                <p className="text-sm text-body mt-0.5 font-medium">
                  {data.jobTitle || "Senior Software Engineer"} &bull; {data.company || "Independent"}
                </p>
              </div>
            </div>

            {/* Availability Toggle & Public Link */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleAvailability}
                disabled={isPending || Boolean(data.intakeStoppedByOfficer)}
                aria-disabled={Boolean(data.intakeStoppedByOfficer)}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  data.intakeStoppedByOfficer
                    ? "bg-rose-50 text-rose-700 border-rose-200 cursor-not-allowed opacity-90"
                    : data.availability === "open"
                    ? "bg-[#FAF4EC] text-deep border-[#E6DDD0] hover:border-primary-500 cursor-pointer"
                    : "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 cursor-pointer"
                }`}
                title={
                  data.intakeStoppedByOfficer
                    ? "Stopped by Alumni Relations Officer — only an officer can reopen your intake"
                    : "Click to toggle availability status (Accepting Mentees vs Stopped)"
                }
              >
                <span>{data.availability === "open" ? "Accepting Mentees" : "Stopped"}</span>
                {data.intakeStoppedByOfficer && (
                  <Lock className="w-3 h-3 text-rose-600 shrink-0" />
                )}
              </button>
            </div>
          </div>

          {profileNotice && (
            <div
              className={`alma-step-enter mt-3 p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                profileNotice.type === "error"
                  ? "bg-rose-50 border-rose-200 text-rose-800"
                  : "bg-[#FAF4EC] border-[#E6DDD0] text-deep"
              }`}
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{profileNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setProfileNotice(null)}
                className="text-[11px] font-semibold underline hover:no-underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Stopped Status Warning Banner */}
          {data.availability === "stopped" && data.intakeStoppedByOfficer && (
            <div className="mt-3 p-4 rounded-xl bg-rose-50 border border-rose-200/90 text-xs text-rose-950 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1 flex-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="font-semibold text-rose-900">
                      Intake Stopped by Alumni Relations Officer
                      {data.intakeStoppedByName ? ` (${data.intakeStoppedByName})` : ""}
                    </p>
                    {data.intakeStoppedAt && (
                      <span className="text-[11px] font-mono text-rose-700/80">
                        {new Date(data.intakeStoppedAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </span>
                    )}
                  </div>
                  <p className="text-rose-800 leading-relaxed">
                    Your mentorship intake is currently locked to Stopped and hidden from student mentor discovery. Only an Alumni Relations Officer can revoke this hold and reopen your intake.
                  </p>
                </div>
              </div>
              <div className="p-3 rounded-lg bg-white/90 border border-rose-200/80">
                <span className="block text-[10px] font-mono uppercase tracking-wider font-semibold text-rose-700 mb-0.5">
                  Reason Given by Officer
                </span>
                <p className="text-xs text-stone-800 whitespace-pre-line leading-relaxed">
                  {data.intakeStopReason || "Administrative capacity hold issued by Alumni Relations Office."}
                </p>
              </div>
            </div>
          )}

          {data.availability === "stopped" && !data.intakeStoppedByOfficer && (
            <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center gap-2.5 text-xs text-amber-900">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
              <span>
                <strong>Profile Stopped:</strong> You are currently hidden from student mentor search and cannot receive new mentorship requests. Click &ldquo;Stopped&rdquo; above to resume accepting mentees.
              </span>
            </div>
          )}

          {/* Headline & Bio Row */}
          <div className="pt-2 border-t border-stone-100">
            {editingHeader ? (
              <div className="space-y-3 pt-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono text-stone-500 uppercase mb-1">
                      Position
                    </label>
                    <input
                      type="text"
                      value={jobTitleInput}
                      onChange={(e) => {
                        setJobTitleInput(e.target.value);
                        if (headerError) setHeaderError(null);
                      }}
                      maxLength={100}
                      placeholder="e.g. SDE III, Staff Software Engineer"
                      className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm text-stone-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono text-stone-500 uppercase mb-1">
                      Company
                    </label>
                    <input
                      type="text"
                      value={companyInput}
                      onChange={(e) => {
                        setCompanyInput(e.target.value);
                        if (headerError) setHeaderError(null);
                      }}
                      maxLength={100}
                      placeholder="e.g. Google, Independent"
                      className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm text-stone-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-stone-500 uppercase mb-1">
                    Professional Headline
                  </label>
                  <input
                    type="text"
                    value={headlineInput}
                    onChange={(e) => setHeadlineInput(e.target.value)}
                    placeholder="e.g. Staff Distributed Systems Engineer @ Stripe | Ex-Google"
                    className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm text-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-stone-500 uppercase mb-1">
                    Mentorship Bio & Approach
                  </label>
                  <textarea
                    rows={3}
                    value={bioInput}
                    onChange={(e) => setBioInput(e.target.value)}
                    placeholder="Describe how you coach mentees, what you expect, and areas of career guidance..."
                    className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm text-stone-900"
                  />
                </div>
                {headerError && (
                  <p className="text-xs text-rose-700 font-medium" role="alert">
                    {headerError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderError(null);
                      setEditingHeader(false);
                    }}
                    disabled={isPending}
                    className="px-3 py-1.5 rounded-lg border border-stone-200 text-xs font-medium text-stone-600 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveHeader}
                    disabled={isPending}
                    className="px-4 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium disabled:opacity-50"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-4 pt-1">
                <div>
                  {data.headline && (
                    <p className="text-sm font-semibold text-stone-800 mb-1">{data.headline}</p>
                  )}
                  {data.bio ? (
                    <p className="text-xs text-stone-600 leading-relaxed max-w-3xl whitespace-pre-line">
                      {data.bio}
                    </p>
                  ) : (
                    <p className="text-xs text-stone-400 italic">No bio or headline specified yet.</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleOpenHeaderEdit}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary-600 hover:text-primary-700 shrink-0"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/*READ-ONLY STATS ROW (CAPACITY, SESSIONS, AVERAGE RATING)*/}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Active Mentees / Capacity */}
        <div className="bg-white rounded-2xl border border-[#E6DDD0] p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-muted uppercase tracking-[0.06em]">
              Active Mentees &amp; Capacity
            </p>
            <Users className="w-4 h-4 text-primary-600" aria-hidden="true" />
          </div>

          <div className="mt-2">
            {!editingCapacity ? (
              <div className="flex items-baseline justify-between">
                <div>
                  <p className="text-2xl font-serif font-semibold text-deep tabular-nums">
                    {data.activeMentees ?? 0}{" "}
                    <span className="text-sm font-sans font-normal text-muted">
                      / {displayedMaxMentees} max
                    </span>
                  </p>
                  <p className="text-[11px] text-muted mt-0.5">
                    {data.availability === "stopped"
                      ? data.intakeStoppedByOfficer
                        ? "Status: Stopped by Officer (locked)"
                        : "Status: Stopped (hidden from search)"
                      : (data.activeMentees ?? 0) >= displayedMaxMentees
                      ? "At full capacity (no new requests allowed)"
                      : `${displayedMaxMentees - (data.activeMentees ?? 0)} mentee seat${displayedMaxMentees - (data.activeMentees ?? 0) > 1 ? "s" : ""} available`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMaxMenteesInput(String(displayedMaxMentees));
                    setEditingCapacity(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-deep bg-[#FAF6F0] hover:bg-white rounded-full border border-[#E6DDD0] transition-colors cursor-pointer"
                  title="Edit maximum mentee limit"
                >
                  <Edit3 className="w-3.5 h-3.5 text-primary-600" />
                  <span>Edit limit</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2 pt-1">
                <label className="block text-[11px] font-semibold text-deep uppercase tracking-wider">
                  {minAllowedMentees === maxAllowedLimit
                    ? `Set Max Mentees Limit (${maxAllowedLimit} max):`
                    : `Set Max Mentees Limit (${minAllowedMentees}–${maxAllowedLimit}):`}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={minAllowedMentees}
                    max={maxAllowedLimit}
                    step={1}
                    value={maxMenteesInput}
                    onChange={(e) => setMaxMenteesInput(e.target.value)}
                    className="w-20 px-2.5 py-1.5 text-sm font-semibold border border-[#E6DDD0] rounded-xl focus:outline-none focus:border-primary-600 bg-[#FAF6F0] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveCapacity}
                    disabled={isPending}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium text-white bg-primary-600 hover:bg-primary-700 rounded-full transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCapacity(false)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-body hover:text-deep bg-white border border-[#E6DDD0] hover:bg-[#FAF6F0] rounded-full transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                </div>
                <p className="text-[10px] text-muted">
                  Defines the maximum simultaneous mentees you can take without burnout.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Total Sessions */}
        <div className="bg-white rounded-2xl border border-[#E6DDD0] p-5 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted uppercase tracking-[0.06em]">
              Sessions Completed
            </p>
            <p className="text-2xl font-serif font-semibold text-deep mt-1 tabular-nums">
              {data.sessionsCompleted ?? 0}
            </p>
            <p className="text-[11px] text-body mt-0.5">
              Structured 1:1 and group advising
            </p>
          </div>
          <Video className="w-5 h-5 text-primary-600 shrink-0" aria-hidden="true" />
        </div>

        {/* Average Rating */}
        <div className="bg-white rounded-2xl border border-[#E6DDD0] p-5 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-muted uppercase tracking-[0.06em]">
              Average Rating
            </p>
            <p className="text-2xl font-serif font-semibold text-deep mt-1 flex items-center gap-1.5 tabular-nums">
              <span>
                {data.averageRating !== null && data.averageRating !== undefined && data.reviewCount > 0
                  ? data.averageRating.toFixed(1)
                  : "—"}
              </span>
              <Star className="w-4 h-4 fill-primary-500 text-primary-500" aria-hidden="true" />
            </p>
            <p className="text-[11px] text-body mt-0.5">
              {data.reviewCount > 0
                ? `${data.reviewCount} verified session rating${data.reviewCount === 1 ? "" : "s"}`
                : "No session ratings yet"}
            </p>
          </div>
          <Star className="w-5 h-5 text-primary-600 shrink-0" aria-hidden="true" />
        </div>
      </section>

      {/*EXPERIENCE TIMELINE WITH CIRCULAR NODES & DYNAMIC DURATION*/}
      <section className="bg-white rounded-2xl border border-[#E6DDD0] p-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-lg font-semibold font-serif text-deep">
              Career Experience
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowAddExpModal(true)}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:text-deep transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add experience</span>
          </button>
        </div>

        {data.experience && data.experience.length > 0 ? (
          <div className="relative pl-6 ml-2 border-l-2 border-stone-200 space-y-8">
            {sortExperienceDescending(data.experience).map((exp, idx) => {
              const duration = formatDuration(exp.startDate, exp.endDate);
              const startStr = exp.startDate
                ? new Date(exp.startDate).toLocaleDateString("en-US", { month: "short", year: "numeric" })
                : "";
              const endStr = exp.endDate
                ? new Date(exp.endDate).toLocaleDateString("en-US", { month: "short", year: "numeric" })
                : "Present";

              return (
                <div
                  key={`${exp.company}-${exp.role}-${String(exp.startDate ?? "")}-${idx}`}
                  className="relative group"
                >
                  {/* Circular Node */}
                  <div className="absolute -left-[31px] top-1.5 w-4 h-4 rounded-full bg-white border-2 border-primary-600 group-hover:scale-125 transition-transform" />

                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-bold text-stone-900">{exp.role}</h3>
                      <p className="text-xs text-stone-700 font-medium">
                        {exp.company}
                        {exp.type && <span className="text-stone-400 font-normal"> &bull; {exp.type}</span>}
                        {exp.location && (
                          <span className="text-stone-400 font-normal"> &bull; {exp.location}</span>
                        )}
                      </p>

                      {/* Date & Calculated Duration */}
                      <p className="text-[11px] text-stone-500 font-mono mt-1 flex items-center gap-1.5">
                        <Clock className="w-3 h-3 text-stone-400" />
                        <span>{startStr} — {endStr}</span>
                        <span className="text-stone-300">&bull;</span>
                        <span className="text-primary-600 font-semibold">{duration}</span>
                      </p>

                      {/* Bullets */}
                      {exp.bullets && exp.bullets.length > 0 && (
                        <ul className="mt-2 space-y-1 text-xs text-stone-600 list-disc list-inside">
                          {exp.bullets.map((b, bIdx) => (
                            <li key={bIdx} className="leading-relaxed">
                              {b}
                            </li>
                          ))}
                        </ul>
                      )}

                      {/* Skills */}
                      {exp.skills && exp.skills.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2.5">
                          {exp.skills.map((s, sIdx) => (
                            <span
                              key={sIdx}
                              className="px-2 py-0.5 rounded-md bg-stone-100 text-[10px] font-mono text-stone-700 border border-stone-200"
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteExperience(exp.company, exp.role)}
                      className="text-stone-400 hover:text-rose-600 p-1.5 transition-colors"
                      title="Delete experience"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted py-2">
            No experience recorded yet. Add current and past industry roles so students can understand your career arc.
          </p>
        )}
      </section>

      {/*MANAGEMENT CARDS: SKILLS, MENTORSHIP AREAS & FEATURED WORK*/}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* 1. MENTORSHIP AREAS CARD */}
        <div className="bg-white rounded-2xl border border-[#E6DDD0] p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold font-serif text-deep">
              Mentorship Areas
            </h2>
            <button
              type="button"
              onClick={() => setShowAddAreaModal(true)}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:text-deep cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add area</span>
            </button>
          </div>

          {data.mentorshipAreas && data.mentorshipAreas.length > 0 ? (
            <div className="divide-y divide-[#EFE7DA]">
              {data.mentorshipAreas.map((area, idx) => (
                <div
                  key={idx}
                  className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                >
                  <div>
                    <h3 className="text-sm font-medium text-deep">{area.title}</h3>
                    {area.description && (
                      <p className="text-xs text-body mt-0.5 leading-relaxed">
                        {area.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteArea(area.title)}
                    className="text-muted hover:text-rose-600 p-1 cursor-pointer"
                    title="Delete area"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted py-2">
              No mentorship areas defined yet. Specify topics you coach on such as System Design, Resume Reviews, or Grad School.
            </p>
          )}
        </div>

        {/* 2. SKILLS CARD */}
        <div className="bg-white rounded-2xl border border-[#E6DDD0] p-6">
          <h2 className="text-lg font-semibold font-serif text-deep mb-3 flex items-center justify-between">
            <span>Skills &amp; Expertise</span>
            <span className="text-xs font-sans font-normal text-muted tabular-nums">
              {data.skills?.length || 0} skills
            </span>
          </h2>

          <form onSubmit={handleAddSkill} className="flex gap-2 mb-4">
            <input
              type="text"
              placeholder="Add skill (e.g. Distributed Systems, Kubernetes)..."
              value={newSkill}
              onChange={(e) => setNewSkill(e.target.value)}
              className="flex-1 px-3.5 py-2 bg-[#FAF6F0] border border-[#E6DDD0] rounded-xl text-xs text-deep placeholder:text-muted focus:bg-white focus:outline-none focus:border-primary-600"
            />
            <button
              type="submit"
              disabled={!newSkill.trim() || isPending}
              className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white rounded-full text-xs font-medium transition-colors cursor-pointer"
            >
              Add
            </button>
          </form>

          {data.skills && data.skills.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {data.skills.map((skill, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FCF9F4] border border-[#E6DDD0] text-deep text-xs font-medium"
                >
                  <span>{skill.name}</span>
                  {skill.endorsements > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-white text-[10px] text-muted font-mono border border-[#EFE7DA]">
                      {skill.endorsements}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveSkill(skill.name)}
                    className="text-muted hover:text-deep transition-colors cursor-pointer"
                    title="Remove skill"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted py-2">No skills added yet.</p>
          )}
        </div>
      </div>

      {/* 3. FEATURED WORK CARD */}
      <section className="bg-white rounded-2xl border border-[#E6DDD0] p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold font-serif text-deep">
            Featured Work &amp; Writing
          </h2>
          <button
            type="button"
            onClick={() => setShowAddWorkModal(true)}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:text-deep cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add work</span>
          </button>
        </div>

        {data.featuredWork && data.featuredWork.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.featuredWork.map((work, idx) => (
              <div
                key={idx}
                className="p-4 rounded-xl border border-[#E6DDD0] bg-[#FCF9F4] flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <h3 className="text-sm font-semibold text-deep">{work.title}</h3>
                    <button
                      type="button"
                      onClick={() => handleDeleteWork(work.title)}
                      className="text-muted hover:text-rose-600 p-1 cursor-pointer"
                      title="Delete work"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {work.description && (
                    <p className="text-xs text-body line-clamp-3 mb-3 leading-relaxed">
                      {work.description}
                    </p>
                  )}
                </div>

                <div>
                  {work.tags && work.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2.5">
                      {work.tags.map((tag, tIdx) => (
                        <span
                          key={tIdx}
                          className="px-2 py-0.5 rounded-full bg-white border border-[#E6DDD0] text-[10px] font-medium text-body"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  {work.link && (
                    <a
                      href={work.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:text-deep underline underline-offset-4 decoration-primary-700/35"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      View Project / Article
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted py-2">
            No featured work added yet. Showcase architecture designs, technical posts, open source packages, or talks.
          </p>
        )}
      </section>

      {/*MODALS: ADD AREA, ADD EXPERIENCE, ADD WORK*/}
      {showAddAreaModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-stone-200 max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-base font-bold text-stone-900">Add Mentorship Area</h3>
              <button
                type="button"
                onClick={() => setShowAddAreaModal(false)}
                className="text-stone-400 hover:text-stone-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddArea} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Distributed Systems & Reliability"
                  value={areaForm.title}
                  onChange={(e) => setAreaForm({ ...areaForm, title: e.target.value })}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  placeholder="Briefly explain what mentees can explore with you in this area..."
                  value={areaForm.description}
                  onChange={(e) => setAreaForm({ ...areaForm, description: e.target.value })}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShowAddAreaModal(false)}
                  className="px-4 py-2 rounded-lg border border-stone-200 text-xs font-medium text-stone-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium"
                >
                  Save Area
                </button>
              </div>
            </form>
          </div>
        </div>
        </ModalPortal>
      )}

      {showAddExpModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-stone-200 max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-base font-bold text-stone-900">Add Career Experience</h3>
              <button
                type="button"
                onClick={() => setShowAddExpModal(false)}
                className="text-stone-400 hover:text-stone-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddExperience} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Role *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Staff Software Engineer"
                    value={expForm.role}
                    onChange={(e) => setExpForm({ ...expForm, role: e.target.value })}
                    className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Company *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Stripe"
                    value={expForm.company}
                    onChange={(e) => setExpForm({ ...expForm, company: e.target.value })}
                    className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Type</label>
                  <input
                    type="text"
                    placeholder="Full-time, Contract..."
                    value={expForm.type}
                    onChange={(e) => setExpForm({ ...expForm, type: e.target.value })}
                    className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Location</label>
                  <input
                    type="text"
                    placeholder="e.g. Bengaluru, India or Remote"
                    value={expForm.location}
                    onChange={(e) => setExpForm({ ...expForm, location: e.target.value })}
                    className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={expForm.startDate}
                    onChange={(e) => setExpForm({ ...expForm, startDate: e.target.value })}
                    className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">End Date</label>
                  <input
                    type="date"
                    disabled={expForm.current}
                    value={expForm.endDate}
                    onChange={(e) => setExpForm({ ...expForm, endDate: e.target.value })}
                    className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-900 disabled:opacity-50"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-xs text-stone-700">
                <input
                  type="checkbox"
                  checked={expForm.current}
                  onChange={(e) => setExpForm({ ...expForm, current: e.target.checked })}
                  className="rounded border-stone-300 text-primary-600"
                />
                <span>I currently work here</span>
              </label>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Bullet Points (one per line)
                </label>
                <textarea
                  rows={3}
                  placeholder="Architected cross-region data replication...&#10;Mentored 10+ junior engineers..."
                  value={expForm.bullets}
                  onChange={(e) => setExpForm({ ...expForm, bullets: e.target.value })}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Skills Used (comma-separated)
                </label>
                <input
                  type="text"
                  placeholder="Distributed Systems, Go, Kafka, AWS"
                  value={expForm.skills}
                  onChange={(e) => setExpForm({ ...expForm, skills: e.target.value })}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShowAddExpModal(false)}
                  className="px-4 py-2 rounded-lg border border-stone-200 text-xs font-medium text-stone-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium"
                >
                  Save Experience
                </button>
              </div>
            </form>
          </div>
        </div>
        </ModalPortal>
      )}

      {showAddWorkModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-stone-200 max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="text-base font-bold text-stone-900">Add Featured Work</h3>
              <button
                type="button"
                onClick={() => setShowAddWorkModal(false)}
                className="text-stone-400 hover:text-stone-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddWork} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Designing High-Throughput Event Logs"
                  value={workForm.title}
                  onChange={(e) => setWorkForm({ ...workForm, title: e.target.value })}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  placeholder="Summary of the article, open source project, or talk..."
                  value={workForm.description}
                  onChange={(e) => setWorkForm({ ...workForm, description: e.target.value })}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Link URL</label>
                <input
                  type="url"
                  placeholder="https://..."
                  value={workForm.link}
                  onChange={(e) => setWorkForm({ ...workForm, link: e.target.value })}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  placeholder="Architecture, Writing, Go"
                  value={workForm.tags}
                  onChange={(e) => setWorkForm({ ...workForm, tags: e.target.value })}
                  className="w-full p-2.5 bg-stone-50 border border-stone-200 rounded-lg text-sm text-stone-900"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShowAddWorkModal(false)}
                  className="px-4 py-2 rounded-lg border border-stone-200 text-xs font-medium text-stone-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium"
                >
                  Save Work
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
