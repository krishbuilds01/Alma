"use client";

import React, { useState } from "react";
import {
  FileText,
  Download,
  ShieldCheck,
  Clock,
  Search,
  BarChart3,
  Award,
  Star,
} from "lucide-react";

export interface AuditLogItem {
  id: string;
  action: string;
  resource: string;
  resourceId?: string;
  actorRole: string;
  timestamp: string;
  details: Record<string, unknown>;
}

export interface ProgramStats {
  activePairings: number;
  completedPairings: number;
  totalVerifiedAlumni: number;
  completionRate: number;
  satisfactionScore: number | null;
  satisfactionCount?: number;
}

interface AuditReportsProps {
  initialStats: ProgramStats;
  initialLogs: AuditLogItem[];
}

export function AuditReports({ initialStats, initialLogs }: AuditReportsProps) {
  const [logs] = useState<AuditLogItem[]>(initialLogs);
  const [searchTerm, setSearchTerm] = useState("");
  const [isExporting, setIsExporting] = useState(false);

  const filteredLogs = logs.filter((log) => {
    const q = searchTerm.toLowerCase();
    return (
      log.action.toLowerCase().includes(q) ||
      log.resource.toLowerCase().includes(q) ||
      log.actorRole.toLowerCase().includes(q) ||
      JSON.stringify(log.details).toLowerCase().includes(q)
    );
  });

  // Strict Invariant 2 Enforcer: CSV export with personal contacts stripped
  const handleExportCSV = () => {
    setIsExporting(true);
    try {
      const headers = ["Timestamp", "Action", "Resource", "Resource ID", "Actor Role", "Details (Sanitized)"];
      const rows = filteredLogs.map((log) => {
        // Sanitize details: strip any email or phone if present
        const sanitizedDetails = { ...log.details };
        delete (sanitizedDetails as Record<string, unknown>).email;
        delete (sanitizedDetails as Record<string, unknown>).phone;
        delete (sanitizedDetails as Record<string, unknown>).phoneNumber;

        return [
          `"${new Date(log.timestamp).toISOString()}"`,
          `"${log.action.replace(/"/g, '""')}"`,
          `"${log.resource.replace(/"/g, '""')}"`,
          `"${(log.resourceId || "").replace(/"/g, '""')}"`,
          `"${log.actorRole.replace(/"/g, '""')}"`,
          `"${JSON.stringify(sanitizedDetails).replace(/"/g, '""')}"`,
        ].join(",");
      });

      const csvBody = [headers.join(","), ...rows].join("\n");
      const encodedUri = "data:text/csv;charset=utf-8," + encodeURIComponent(csvBody);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute(
        "download",
        `Alma_Accreditation_Audit_${new Date().toISOString().slice(0, 10)}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards Strip */}
      <div className="alma-enter grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="alma-card-interactive p-5 rounded-2xl bg-white border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.04)] space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-body">
            <span>Verified Alumni Mentors</span>
            <ShieldCheck className="w-4 h-4 text-primary-600" />
          </div>
          <p className="text-2xl font-semibold font-serif text-deep tabular-nums">{initialStats.totalVerifiedAlumni}</p>
          <p className="text-[11px] text-muted">Degree &amp; credentials validated</p>
        </div>

        <div className="alma-card-interactive p-5 rounded-2xl bg-white border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.04)] space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-body">
            <span>Active Relationships</span>
            <BarChart3 className="w-4 h-4 text-primary-600" />
          </div>
          <p className="text-2xl font-semibold font-serif text-deep tabular-nums">{initialStats.activePairings}</p>
          <p className="text-[11px] text-muted">Currently in progress</p>
        </div>

        <div className="alma-card-interactive p-5 rounded-2xl bg-white border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.04)] space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-body">
            <span>Completion Rate</span>
            <Award className="w-4 h-4 text-primary-600" />
          </div>
          <p className="text-2xl font-semibold font-serif text-deep tabular-nums">{initialStats.completionRate}%</p>
          <p className="text-[11px] text-muted tabular-nums">
            {initialStats.completedPairings} mentorships graduated
          </p>
        </div>

        <div className="alma-card-interactive p-5 rounded-2xl bg-white border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.04)] space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-body">
            <span>Student Satisfaction</span>
            <Star className="w-4 h-4 text-primary-600" />
          </div>
          <p className="text-2xl font-semibold font-serif text-deep tabular-nums">
            {initialStats.satisfactionScore !== null &&
            initialStats.satisfactionScore !== undefined &&
            (initialStats.satisfactionCount ?? 0) > 0
              ? `${initialStats.satisfactionScore.toFixed(1)} / 5.0`
              : "—"}
          </p>
          <p className="text-[11px] text-muted">
            {(initialStats.satisfactionCount ?? 0) > 0
              ? `Across ${initialStats.satisfactionCount} verified session rating${initialStats.satisfactionCount === 1 ? "" : "s"}`
              : "No session ratings yet"}
          </p>
        </div>
      </div>

      {/* Header and CSV Export Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold font-serif text-deep">
            Institutional Audit Trail &amp; Governance Logs
          </h3>
          <p className="text-xs text-muted mt-0.5">
            Immutable log of verification reviews, momentum nudges, and capacity adjustments.
          </p>
        </div>

        <button
          onClick={handleExportCSV}
          disabled={isExporting || logs.length === 0}
          className="px-4 py-2 rounded-xl bg-deep hover:bg-plum text-parchment text-xs font-semibold transition-colors flex items-center gap-2 self-start sm:self-auto disabled:opacity-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Compliance CSV</span>
        </button>
      </div>

      {/* Search Input */}
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-muted absolute left-3.5 pointer-events-none" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Filter audit logs by action, role, resource, or details..."
          className="w-full bg-white border border-[#E6DDD0] rounded-xl pl-10 pr-4 py-2.5 text-xs text-deep placeholder:text-muted focus:outline-none focus:border-primary-600 transition-colors"
        />
      </div>

      {/* Audit Log Table */}
      <div className="bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.04)] overflow-hidden">
        {filteredLogs.length === 0 ? (
          <div className="p-12 text-center">
            <FileText className="w-10 h-10 text-stone-300 mx-auto mb-3" />
            <h4 className="font-semibold text-stone-800 text-sm">No audit records found</h4>
            <p className="text-xs text-stone-500 mt-1">Audit events will appear here as administrative actions occur.</p>
          </div>
        ) : (
          <div className="divide-y divide-stone-100 overflow-x-auto">
            {filteredLogs.map((log) => {
              const isVerified = log.action === "ALUMNI_VERIFIED";
              const isRejected = log.action === "ALUMNI_REJECTED";
              const isTermination = log.action.includes("TERMINATED");
              const isNudge = log.action.includes("NUDGE");
              const details = log.details as Record<string, unknown> | undefined;

              return (
                <div
                  key={log.id}
                  className={`p-4 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs ${
                    isTermination || isRejected
                      ? "bg-rose-50/20 hover:bg-rose-50/40"
                      : isVerified
                      ? "bg-emerald-50/15 hover:bg-emerald-50/30"
                      : "hover:bg-stone-50/70"
                  }`}
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`font-mono font-semibold px-2.5 py-0.5 rounded text-[11px] border ${
                          isVerified
                            ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                            : isTermination || isRejected
                            ? "bg-rose-50 border-rose-200 text-rose-700"
                            : isNudge
                            ? "bg-amber-50 border-amber-200 text-amber-800"
                            : "bg-stone-100 border-stone-200 text-stone-900"
                        }`}
                      >
                        {log.action}
                      </span>
                      <span className="text-stone-400">•</span>
                      <span className="font-medium text-stone-700">{log.resource}</span>
                      <span className="text-stone-400 text-[11px]">by {log.actorRole}</span>
                    </div>

                    {log.action.startsWith("ALUMNI_") && details ? (
                      <div className="space-y-1.5 pt-0.5">
                        <div className="flex items-center gap-2 text-xs text-stone-700 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <strong className="text-stone-900 font-semibold">Alumnus:</strong>{" "}
                            <span className="text-stone-950 font-bold bg-stone-100/90 px-2 py-0.5 rounded border border-stone-200/70">
                              {String(details.alumnusName || details.name || "Alumnus")}
                            </span>
                          </span>
                          <span className="text-stone-300">•</span>
                          <span>
                            <strong className="text-stone-700 font-medium">Decision:</strong>{" "}
                            <span
                              className={`font-semibold px-2 py-0.5 rounded text-[11px] capitalize ${
                                isVerified
                                  ? "bg-emerald-100/80 text-emerald-800 border border-emerald-200"
                                  : "bg-rose-100/80 text-rose-800 border border-rose-200"
                              }`}
                            >
                              {String(details.decision || (isVerified ? "verified" : "rejected"))}
                            </span>
                          </span>
                          {details.decidedBy ? (
                            <>
                              <span className="text-stone-300">•</span>
                              <span className="text-stone-600">
                                <strong className="text-stone-700 font-medium">Reviewed by:</strong>{" "}
                                {String(details.decidedBy)}
                              </span>
                            </>
                          ) : null}
                        </div>
                        {details.rejectionReason ? (
                          <div className="p-2.5 rounded-xl bg-white border border-rose-200/80 text-rose-950 text-xs shadow-2xs max-w-2xl">
                            <span className="font-semibold text-rose-800 text-[11px] uppercase tracking-wider block mb-0.5">
                              Rejection Reason:
                            </span>
                            <span className="italic font-serif leading-relaxed">
                              &ldquo;{String(details.rejectionReason)}&rdquo;
                            </span>
                          </div>
                        ) : null}
                      </div>
                    ) : isTermination && details ? (
                      <div className="space-y-1 pt-0.5">
                        <div className="flex items-center gap-2 text-[11px] text-stone-600 flex-wrap">
                          <span>
                            <strong className="text-stone-700">Student:</strong>{" "}
                            {String(details.studentName || "Student")}
                          </span>
                          <span className="text-stone-300">•</span>
                          <span>
                            <strong className="text-stone-700">Mentor:</strong>{" "}
                            {String(details.mentorName || "Alumni Mentor")}
                            {details.mentorCompany ? ` (${String(details.mentorCompany)})` : ""}
                          </span>
                        </div>
                        {details.reason ? (
                          <div className="p-2.5 rounded-xl bg-white border border-rose-200/80 text-rose-950 text-xs shadow-2xs max-w-2xl">
                            <span className="font-semibold text-rose-800 text-[11px] uppercase tracking-wider block mb-0.5">
                              Stated Reason:
                            </span>
                            <span className="italic font-serif leading-relaxed">
                              &ldquo;{String(details.reason)}&rdquo;
                            </span>
                          </div>
                        ) : null}
                      </div>
                    ) : log.action === "INSTITUTION_DETAILS_UPDATED" && details ? (
                      <div className="flex items-center gap-2 text-[11px] text-stone-600 flex-wrap pt-0.5">
                        {details.name ? <span><strong className="text-stone-700 font-medium">Institution:</strong> {String(details.name)}</span> : null}
                        {details.officeLocation ? <span><span className="text-stone-300">•</span> <strong className="text-stone-700 font-medium">Location:</strong> {String(details.officeLocation)}</span> : null}
                        {details.officeHours ? <span><span className="text-stone-300">•</span> <strong className="text-stone-700 font-medium">Hours:</strong> {String(details.officeHours)}</span> : null}
                      </div>
                    ) : log.action === "MENTOR_BROADCAST_CREATED" && details ? (
                      <div className="flex items-center gap-2 text-[11px] text-stone-600 flex-wrap pt-0.5">
                        <span>Broadcast sent to <strong>{String(details.activeMenteesCount || 0)}</strong> active mentees</span>
                        {details.hasPoll ? <span><span className="text-stone-300">•</span> Interactive poll attached</span> : null}
                      </div>
                    ) : (
                      details &&
                      Object.keys(details).length > 0 && (
                        <div className="flex items-center gap-2 text-[11px] text-stone-600 flex-wrap pt-0.5">
                          {Object.entries(details)
                            .filter(([key]) => !["timestamp", "alumnusId", "actorId"].includes(key))
                            .map(([key, val]) => (
                              <span key={key} className="bg-stone-100/70 px-2 py-0.5 rounded text-stone-700 border border-stone-200/50">
                                <strong className="capitalize font-medium">{key.replace(/([A-Z])/g, " $1")}:</strong>{" "}
                                {typeof val === "object" ? JSON.stringify(val) : String(val ?? "N/A")}
                              </span>
                            ))}
                        </div>
                      )
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-stone-400 text-[11px] shrink-0 self-end sm:self-start pt-0.5">
                    <Clock className="w-3 h-3" />
                    <span>{new Date(log.timestamp).toLocaleString()}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
