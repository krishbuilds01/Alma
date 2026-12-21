import React from "react";
import { redirect } from "next/navigation";
import { getAuditReportsData } from "@/actions/officer";
import { AuditReports } from "../_components/audit-reports";


export const metadata = {
  title: "Accreditation Reports & Audit Trail | Alma",
  description: "Accreditation analytics, program KPIs, and compliance audit trail.",
};

export default async function ReportsPage() {
  const res = await getAuditReportsData();
  if (!res.success && (res.errorCode === "UNAUTHORIZED" || res.errorCode === "FORBIDDEN")) {
    redirect("/api/v1/auth/clear-session?next=%2Fofficer%2Freports");
  }
  const stats = res.stats || {
    activePairings: 0,
    completedPairings: 0,
    totalVerifiedAlumni: 0,
    completionRate: 0,
    satisfactionScore: null,
    satisfactionCount: 0,
  };
  const logs = res.auditLogs || [];

  return (
    <div className="max-w-[1440px] mx-auto space-y-6">
      <div className="alma-enter pb-5 border-b border-[#E6DDD0]">
        <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
          Program Accreditation Reports &amp; Audit Logs
        </h1>
        <p className="text-sm text-body mt-1.5 max-w-2xl">
          Review institutional KPIs, track accreditation milestones, and export privacy-preserving compliance audit logs (Invariant 2).
        </p>
      </div>

      {!res.success ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {res.error || "Unable to load accreditation analytics and audit logs right now. Please refresh to retry."}
        </div>
      ) : null}

      <AuditReports initialStats={stats} initialLogs={logs} />
    </div>
  );
}
