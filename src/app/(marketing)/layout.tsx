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
    <div className="min-h-screen flex flex-col bg-[#F8FAFF] relative selection:bg-[#DBEAFE] selection:text-[#1E3A8A]">
      <MarketingNavbar userDashboardUrl={userDashboardUrl} />
      <div className="flex-1 flex flex-col">{children}</div>
      <MarketingFooter />
    </div>
  );
}
