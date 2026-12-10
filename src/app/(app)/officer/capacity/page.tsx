import React from "react";
import { redirect } from "next/navigation";
import { getMentorCapacitiesData } from "@/actions/officer";
import { CapacityWatchdog } from "../_components/capacity-watchdog";
import { Users } from "lucide-react";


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
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary-600/10 text-primary-600 border border-primary-600/30 text-xs font-semibold">
          <Users className="w-3.5 h-3.5" />
          <span>Capacity & Workload Balance</span>
        </div>
        <h1 className="text-2xl font-bold font-serif text-stone-900 tracking-tight">
          Mentor Capacity Watchdog
        </h1>
        <p className="text-xs text-stone-500 max-w-2xl">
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
