import React from "react";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import {
  getGovernanceDirectoryData,
  getOfficerBroadcastsForOfficer,
  getOfficerGrievances,
} from "@/actions/governance";
import { GovernanceHubView } from "./_components/governance-hub-view";

export const metadata = {
  title: "Governance Hub | Alma",
  description:
    "Manage institutional mentee & mentor accounts, 7-day termination notices, broadcasts, and formal grievances.",
};

export default async function OfficerGovernancePage() {
  const [res, broadcastsRes, grievancesRes] = await Promise.all([
    getGovernanceDirectoryData(),
    getOfficerBroadcastsForOfficer(),
    getOfficerGrievances(),
  ]);
  if (
    !res.success &&
    (res.errorCode === "UNAUTHORIZED" || res.errorCode === "FORBIDDEN")
  ) {
    redirect("/api/v1/auth/clear-session?next=%2Fofficer%2Fgovernance");
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-50 text-rose-800 border border-rose-200/80 text-xs font-semibold">
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Institutional Governance</span>
        </div>
        <h1 className="text-2xl font-bold font-serif text-stone-900 tracking-tight">
          Governance Hub
        </h1>
        <p className="text-xs text-stone-500 max-w-2xl">
          Inspect Mentee and Mentor profiles, initiate or revoke 7-day account termination notices, manage institutional broadcasts, and resolve formal grievances.
        </p>
      </div>

      {!res.success ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {res.error ||
            "Unable to load Governance Hub directory right now. Please refresh to retry."}
        </div>
      ) : (
        <GovernanceHubView
          initialMentees={res.mentees}
          initialMentors={res.mentors}
          initialBroadcasts={broadcastsRes.broadcasts || []}
          initialGrievances={grievancesRes.grievances || []}
          purgedCount={res.purgedCount}
        />
      )}
    </div>
  );
}
