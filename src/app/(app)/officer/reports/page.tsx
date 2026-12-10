import React from "react";
import { redirect } from "next/navigation";
import { getAuditReportsData } from "@/actions/officer";
import { AuditReports } from "../_components/audit-reports";
import { FileText } from "lucide-react";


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
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-stone-100 text-stone-800 border border-stone-200/80 text-xs font-semibold">
          <FileText className="w-3.5 h-3.5" />
          <span>Institutional Governance</span>
        </div>
        <h1 className="text-2xl font-bold font-serif text-stone-900 tracking-tight">
          Program Accreditation Reports & Audit Logs
        </h1>
        <p className="text-xs text-stone-500 max-w-2xl">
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
