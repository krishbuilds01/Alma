"use client";

import React, { useEffect, useState } from "react";
import { Award, GraduationCap, Megaphone, MessageSquareWarning } from "lucide-react";
import type {
  DirectoryAccountItem,
  GrievanceTicketItem,
  OfficerBroadcastItem,
} from "@/actions/governance";
import { DirectoryManagement } from "./directory-management";
import { OfficerBroadcastsManager } from "./officer-broadcasts-manager";
import { GrievancesInbox } from "./grievances-inbox";

interface GovernanceHubViewProps {
  initialMentees: DirectoryAccountItem[];
  initialMentors: DirectoryAccountItem[];
  initialBroadcasts: OfficerBroadcastItem[];
  initialGrievances: GrievanceTicketItem[];
  purgedCount: number;
}

export function GovernanceHubView({
  initialMentees,
  initialMentors,
  initialBroadcasts,
  initialGrievances,
  purgedCount,
}: GovernanceHubViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<
    "mentors" | "mentees" | "broadcasts" | "grievances"
  >("mentors");
  const [mentors, setMentors] = useState<DirectoryAccountItem[]>(initialMentors);
  const [mentees, setMentees] = useState<DirectoryAccountItem[]>(initialMentees);
  const [unresolvedGrievancesCount, setUnresolvedGrievancesCount] = useState(
    () => initialGrievances.filter((g) => g.status !== "resolved").length
  );

  useEffect(() => {
    setMentors(initialMentors);
  }, [initialMentors]);

  useEffect(() => {
    setMentees(initialMentees);
  }, [initialMentees]);

  const handleUpdateAccount = (
    userId: string,
    patch: Partial<DirectoryAccountItem>
  ) => {
    setMentors((prev) =>
      prev.map((item) => (item.id === userId ? { ...item, ...patch } : item))
    );
    setMentees((prev) =>
      prev.map((item) => (item.id === userId ? { ...item, ...patch } : item))
    );
  };

  return (
    <div className="space-y-6">
      {purgedCount > 0 && (
        <div className="p-3.5 rounded-2xl bg-stone-100 border border-stone-200 text-xs text-stone-700">
          Automated 7-day cleanup removed <strong>{purgedCount}</strong> expired
          account{purgedCount === 1 ? "" : "s"} and anonymized their audit logs.
        </div>
      )}

      {/* Governance Hub Sub-Tabs */}
      <div className="flex items-center gap-2 flex-wrap border-b border-stone-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveSubTab("mentors")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            activeSubTab === "mentors"
              ? "bg-primary-600 text-white shadow-2xs"
              : "bg-white border border-stone-200 text-stone-600 hover:bg-stone-50"
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          <span>Mentors</span>
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
              activeSubTab === "mentors"
                ? "bg-white/20 text-white"
                : "bg-stone-100 text-stone-600"
            }`}
          >
            {mentors.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab("mentees")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            activeSubTab === "mentees"
              ? "bg-primary-600 text-white shadow-2xs"
              : "bg-white border border-stone-200 text-stone-600 hover:bg-stone-50"
          }`}
        >
          <GraduationCap className="w-3.5 h-3.5" />
          <span>Mentees</span>
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
              activeSubTab === "mentees"
                ? "bg-white/20 text-white"
                : "bg-stone-100 text-stone-600"
            }`}
          >
            {mentees.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab("broadcasts")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            activeSubTab === "broadcasts"
              ? "bg-primary-600 text-white shadow-2xs"
              : "bg-white border border-stone-200 text-stone-600 hover:bg-stone-50"
          }`}
        >
          <Megaphone className="w-3.5 h-3.5" />
          <span>Broadcasts</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab("grievances")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            activeSubTab === "grievances"
              ? "bg-primary-600 text-white shadow-2xs"
              : "bg-white border border-stone-200 text-stone-600 hover:bg-stone-50"
          }`}
        >
          <MessageSquareWarning className="w-3.5 h-3.5" />
          <span>Grievances</span>
          {unresolvedGrievancesCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900">
              {unresolvedGrievancesCount}
            </span>
          )}
        </button>
      </div>

      {(activeSubTab === "mentors" || activeSubTab === "mentees") && (
        <DirectoryManagement
          activeRole={activeSubTab === "mentors" ? "mentor" : "student"}
          accounts={activeSubTab === "mentors" ? mentors : mentees}
          onUpdateAccount={handleUpdateAccount}
        />
      )}

      {activeSubTab === "broadcasts" && (
        <OfficerBroadcastsManager initialBroadcasts={initialBroadcasts} />
      )}

      {activeSubTab === "grievances" && (
        <GrievancesInbox
          initialGrievances={initialGrievances}
          onUnresolvedCountChange={setUnresolvedGrievancesCount}
        />
      )}
    </div>
  );
}
