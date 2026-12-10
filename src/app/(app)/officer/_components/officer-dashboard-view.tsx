"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  PieChart,
  Pie,
} from "recharts";
import {
  ShieldCheck,
  Activity,
  Users,
  ArrowRight,
  CheckCircle2,
  Send,
  Loader2,
  AlertCircle,
  Clock,
} from "lucide-react";
import { nudgeMentorship, decideVerification } from "@/actions/officer";
import {
  PairingParticipantChip,
  ParticipantProfileModal,
  type OfficerParticipantTarget,
} from "./participant-profile-modal";

export interface VerificationPreviewItem {
  id: string;
  alumnusName: string;
  alumnusId: string;
  degree: string;
  graduationYear: number;
  institutionalIdentifier: string;
  status: string;
  submittedAt: string;
  documentCount: number;
}

export interface PairingPreviewItem {
  id: string;
  studentId: string;
  studentName: string;
  mentorId: string;
  mentorName: string;
  daysInactive: number;
  health: "healthy" | "at_risk" | "stalled";
  canNudge: boolean;
  cooldownRemainingDays: number;
  startDate: string;
}

export interface SaturatedMentorItem {
  id: string;
  mentorId: string;
  name: string;
  activeMentees: number;
  maxMentees: number;
}

export interface AuditLogItem {
  id: string;
  action: string;
  resource: string;
  timestamp: string;
  actorRole: string;
  details: Record<string, unknown>;
}

interface OfficerDashboardViewProps {
  officer: {
    name: string;
    role: string;
    institutionName: string;
    institutionId: string;
  };
  metrics: {
    pendingVerifications: number;
    verifiedAlumni: number;
    activeMentorships: number;
    stalledMentorships: number;
    mentorSaturationRate: number;
    totalMentors: number;
    satisfactionScore?: number | null;
    satisfactionCount?: number;
  };
  momentumDistribution: Array<{ name: string; count: number; fill: string }>;
  capacityDistribution: Array<{ status: string; count: number; fill: string }>;
  saturatedMentors: SaturatedMentorItem[];
  recentVerifications: VerificationPreviewItem[];
  recentPairings: PairingPreviewItem[];
  auditLogs: AuditLogItem[];
}

function formatAuditTime(timestampStr: string) {
  try {
    const d = new Date(timestampStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);

    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  } catch {
    return timestampStr;
  }
}

