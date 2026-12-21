"use client";

import React, { useState, useMemo, useEffect } from "react";
import Image from "next/image";
import {
  Search,
  X,
  RotateCcw,
  Clock,
} from "lucide-react";
import { MentorCard, type Mentor } from "./mentor-card";
import { MentorPublicProfileModal } from "./mentor-public-profile-modal";
import { STANDARD_INDUSTRIES } from "@/lib/recommendation/taxonomy";
import { AlmaDropdown, type DropdownOption } from "./alma-dropdown";


function wordsOf(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function phraseInWords(words: string[], phrase: string): boolean {
  const needle = wordsOf(phrase);
  if (needle.length === 0) return false;
  for (let i = 0; i + needle.length <= words.length; i++) {
    if (needle.every((w, j) => words[i + j] === w)) return true;
  }
  const compact = needle.join("");
  for (let i = 0; i < words.length; i++) {
    let joined = "";
    for (let j = i; j < words.length && joined.length < compact.length; j++) {
      joined += words[j];
      if (joined === compact) return true;
    }
  }
  return false;
}

function industryMatches(mentorIndustry: string, selected: string): boolean {
  const words = wordsOf(mentorIndustry);
  const category = STANDARD_INDUSTRIES.find(
    (c) => c.value.toLowerCase() === selected.toLowerCase()
  );
  if (!category) return words.join(" ") === wordsOf(selected).join(" ");
  if (words.join(" ") === wordsOf(category.value).join(" ")) return true;
  return category.aliases.some((alias) => phraseInWords(words, alias));
}

function resolveIndustryValue(raw: string): string | null {
  const words = wordsOf(raw);
  let best: { value: string; length: number } | null = null;
  for (const category of STANDARD_INDUSTRIES) {
    if (category.value === "all") continue;
    const candidates = [category.value, category.label, ...category.aliases];
    for (const candidate of candidates) {
      const exact = words.join(" ") === wordsOf(candidate).join(" ");
      if (exact || phraseInWords(words, candidate)) {
        const length = wordsOf(candidate).join("").length + (exact ? 100 : 0);
        if (!best || length > best.length) best = { value: category.value, length };
      }
    }
  }
  return best?.value ?? null;
}

interface StudentMentorsDirectoryProps {
  initialMentors: Mentor[];
  studentFocusIndustry?: string;
  studentSkills?: string[];
}

export function StudentMentorsDirectory({
  initialMentors,
  studentFocusIndustry,
  studentSkills = [],
}: StudentMentorsDirectoryProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIndustry, setSelectedIndustry] = useState<string>("all");
  const [selectedSkill, setSelectedSkill] = useState<string>("all");
  const [minMatchScore, setMinMatchScore] = useState<number>(0);
  const [availableOnly, setAvailableOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<"matchScore" | "remainingSpots" | "name">("matchScore");
  const [selectedMentorForModal, setSelectedMentorForModal] = useState<Mentor | null>(null);
  const [sentMentorIds, setSentMentorIds] = useState<Set<string>>(new Set());
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>([]);
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("alma_recently_viewed_mentors");
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            setRecentlyViewedIds(parsed);
          }
        }
      } catch {
      }
    }
  }, []);
  const recentlyViewedMentors = useMemo(() => {
    if (recentlyViewedIds.length === 0) return [];
    const mentorMap = new Map<string, Mentor>();
    for (const m of initialMentors) {
      if (m.mentorId) mentorMap.set(m.mentorId, m);
      if (m.id) mentorMap.set(m.id, m);
    }
    return recentlyViewedIds
      .map((id) => mentorMap.get(id))
      .filter((m): m is Mentor => Boolean(m));
  }, [recentlyViewedIds, initialMentors]);
  const handleOpenMentorModal = (mentor: Mentor) => {
    setSelectedMentorForModal(mentor);
    if (typeof window !== "undefined") {
      try {
        const key = "alma_recently_viewed_mentors";
        const currentJson = localStorage.getItem(key);
        const currentIds: string[] = currentJson ? JSON.parse(currentJson) : [];
        const mentorId = mentor.mentorId || mentor.id;
        const updated = [mentorId, ...currentIds.filter((id) => id !== mentorId)].slice(0, 6);
        localStorage.setItem(key, JSON.stringify(updated));
        setRecentlyViewedIds(updated);
      } catch {
      }
    }
  };

  const handleClearRecentlyViewed = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("alma_recently_viewed_mentors");
        setRecentlyViewedIds([]);
      } catch {
      }
    }
  };
  const industryOptions = useMemo(() => {
    const options: Array<{ label: string; value: string; count: number }> = [];
    for (const std of STANDARD_INDUSTRIES) {
      if (std.value === "all") continue;
      const count = initialMentors.filter(
        (m) => m.industry && industryMatches(m.industry, std.value)
      ).length;
      options.push({ label: std.label, value: std.value, count });
    }
    const seenRaw = new Set<string>();
    for (const m of initialMentors) {
      const raw = m.industry?.trim();
      if (!raw || seenRaw.has(raw.toLowerCase()) || resolveIndustryValue(raw)) continue;
      seenRaw.add(raw.toLowerCase());
      const count = initialMentors.filter(
        (other) => other.industry && industryMatches(other.industry, raw)
      ).length;
      options.push({ label: raw, value: raw, count });
    }
    return options;
  }, [initialMentors]);

  const availableSkills = useMemo(() => {
    const set = new Set<string>();
    for (const m of initialMentors) {
      if (Array.isArray(m.expertiseTags)) {
        for (const tag of m.expertiseTags) {
          if (tag?.trim()) set.add(tag.trim());
        }
      }
    }
    return Array.from(set).sort();
  }, [initialMentors]);
  const industryDropdownOptions: DropdownOption[] = useMemo(() => {
    return [
      { label: `All Industries (${initialMentors.length})`, value: "all" },
      ...industryOptions.map((ind) => ({
        label: ind.label,
        value: ind.value,
        count: ind.count,
      })),
    ];
  }, [industryOptions, initialMentors.length]);

  const skillsDropdownOptions: DropdownOption[] = useMemo(() => {
    return [
      { label: `All Skills & Topics (${availableSkills.length})`, value: "all" },
      ...availableSkills.map((sk) => ({
        label: sk,
        value: sk,
      })),
    ];
  }, [availableSkills]);

  const sortDropdownOptions: DropdownOption<"matchScore" | "remainingSpots" | "name">[] = useMemo(
    () => [
      { label: "Best Match Score", value: "matchScore" },
      { label: "Remaining Spots", value: "remainingSpots" },
      { label: "Mentor Name (A-Z)", value: "name" },
    ],
    []
  );
  const filteredMentors = useMemo(() => {
    const list = initialMentors.map((m) => {
      if (sentMentorIds.has(m.mentorId)) {
        return { ...m, hasPendingRequest: true };
      }
      return m;
    });

    return list.filter((m) => {
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        const nameMatch = m.name?.toLowerCase().includes(query);
        const companyMatch = m.company?.toLowerCase().includes(query);
        const jobTitleMatch = m.jobTitle?.toLowerCase().includes(query);
        const industryMatch = m.industry?.toLowerCase().includes(query);
        const tagsMatch = m.expertiseTags?.some((t) => t.toLowerCase().includes(query));

        if (!nameMatch && !companyMatch && !jobTitleMatch && !industryMatch && !tagsMatch) {
          return false;
        }
      }
      if (selectedIndustry !== "all") {
        if (!m.industry || !industryMatches(m.industry, selectedIndustry)) return false;
      }

      if (selectedSkill !== "all") {
        if (
          !m.expertiseTags ||
          !m.expertiseTags.some((t) => t.toLowerCase() === selectedSkill.toLowerCase())
        ) {
          return false;
        }
      }
      if (minMatchScore > 0) {
        const normalizedScore = m.matchScore > 1 ? m.matchScore / 100 : m.matchScore;
        if (normalizedScore < minMatchScore) {
          return false;
        }
      }
      if (availableOnly) {
        const remaining = m.capacity?.remainingSpots ?? 1;
        if (remaining <= 0) {
          return false;
        }
      }

      return true;
    }).sort((a, b) => {
      if (sortBy === "matchScore") {
        return (b.matchScore || 0) - (a.matchScore || 0);
      }
      if (sortBy === "remainingSpots") {
        const spotsA = a.capacity?.remainingSpots ?? 1;
        const spotsB = b.capacity?.remainingSpots ?? 1;
        return spotsB - spotsA;
      }
      if (sortBy === "name") {
        return (a.name || "").localeCompare(b.name || "");
      }
      return 0;
    });
  }, [
    initialMentors,
    searchQuery,
    selectedIndustry,
    selectedSkill,
    minMatchScore,
    availableOnly,
    sortBy,
    sentMentorIds,
  ]);

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    selectedIndustry !== "all" ||
    selectedSkill !== "all" ||
    minMatchScore > 0 ||
    availableOnly ||
    sortBy !== "matchScore";

  const handleResetFilters = () => {
    setSearchQuery("");
    setSelectedIndustry("all");
    setSelectedSkill("all");
    setMinMatchScore(0);
    setAvailableOnly(false);
    setSortBy("matchScore");
  };

  const handleRequestSentSuccess = (mentorId: string) => {
    setSentMentorIds((prev) => new Set(prev).add(mentorId));
  };

  return (
    <div className="space-y-6">
      {recentlyViewedMentors.length > 0 && (
        <div className="alma-enter bg-white rounded-2xl border border-[#E6DDD0] p-4 sm:p-5 shadow-[0_1px_2px_rgba(34,20,43,0.04)] space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-primary-600" />
              <h3 className="text-sm font-semibold font-serif text-deep">
                Recently Viewed Mentors
              </h3>
              <span className="text-xs text-muted tabular-nums">
                ({recentlyViewedMentors.length})
              </span>
            </div>
            <button
              type="button"
              onClick={handleClearRecentlyViewed}
              className="text-xs font-medium text-muted hover:text-deep transition-colors cursor-pointer"
            >
              Clear history
            </button>
          </div>

          <div className="flex items-center gap-2.5 overflow-x-auto scrollbar-none pb-1">
            {recentlyViewedMentors.map((m) => {
              const mentorInitials = m.name
                .split(" ")
                .map((n) => n[0])
                .join("")
                .slice(0, 2)
                .toUpperCase();

              return (
                <button
                  key={m.id || m.mentorId}
                  type="button"
                  onClick={() => handleOpenMentorModal(m)}
                  className="group flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] px-3 py-2 text-left transition-colors hover:border-primary-500 hover:bg-[#FAF4EC]"
                >
                  <div className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E6DDD0] bg-[#EFE7DA] text-[10px] font-serif font-semibold text-deep">
                    {m.avatarUrl ? (
                      <Image src={m.avatarUrl} alt={m.name} fill sizes="28px" className="object-cover" />
                    ) : (
                      mentorInitials
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="max-w-[130px] truncate text-xs font-semibold text-deep transition-colors group-hover:text-primary-600">
                      {m.name}
                    </div>
                    <div className="text-[11px] text-muted truncate max-w-[130px]">
                      {m.jobTitle ? `${m.jobTitle} • ${m.company}` : m.company}
                    </div>
                  </div>
                  {m.matchScore !== undefined && (
                    <span className="ml-1 shrink-0 rounded-md bg-white border border-[#E6DDD0] px-1.5 py-0.5 text-[10px] font-semibold text-deep tabular-nums">
                      {Math.round(m.matchScore <= 1 ? m.matchScore * 100 : m.matchScore)}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="alma-enter bg-white rounded-2xl border border-[#E6DDD0] p-5 sm:p-6 shadow-[0_1px_2px_rgba(34,20,43,0.04)] space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by mentor name, company (e.g. Stripe, Uber), job title, or skill..."
              className="w-full rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] py-2.5 pl-10 pr-9 text-xs text-deep placeholder:text-muted transition-colors focus:border-primary-600 focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-deep p-0.5 cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="md:col-span-3">
            <AlmaDropdown
              value={selectedIndustry}
              onChange={setSelectedIndustry}
              options={industryDropdownOptions}
              placeholder="All Industries"
              ariaLabel="Filter by industry"
            />
          </div>
          <div className="md:col-span-3">
            <AlmaDropdown
              value={selectedSkill}
              onChange={setSelectedSkill}
              options={skillsDropdownOptions}
              placeholder="All Skills & Topics"
              ariaLabel="Filter by skill or topic"
            />
          </div>
        </div>
        <div className="pt-3 border-t border-[#EFE7DA] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-muted mr-1">
              Affinity:
            </span>
            {[
              { label: "All Scores", value: 0 },
              { label: "80%+ Score", value: 0.8 },
              { label: "70%+ Score", value: 0.7 },
              { label: "60%+ Score", value: 0.6 },
            ].map((scoreOpt) => {
              const active = minMatchScore === scoreOpt.value;
              return (
                <button
                  key={scoreOpt.value}
                  type="button"
                  onClick={() => setMinMatchScore(scoreOpt.value)}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-deep text-parchment font-semibold"
                      : "bg-[#FAF6F0] text-body hover:bg-[#FAF4EC] hover:text-deep border border-[#E6DDD0]"
                  }`}
                >
                  <span>{scoreOpt.label}</span>
                </button>
              );
            })}

            <span className="w-px h-4 bg-[#E6DDD0] mx-1 hidden sm:inline-block" />
            <button
              type="button"
              onClick={() => setAvailableOnly(!availableOnly)}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                availableOnly
                  ? "bg-[#FAF4EC] text-deep border border-primary-500 font-semibold"
                  : "bg-[#FAF6F0] text-body hover:bg-[#FAF4EC] border border-[#E6DDD0]"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-[2px] ${
                  availableOnly ? "bg-primary-600" : "bg-[#C6BCAE]"
                }`}
              />
              <span>Open Spots Only</span>
            </button>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <span className="text-muted text-xs shrink-0">Sort by:</span>
            <AlmaDropdown
              value={sortBy}
              onChange={(val) => setSortBy(val as "matchScore" | "remainingSpots" | "name")}
              options={sortDropdownOptions}
              align="right"
              buttonClassName="py-1.5 px-3 min-w-[170px]"
              ariaLabel="Sort mentors by"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted font-medium tabular-nums">
              Showing <strong className="text-deep">{filteredMentors.length}</strong> of{" "}
              {initialMentors.length} verified mentors
            </span>
            {studentFocusIndustry &&
              selectedIndustry === "all" &&
              industryDropdownOptions.some(
                (o) => o.value === (resolveIndustryValue(studentFocusIndustry) ?? studentFocusIndustry)
              ) && (
              <button
                type="button"
                onClick={() =>
                  setSelectedIndustry(
                    resolveIndustryValue(studentFocusIndustry) ?? studentFocusIndustry
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#E6DDD0] bg-[#FAF4EC] px-2.5 py-1 text-[11px] font-semibold text-primary-700 transition-colors hover:border-primary-500"
                title="Filter by your declared target industry"
              >
                <span>Target: {studentFocusIndustry}</span>
              </button>
            )}
            {studentSkills
              .map((sk) => availableSkills.find((a) => a.toLowerCase() === sk.trim().toLowerCase()))
              .filter((sk): sk is string => Boolean(sk))
              .slice(0, 2)
              .map((sk) => (
              <button
                key={sk}
                type="button"
                onClick={() => setSelectedSkill(sk)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF6F0] hover:bg-[#FAF4EC] border border-[#E6DDD0] text-body text-[11px] font-medium transition-colors cursor-pointer"
                title={`Filter mentors by your skill ${sk}`}
              >
                <span>#{sk}</span>
              </button>
            ))}
            {selectedIndustry !== "all" && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-[#E6DDD0] bg-[#FAF4EC] px-2.5 py-1 text-[11px] font-semibold text-deep">
                <span>Industry: {selectedIndustry}</span>
                <button
                  type="button"
                  onClick={() => setSelectedIndustry("all")}
                  className="cursor-pointer hover:text-primary-600"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {selectedSkill !== "all" && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF4EC] text-deep border border-[#E6DDD0] text-[11px] font-semibold">
                <span>Skill: {selectedSkill}</span>
                <button
                  type="button"
                  onClick={() => setSelectedSkill("all")}
                  className="hover:text-primary-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {minMatchScore > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-[#E6DDD0] bg-[#FAF4EC] px-2.5 py-1 text-[11px] font-semibold text-deep">
                <span>Min: {Math.round(minMatchScore <= 1 ? minMatchScore * 100 : minMatchScore)}%+ Score</span>
                <button
                  type="button"
                  onClick={() => setMinMatchScore(0)}
                  className="cursor-pointer hover:text-primary-600"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {availableOnly && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF4EC] text-deep border border-[#E6DDD0] text-[11px] font-semibold">
                <span>Open Spots Only</span>
                <button
                  type="button"
                  onClick={() => setAvailableOnly(false)}
                  className="hover:text-primary-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary-600 transition-colors hover:text-primary-700"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset filters</span>
            </button>
          )}
        </div>
      </div>
      {filteredMentors.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredMentors.map((mentor) => (
            <MentorCard
              key={mentor.id}
              mentor={mentor}
              onViewProfile={handleOpenMentorModal}
            />
          ))}
        </div>
      ) : (
        /* Empty State */
        <div className="p-12 text-center bg-white rounded-3xl border border-stone-200/90 shadow-xs space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-400 mx-auto">
            <Search className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-lg font-semibold font-serif text-deep">
              {initialMentors.length === 0
                ? "No mentors available yet"
                : "No mentors match your search criteria"}
            </h3>
            <p className="text-xs text-stone-500 max-w-md mx-auto mt-1 leading-relaxed">
              {initialMentors.length === 0
                ? "Verified alumni mentors will appear here once they join and open their roster. Check back soon."
                : "We couldn't find any alumni mentors matching your current filters. Try searching for different keywords, lowering the match affinity score, or clearing active filters."}
            </p>
          </div>
          {initialMentors.length > 0 && (
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-primary-700"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset All Filters</span>
          </button>
          )}
        </div>
      )}
      <MentorPublicProfileModal
        isOpen={!!selectedMentorForModal}
        onClose={() => setSelectedMentorForModal(null)}
        mentor={selectedMentorForModal}
        onRequestSent={handleRequestSentSuccess}
      />
    </div>
  );
}
