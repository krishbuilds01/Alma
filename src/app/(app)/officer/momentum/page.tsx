import React from "react";
import { redirect } from "next/navigation";
import { getMomentumPairings } from "@/actions/officer";
import { RelationshipMomentum } from "../_components/relationship-momentum";


export const metadata = {
  title: "Relationship Momentum & Inactivity Watchdog | Alma",
  description: "Monitor active mentorship momentum, flag stalled pairings, and issue engagement nudges.",
};

export default async function MomentumPage() {
  const res = await getMomentumPairings();
  if (!res.success && (res.errorCode === "UNAUTHORIZED" || res.errorCode === "FORBIDDEN")) {
    redirect("/api/v1/auth/clear-session?next=%2Fofficer%2Fmomentum");
  }
  const pairings = res.pairings || [];

  return (
    <div className="max-w-[1440px] mx-auto space-y-6">
      <div className="alma-enter pb-5 border-b border-[#E6DDD0]">
        <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
          Relationship Momentum Watchdog
        </h1>
        <p className="text-sm text-body mt-1.5 max-w-2xl">
          Track session frequency and check-in momentum across all active student-mentor pairings. Trigger engagement nudges for relationships inactive for 14+ days.
        </p>
      </div>

      {!res.success ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {res.error || "Unable to load active mentorship momentum right now. Please refresh to retry."}
        </div>
      ) : null}

      <RelationshipMomentum initialPairings={pairings} />
    </div>
  );
}