export function OfficerDashboardView({
  metrics,
  momentumDistribution,
  capacityDistribution,
  saturatedMentors,
  recentVerifications,
  recentPairings,
  auditLogs,
}: OfficerDashboardViewProps) {
  const [nudgingId, setNudgingId] = useState<string | null>(null);
  const [actingVerifId, setActingVerifId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const [verificationsList, setVerificationsList] =
    useState<VerificationPreviewItem[]>(recentVerifications);
  const [pairingsList, setPairingsList] = useState<PairingPreviewItem[]>(recentPairings);
  const [selectedParticipant, setSelectedParticipant] = useState<OfficerParticipantTarget | null>(
    null
  );

  const handleQuickNudge = async (pairing: PairingPreviewItem) => {
    setNudgingId(pairing.id);
    setFeedback(null);
    try {
      const res = await nudgeMentorship(pairing.id);
      if (res.success) {
        setPairingsList((prev) =>
          prev.map((p) => (p.id === pairing.id ? { ...p, canNudge: false, cooldownRemainingDays: 7 } : p))
        );
        setFeedback({
          type: "success",
          text: `Engagement nudge dispatched to ${pairing.studentName} and ${pairing.mentorName}.`,
        });
      } else {
        setFeedback({ type: "error", text: res.error || "Failed to trigger nudge." });
      }
    } catch {
      setFeedback({ type: "error", text: "Network error occurred." });
    } finally {
      setNudgingId(null);
    }
  };

  const handleQuickApprove = async (verif: VerificationPreviewItem) => {
    setActingVerifId(verif.id);
    setFeedback(null);
    try {
      const res = await decideVerification(verif.id, "verified");
      if (res.success) {
        setVerificationsList((prev) => prev.filter((v) => v.id !== verif.id));
        setFeedback({
          type: "success",
          text: `Alumnus ${verif.alumnusName} verified and admitted to mentor directory.`,
        });
      } else {
        setFeedback({ type: "error", text: res.error || "Failed to approve verification." });
      }
    } catch {
      setFeedback({ type: "error", text: "Network error occurred." });
    } finally {
      setActingVerifId(null);
    }
  };

  const totalMomentumPairs = momentumDistribution.reduce((acc, curr) => acc + curr.count, 0);
  const stalledPairings = pairingsList.filter((p) => p.health === "stalled");

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-4">
      {/* Toast Notification */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs flex items-center justify-between transition-all animate-in fade-in ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-semibold underline hover:no-underline ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* =====================================================================
          1. COMPACT PRIORITY SUMMARY STRIP (3 CORE BOXES)
      ====================================================================== */}
      <section>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Link
            href="/officer/verifications"
            className="px-4 py-3.5 rounded-2xl bg-amber-50/70 hover:bg-amber-50 border border-amber-200/80 flex items-center justify-between gap-3 shadow-2xs transition-colors group"
          >
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-amber-800 block">
                Pending Verification
              </span>
              <span className="text-[11px] text-amber-700/80 block mt-0.5 truncate">
                {metrics.pendingVerifications === 0
                  ? "Queue clear"
                  : "Awaiting credential review"}
              </span>
            </div>
            <span className="text-2xl font-bold font-serif text-amber-900 tabular-nums shrink-0 group-hover:translate-x-0.5 transition-transform">
              {metrics.pendingVerifications}
            </span>
          </Link>

          <Link
            href="/officer/momentum"
            className="px-4 py-3.5 rounded-2xl bg-rose-50/70 hover:bg-rose-50 border border-rose-200/80 flex items-center justify-between gap-3 shadow-2xs transition-colors group"
          >
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-rose-800 block">
                Stalled Pairs
              </span>
              <span className="text-[11px] text-rose-700/80 block mt-0.5 truncate">
                {metrics.stalledMentorships === 0
                  ? "All pairings active"
                  : "14+ days without activity"}
              </span>
            </div>
            <span className="text-2xl font-bold font-serif text-rose-900 tabular-nums shrink-0 group-hover:translate-x-0.5 transition-transform">
              {metrics.stalledMentorships}
            </span>
          </Link>

          <Link
            href="/officer/capacity"
            className="px-4 py-3.5 rounded-2xl bg-white hover:bg-stone-50 border border-stone-200/90 flex items-center justify-between gap-3 shadow-2xs transition-colors group"
          >
            <div className="min-w-0">
              <span className="text-[11px] font-semibold text-stone-700 block">
                Mentor Saturation
              </span>
              <span className="text-[11px] text-stone-500 block mt-0.5 truncate">
                {metrics.totalMentors} mentors tracked
              </span>
            </div>
            <span className="text-2xl font-bold font-serif text-stone-900 tabular-nums shrink-0 group-hover:translate-x-0.5 transition-transform">
              {metrics.mentorSaturationRate}%
            </span>
          </Link>
        </div>
      </section>

      {/* =====================================================================
          2. PRIORITY ACTION QUEUES (IMMEDIATE OFFICER INTERVENTION)
      ====================================================================== */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left Action Box: Priority Pending Verifications */}
        <div className="bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4 text-amber-700" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-stone-900 truncate">
                  Pending Verifications
                </h2>
                <p className="text-[11px] text-stone-500 truncate">
                  {verificationsList.length} awaiting approval
                </p>
              </div>
            </div>
            <Link
              href="/officer/verifications"
              className="text-xs font-semibold text-primary-600 hover:underline flex items-center gap-1 shrink-0"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {verificationsList.length === 0 ? (
            <div className="px-4 py-3.5 rounded-xl border border-stone-200/70 bg-stone-50/70 flex items-center gap-2.5 text-xs text-stone-600">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>All alumni credential verifications are reviewed.</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {verificationsList.slice(0, 3).map((v) => (
                <div
                  key={v.id}
                  className="p-3 rounded-xl border border-stone-200/70 bg-stone-50/70 hover:bg-stone-50 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-bold text-stone-900 truncate">{v.alumnusName}</p>
                    <p className="text-[11px] text-stone-600 truncate">
                      {v.degree} &bull; Class of {v.graduationYear} &bull;{" "}
                      <span className="font-mono text-stone-500">{v.institutionalIdentifier}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleQuickApprove(v)}
                      disabled={actingVerifId === v.id}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition-all flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      {actingVerifId === v.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>Approve</span>
                    </button>
                    <Link
                      href="/officer/verifications"
                      className="px-2.5 py-1.5 rounded-xl bg-white border border-stone-200 text-xs font-medium text-stone-700 hover:bg-stone-100 transition-colors"
                    >
                      Inspect
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Action Box: Stalled Mentorships Requiring Nudge */}
        <div className="bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-rose-50 text-rose-800 border border-rose-200 flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4 text-rose-600" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-stone-900 truncate">
                  Stalled Mentorships
                </h2>
                <p className="text-[11px] text-stone-500 truncate">
                  {stalledPairings.length} inactive 14+ days
                </p>
              </div>
            </div>
            <Link
              href="/officer/momentum"
              className="text-xs font-semibold text-primary-600 hover:underline flex items-center gap-1 shrink-0"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {stalledPairings.length === 0 ? (
            <div className="px-4 py-3.5 rounded-xl border border-stone-200/70 bg-stone-50/70 flex items-center gap-2.5 text-xs text-stone-600">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Zero stalled relationships; all pairings show recent activity.</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {stalledPairings.slice(0, 3).map((p) => {
                const isNudging = nudgingId === p.id;

                return (
                  <div
                    key={p.id}
                    className="p-3 rounded-xl border border-rose-200/70 bg-rose-50/40 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <PairingParticipantChip
                          roleType="student"
                          name={p.studentName}
                          compact
                          onClick={() =>
                            setSelectedParticipant({
                              userId: p.studentId,
                              name: p.studentName,
                              roleType: "student",
                            })
                          }
                        />
                        <span className="text-stone-400 text-[11px]">&harr;</span>
                        <PairingParticipantChip
                          roleType="mentor"
                          name={p.mentorName}
                          compact
                          onClick={() =>
                            setSelectedParticipant({
                              userId: p.mentorId,
                              name: p.mentorName,
                              roleType: "mentor",
                            })
                          }
                        />
                      </div>
                      <p className="text-[11px] text-rose-700 font-semibold">
                        {p.daysInactive}d inactive
                      </p>
                    </div>

                    <div className="shrink-0">
                      {p.canNudge ? (
                        <button
                          type="button"
                          onClick={() => handleQuickNudge(p)}
                          disabled={isNudging}
                          className="px-3 py-1.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold shadow-2xs transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          {isNudging ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>Nudge</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-stone-500 bg-white px-2.5 py-1 rounded-lg border border-stone-200/80 font-medium">
                          Cooldown ({p.cooldownRemainingDays}d)
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          3. COMPACT PROGRAM HEALTH & CAPACITY CHARTS
      ====================================================================== */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Diagrammatic Report 1: Relationship Momentum Health */}
        <div className="bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 shadow-2xs flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-600" />
                <span>Relationship Health Momentum</span>
              </h2>
              <p className="text-[11px] text-stone-500 mt-0.5">
                Healthy &lt;8d, At-Risk 8–13d, Stalled 14+d
              </p>
            </div>
            <Link
              href="/officer/momentum"
              className="text-xs font-semibold text-primary-600 hover:underline flex items-center gap-1 shrink-0"
            >
              <span>Watchdog</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-center">
            <div className="sm:col-span-2 h-40 w-full relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload;
                        return (
                          <div className="bg-white px-3 py-2 rounded-xl border border-stone-200 shadow-md text-xs">
                            <p className="font-semibold text-stone-900">{d.name}</p>
                            <p className="font-mono text-stone-600">{d.count} pairings</p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Pie
                    data={momentumDistribution}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={66}
                    paddingAngle={4}
                  >
                    {momentumDistribution.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.fill} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>

              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-xl font-bold font-serif text-stone-900 leading-none tabular-nums">
                  {totalMomentumPairs}
                </span>
                <span className="text-[10px] font-semibold text-stone-400 mt-0.5">
                  Pairs
                </span>
              </div>
            </div>

            <div className="sm:col-span-3 space-y-2">
              {momentumDistribution.map((item) => (
                <div
                  key={item.name}
                  className="px-3 py-2 rounded-xl bg-stone-50/90 border border-stone-200/60 flex items-center justify-between text-xs"
                >
                  <span className="flex items-center gap-2 text-stone-700 font-medium truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.fill }}
                    />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="font-bold text-stone-900 tabular-nums shrink-0">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Diagrammatic Report 2: Mentor Saturation & Capacity Load */}
        <div className="bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 shadow-2xs flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-primary-600" />
                <span>Mentor Capacity Distribution</span>
              </h2>
              <p className="text-[11px] text-stone-500 mt-0.5">
                Active workload across {metrics.totalMentors} mentors
              </p>
            </div>
            <Link
              href="/officer/capacity"
              className="text-xs font-semibold text-primary-600 hover:underline flex items-center gap-1 shrink-0"
            >
              <span>Manage limits</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="h-40 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={capacityDistribution}
                margin={{ top: 8, right: 8, left: -28, bottom: 4 }}
              >
                <XAxis
                  dataKey="status"
                  tickLine={false}
                  axisLine={{ stroke: "#e7e5e4" }}
                  tick={{ fontSize: 11, fill: "#78716c", fontWeight: 500 }}
                  interval={0}
                />
                <YAxis
                  tickLine={false}
                  axisLine={{ stroke: "#e7e5e4" }}
                  tick={{ fontSize: 11, fill: "#78716c" }}
                  allowDecimals={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const d = payload[0].payload;
                      return (
                        <div className="bg-white px-3 py-2 rounded-xl border border-stone-200 shadow-md text-xs">
                          <p className="font-semibold text-stone-900">{d.status}</p>
                          <p className="font-mono text-stone-600">{d.count} mentors</p>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={42}>
                  {capacityDistribution.map((entry, index) => (
                    <Cell key={`cell-cap-${index}`} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* =====================================================================
          4. CAPACITY CEILING & RECENT AUDIT LOGS
      ====================================================================== */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Saturated Mentors Warning Card */}
        <div className="bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-stone-900">At-Capacity Mentors</h3>
              <p className="text-[11px] text-stone-500">Mentors at maximum mentee ceiling</p>
            </div>
            <Link
              href="/officer/capacity"
              className="text-xs font-semibold text-primary-600 hover:underline shrink-0"
            >
              Manage &rarr;
            </Link>
          </div>

          {saturatedMentors.length === 0 ? (
            <p className="text-xs text-stone-500 py-3 px-3 rounded-xl bg-stone-50 border border-stone-200/60">
              No mentors are currently at maximum capacity.
            </p>
          ) : (
            <div className="space-y-2">
              {saturatedMentors.slice(0, 4).map((m) => (
                <div
                  key={m.id}
                  className="px-3 py-2.5 rounded-xl border border-stone-200/70 bg-stone-50/70 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-stone-900 truncate">{m.name}</p>
                    <p className="text-[11px] text-stone-500 tabular-nums">
                      {m.activeMentees}/{m.maxMentees} mentees
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800 border border-rose-200/60 shrink-0">
                    Full
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Live Audit Log Stream */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-stone-900">Recent Audit Log</h3>
              <p className="text-[11px] text-stone-500">
                Latest governance and credential verification events
              </p>
            </div>
            <Link
              href="/officer/reports"
              className="text-xs font-semibold text-primary-600 hover:underline shrink-0"
            >
              Full trail &rarr;
            </Link>
          </div>

          {auditLogs.length === 0 ? (
            <p className="text-xs text-stone-500 py-3 px-3 rounded-xl bg-stone-50 border border-stone-200/60">
              No audit events recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-stone-100">
              {auditLogs.slice(0, 4).map((log) => {
                const isVerified = log.action === "ALUMNI_VERIFIED";
                const isRejected = log.action === "ALUMNI_REJECTED";
                const isTermination = log.action.includes("TERMINATED");
                const details = log.details as Record<string, unknown> | undefined;

                return (
                  <div
                    key={log.id}
                    className={`py-2.5 px-2 rounded-lg transition-colors space-y-0.5 ${
                      isTermination || isRejected
                        ? "bg-rose-50/20"
                        : isVerified
                        ? "bg-emerald-50/15"
                        : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span
                          className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
                            isVerified
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : isTermination || isRejected
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-stone-100 text-stone-800 border-stone-200/70"
                          }`}
                        >
                          {log.action}
                        </span>
                        <span className="text-stone-600 font-medium truncate">{log.resource}</span>
                        <span className="text-stone-400 text-[11px]">by {log.actorRole}</span>
                      </div>

                      <div className="flex items-center gap-1 text-stone-400 text-[11px] font-mono shrink-0">
                        <Clock className="w-3 h-3 text-stone-400" />
                        <span>{formatAuditTime(log.timestamp)}</span>
                      </div>
                    </div>

                    {isTermination && details?.reason ? (
                      <p className="text-[11px] text-rose-900/90 pl-0.5 italic">
                        &ldquo;{String(details.reason)}&rdquo;{" "}
                        <span className="text-stone-500 not-italic text-[10px]">
                          ({String(details.studentName || "Student")} &amp;{" "}
                          {String(details.mentorName || "Mentor")})
                        </span>
                      </p>
                    ) : log.action.startsWith("ALUMNI_") && details ? (
                      <p className="text-[11px] text-stone-600 pl-0.5 flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-stone-900">
                          {String(details.alumnusName || "Alumnus")}
                        </span>
                        <span className="text-stone-300">&bull;</span>
                        <span
                          className={
                            isVerified
                              ? "text-emerald-700 font-semibold capitalize"
                              : "text-rose-700 font-semibold capitalize"
                          }
                        >
                          {String(details.decision || (isVerified ? "Verified" : "Rejected"))}
                        </span>
                        {details.decidedBy ? (
                          <>
                            <span className="text-stone-300">&bull;</span>
                            <span className="text-stone-500">by {String(details.decidedBy)}</span>
                          </>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <ParticipantProfileModal
        target={selectedParticipant}
        onClose={() => setSelectedParticipant(null)}
      />
    </div>
  );
}
