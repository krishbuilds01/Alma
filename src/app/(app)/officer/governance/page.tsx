import React from "react";
import { redirect } from "next/navigation";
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
    <div className="max-w-[1440px] mx-auto space-y-6">
      <div className="alma-enter pb-5 border-b border-[#E6DDD0]">
        <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
          Governance Hub
        </h1>
        <p className="text-sm text-body mt-1.5 max-w-2xl">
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
