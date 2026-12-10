"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import {
  getOfficerParticipantProfile,
  type OfficerParticipantProfileResult,
} from "@/actions/officer";
import { StudentCareerProfileModal } from "@/app/(app)/mentor/requests/_components/student-career-profile-modal";
import { MentorPublicProfileModal } from "@/app/(app)/student/mentors/_components/mentor-public-profile-modal";

export interface OfficerParticipantTarget {
  userId: string;
  name: string;
  roleType: "student" | "mentor";
}

interface PairingParticipantChipProps {
  roleType: "student" | "mentor";
  name: string;
  compact?: boolean;
  onClick: () => void;
}

export function PairingParticipantChip({
  roleType,
  name,
  compact = false,
  onClick,
}: PairingParticipantChipProps) {
  const isMentor = roleType === "mentor";
  return (
    <button
      type="button"
      onClick={onClick}
      title={`View ${isMentor ? "Mentor" : "Mentee"} profile for ${name}`}
      className={`group inline-flex items-center gap-1.5 rounded-xl border transition-colors cursor-pointer text-left ${
        compact ? "px-2 py-0.5" : "px-2.5 py-1"
      } ${
        isMentor
          ? "bg-amber-50/70 hover:bg-amber-100/80 border-amber-200/80 hover:border-amber-300"
          : "bg-blue-50/70 hover:bg-blue-100/80 border-blue-200/80 hover:border-blue-300"
      }`}
    >
      <span
        className={`text-[10px] font-bold uppercase tracking-wider bg-white px-1.5 py-0.5 rounded-md border ${
          isMentor
            ? "text-amber-800 border-amber-200/80"
            : "text-blue-700 border-blue-200/80"
        }`}
      >
        {isMentor ? "Mentor" : "Mentee"}
      </span>
      <span
        className={`font-semibold text-stone-900 underline underline-offset-2 ${
          compact ? "text-xs" : "text-sm"
        } ${
          isMentor
            ? "group-hover:text-amber-900 decoration-amber-300/80"
            : "group-hover:text-blue-700 decoration-blue-300/80"
        }`}
      >
        {name}
      </span>
    </button>
  );
}

interface ParticipantProfileModalProps {
  target: OfficerParticipantTarget | null;
  onClose: () => void;
}

export function ParticipantProfileModal({ target, onClose }: ParticipantProfileModalProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<OfficerParticipantProfileResult | null>(null);

  useEffect(() => {
    if (!target) {
      setResult(null);
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setResult(null);

    getOfficerParticipantProfile({
      userId: target.userId,
      roleType: target.roleType,
    })
      .then((res) => {
        if (!isMounted) return;
        setResult(res);
      })
      .catch((err) => {
        if (!isMounted) return;
        setResult({
          success: false,
          error: err instanceof Error ? err.message : "Failed to load profile details.",
        });
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [target]);

  useEffect(() => {
    if (!target || (!loading && result?.success)) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "unset";
    };
  }, [target, loading, result, onClose]);

  if (!target) return null;

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs"
          onClick={onClose}
          aria-hidden="true"
        />
        <div className="relative z-10 w-full max-w-md bg-white rounded-3xl border border-stone-200 p-8 shadow-2xl text-center space-y-3">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
            aria-label="Close profile dialog"
          >
            <X className="w-4 h-4" />
          </button>
          <Loader2 className="w-8 h-8 text-primary-600 animate-spin mx-auto" />
          <p className="text-sm font-semibold text-stone-900">
            Loading {target.roleType === "mentor" ? "Mentor" : "Mentee"} Profile
          </p>
          <p className="text-xs text-stone-500">
            Fetching institutional dossier for {target.name}...
          </p>
        </div>
      </div>
    );
  }

  if (!result || !result.success) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs"
          onClick={onClose}
          aria-hidden="true"
        />
        <div className="relative z-10 w-full max-w-md bg-white rounded-3xl border border-stone-200 p-7 shadow-2xl text-center space-y-3">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
            aria-label="Close profile dialog"
          >
            <X className="w-4 h-4" />
          </button>
          <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
          <p className="text-sm font-semibold text-stone-900">
            Unable to load {target.name}&apos;s profile
          </p>
          <p className="text-xs text-rose-600">
            {result?.error || "Profile record is currently unavailable."}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  if (result.roleType === "student") {
    return (
      <StudentCareerProfileModal
        isOpen={true}
        onClose={onClose}
        profile={result.profile}
        officerContactEmail={result.email}
      />
    );
  }

  const mentorProfile = result.profile;
  return (
    <MentorPublicProfileModal
      isOpen={true}
      onClose={onClose}
      viewerMode="officer"
      prefetchedProfile={mentorProfile}
      officerMeta={result.officerMeta}
      mentor={{
        id: mentorProfile.mentorId,
        mentorId: mentorProfile.mentorId,
        name: mentorProfile.name,
        company: mentorProfile.company,
        jobTitle: mentorProfile.jobTitle,
        industry: mentorProfile.industry,
        expertiseTags: mentorProfile.expertiseTags,
        capacity: mentorProfile.capacity,
        matchScore: 1,
        matchRationale: "",
      }}
    />
  );
}
