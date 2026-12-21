import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import {
  getRoleDashboard,
  isAdminRole,
  isMentorRole,
  isOfficerRole,
  isStudentRole,
} from "@/lib/token-verify";
import { MentorShowcase } from "@/components/marketing/mentor-showcase";

export default async function HomePage(props: {
  searchParams?: Promise<{ preview?: string }>;
}) {
  const searchParams = props.searchParams ? await props.searchParams : undefined;
  const isPreview = searchParams?.preview === "true";

  let userDashboardUrl: string | null = null;
  try {
    const session = await verifySessionUser();
    if (
      session &&
      (isStudentRole(session.role) ||
        isMentorRole(session.role) ||
        isOfficerRole(session.role) ||
        isAdminRole(session.role))
    ) {
      userDashboardUrl = getRoleDashboard(session.role);
    }
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) {
      throw err;
    }
    // Keep public landing page reachable during transient DB unavailability
  }

  if (userDashboardUrl && !isPreview) {
    redirect(userDashboardUrl);
  }

  return (
    <main className="flex-1">
      <Suspense fallback={<div className="min-h-screen" />}>
        <MentorShowcase />
      </Suspense>
    </main>
  );
}
