import React from "react";
import { redirect } from "next/navigation";
import { getMentorCapacitiesData } from "@/actions/officer";
import { CapacityWatchdog } from "../_components/capacity-watchdog";


export const metadata = {
  title: "Mentor Capacity & Workload Balance | Alma",
  description: "Monitor mentor saturation and manage request intake state to prevent mentor burnout.",
};

export default async function CapacityPage() {
  const res = await getMentorCapacitiesData();
  if (!res.success && (res.errorCode === "UNAUTHORIZED" || res.errorCode === "FORBIDDEN")) {
    redirect("/api/v1/auth/clear-session?next=%2Fofficer%2Fcapacity");
  }
  const mentors = res.mentors || [];

  return (
    <div className="max-w-[1440px] mx-auto space-y-6">
      <div className="alma-enter pb-5 border-b border-[#E6DDD0]">
        <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
          Mentor Capacity Watchdog
        </h1>
        <p className="text-sm text-body mt-1.5 max-w-2xl">
          Enforce hard mentee limits (Invariant 1) to prevent alumni burnout. Pause intake for overloaded mentors or resume request reception when appropriate.
        </p>
      </div>

      {!res.success ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {res.error || "Unable to load mentor capacity metrics right now. Please refresh to retry."}
        </div>
      ) : null}

      <CapacityWatchdog initialMentors={mentors} />
    </div>
  );
}
