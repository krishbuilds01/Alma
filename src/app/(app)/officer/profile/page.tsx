import React from "react";
import { redirect } from "next/navigation";
import { getOfficerProfileData } from "@/actions/officer";
import { OfficerProfileView } from "./_components/officer-profile-view";


export const metadata = {
  title: "Officer Profile & Institutional Settings | Alma",
  description: "Manage administrator credentials, view institutional tenancy, and review security logs.",
};

export default async function OfficerProfilePage() {
  const res = await getOfficerProfileData();

  if (!res.success || !res.officer || !res.institution) {
    if (!res.success && (res.errorCode === "UNAUTHORIZED" || res.errorCode === "FORBIDDEN")) {
      redirect("/api/v1/auth/clear-session?next=%2Fofficer%2Fprofile");
    }
    throw new Error((!res.success && res.error) || "Unable to load officer profile right now.");
  }

  return (
    <OfficerProfileView
      officer={res.officer}
      institution={res.institution}
      recentActions={res.recentActions || []}
    />
  );
}
