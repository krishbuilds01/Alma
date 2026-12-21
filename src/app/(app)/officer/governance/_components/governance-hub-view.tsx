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
      <div className="flex items-center gap-2 flex-wrap border-b border-[#E6DDD0] pb-3">
        <button
          type="button"
          onClick={() => setActiveSubTab("mentors")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            activeSubTab === "mentors"
              ? "bg-deep text-parchment"
              : "bg-white border border-[#E6DDD0] text-body hover:bg-[#FAF6F0] hover:text-deep"
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          <span>Mentors</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
              activeSubTab === "mentors"
                ? "bg-white/20 text-parchment"
                : "bg-[#FAF4EC] text-deep"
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
              ? "bg-deep text-parchment"
              : "bg-white border border-[#E6DDD0] text-body hover:bg-[#FAF6F0] hover:text-deep"
          }`}
        >
          <GraduationCap className="w-3.5 h-3.5" />
          <span>Mentees</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
              activeSubTab === "mentees"
                ? "bg-white/20 text-parchment"
                : "bg-[#FAF4EC] text-deep"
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
              ? "bg-deep text-parchment"
              : "bg-white border border-[#E6DDD0] text-body hover:bg-[#FAF6F0] hover:text-deep"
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
              ? "bg-deep text-parchment"
              : "bg-white border border-[#E6DDD0] text-body hover:bg-[#FAF6F0] hover:text-deep"
          }`}
        >
          <MessageSquareWarning className="w-3.5 h-3.5" />
          <span>Grievances</span>
          {unresolvedGrievancesCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-primary-600 text-white tabular-nums">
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
