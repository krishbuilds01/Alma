import React from "react";
import { verifySessionUser } from "@/lib/dal";
import {
  getRoleDashboard,
  isAdminRole,
  isMentorRole,
  isOfficerRole,
  isStudentRole,
} from "@/lib/token-verify";
import { MarketingNavbar } from "@/components/marketing/navbar";
import { MarketingFooter } from "@/components/marketing/footer";
import { StationeryBackdrop } from "@/components/marketing/stationery-backdrop";

export default async function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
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
  } catch {
    // Guest visitor or transient DB issue: keep marketing shell accessible
  }

  return (
    <div className="min-h-screen flex flex-col alma-light-canvas text-deep relative overflow-x-clip selection:bg-primary-200 selection:text-deep">
      <StationeryBackdrop />
      <MarketingNavbar userDashboardUrl={userDashboardUrl} />
      <div className="flex-1 flex flex-col relative z-10">{children}</div>
      <MarketingFooter />
    </div>
  );
}
