"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import type { AdminSystemLogItem, ServiceProbeStatus } from "@/actions/admin";

interface AdminOverviewViewProps {
  admin: {
    name: string;
    email: string;
    twoFactorEnabled: boolean;
  };
  officerSummary: {
    total: number;
    active: number;
    suspended: number;
    pendingPasswordSetup: number;
  };
  services: ServiceProbeStatus[];
  runtime: {
    nodeVersion: string;
    uptimeSeconds: number;
    rssMb: number;
    heapUsedMb: number;
  };
  recentLogs: AdminSystemLogItem[];
}

function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${totalSeconds % 60}s`;
}

function formatTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getServiceBadge(status: ServiceProbeStatus["status"]) {
  switch (status) {
    case "healthy":
      return {
        label: "Healthy",
        dot: "bg-emerald-500",
        pill: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    case "degraded":
      return {
        label: "Degraded",
        dot: "bg-amber-500",
        pill: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "down":
      return {
        label: "Down",
        dot: "bg-rose-500",
        pill: "bg-rose-50 text-rose-700 border-rose-200",
      };
    default:
      return {
        label: "Unconfigured",
        dot: "bg-stone-400",
        pill: "bg-stone-100 text-stone-600 border-stone-200",
      };
  }
}

function getLogLevelStyle(level: string): string {
  switch (level.toLowerCase()) {
    case "error":
    case "critical":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "warn":
      return "bg-amber-50 text-amber-800 border-amber-200";
    default:
      return "bg-stone-100 text-[#2d2038] border-[#eee7e0]";
  }
}

export function AdminOverviewView({
  admin,
  officerSummary,
  services,
  runtime,
  recentLogs,
}: AdminOverviewViewProps) {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  const healthyCount = services.filter((s) => s.status === "healthy").length;
  const degradedOrDownCount = services.filter(
    (s) => s.status === "down" || s.status === "degraded"
  ).length;

  function handleRefresh() {
    setRefreshing(true);
    router.refresh();
    window.setTimeout(() => setRefreshing(false), 500);
  }

  return (
    <div className="space-y-6">
      {/* Operational Header */}
      <section className="flex flex-col gap-4 border-b border-[#E6DDD0] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium text-primary-700">
            Lovely Professional University · INST-001
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.025em] text-deep">
            System Administration
          </h1>
          <p className="max-w-2xl text-sm text-body">
            Monitor infrastructure connectivity, control institutional officer access, and review platform security activity.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-full border border-[#E6DDD0] bg-white px-4 py-2 text-xs font-medium text-deep transition-colors hover:border-deep/35 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh telemetry</span>
          </button>
          <Link
            href="/admin/security"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E6DDD0] bg-white px-4 py-2 text-xs font-medium text-deep transition-colors hover:border-deep/35"
          >
            <span>Security</span>
          </Link>
          <Link
            href="/admin/officers"
            className="inline-flex items-center gap-2 rounded-full bg-primary-600 px-5 py-2 text-xs font-medium text-white transition-colors hover:bg-primary-700"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Provision officer</span>
          </Link>
        </div>
      </section>

      {/* Admin 2FA Recommendation Banner */}
      {!admin.twoFactorEnabled && (
        <section className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div className="text-sm">
              <p className="font-semibold text-[#2d2038]">
                Email 2FA fallback is currently protecting your administrator login
              </p>
              <p className="text-[#57505f]">
                Enroll a hardware or mobile authenticator app (TOTP) for faster, offline-resilient
                two-factor verification.
              </p>
            </div>
          </div>
          <Link
            href="/admin/security"
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg bg-[#2d2038] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#4c2a54] sm:self-center"
          >
            <KeyRound className="h-3.5 w-3.5 text-[#fb923c]" />
            <span>Set up authenticator</span>
          </Link>
        </section>
      )}

      {/* Officer Access & Infrastructure Summary Bar */}
      <section className="grid grid-cols-2 divide-y divide-[#E6DDD0] rounded-2xl border border-[#E6DDD0] bg-white lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <Link href="/admin/officers" className="p-5 transition-colors hover:bg-[#FAF6F0]/60">
          <p className="text-xs font-medium text-muted">Total officers</p>
          <p className="mt-1 font-serif text-2xl sm:text-3xl font-medium text-deep tabular-nums">
            {officerSummary.total}
          </p>
          <p className="mt-1 text-xs text-body">Across all university portals</p>
        </Link>
        <Link href="/admin/officers" className="p-5 transition-colors hover:bg-[#FAF6F0]/60">
          <p className="text-xs font-medium text-muted">Active officers</p>
          <p className="mt-1 font-serif text-2xl sm:text-3xl font-medium text-deep tabular-nums">
            {officerSummary.active}
          </p>
          <p className="mt-1 text-xs text-body">Cleared for portal access</p>
        </Link>
        <Link href="/admin/officers" className="p-5 transition-colors hover:bg-[#FAF6F0]/60">
          <p className="text-xs font-medium text-muted">Password setup pending</p>
          <p className="mt-1 font-serif text-2xl sm:text-3xl font-medium text-primary-700 tabular-nums">
            {officerSummary.pendingPasswordSetup}
          </p>
          <p className="mt-1 text-xs text-body">Awaiting initial password reset</p>
        </Link>
        <Link href="/admin/health" className="p-5 transition-colors hover:bg-[#FAF6F0]/60">
          <p className="text-xs font-medium text-muted">Suspended / Services OK</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-serif text-2xl sm:text-3xl font-medium text-rose-700 tabular-nums">
              {officerSummary.suspended}
            </span>
            <span className="text-xs text-body">suspended</span>
            <span className="text-[#E6DDD0]">/</span>
            <span className="font-serif text-lg font-medium text-deep tabular-nums">
              {healthyCount}/{services.length}
            </span>
            <span className="text-xs text-body">ok</span>
          </div>
          <p className="mt-1 text-xs text-body">
            {degradedOrDownCount > 0
              ? `${degradedOrDownCount} dependency attention needed`
              : "All core checks responsive"}
          </p>
        </Link>
      </section>

      {/* Main Split: Live Service Probes + Runtime Snapshot */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Service Probes */}
        <section className="rounded-2xl border border-[#E6DDD0] bg-white lg:col-span-2">
          <div className="flex items-center justify-between border-b border-[#E6DDD0] px-6 py-4">
            <h2 className="font-serif text-lg font-medium text-deep">
              Infrastructure dependencies
            </h2>
            <Link
              href="/admin/health"
              className="text-xs font-medium text-primary-700 hover:text-deep"
            >
              Live diagnostics →
            </Link>
          </div>

          <div className="divide-y divide-[#EEE6DA]">
            {services.map((service) => {
              const badge = getServiceBadge(service.status);
              return (
                <div
                  key={service.key}
                  className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-deep">{service.label}</p>
                    <p className="truncate text-xs text-body">{service.detail}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 self-start sm:self-center">
                    {typeof service.latencyMs === "number" && (
                      <span className="font-mono text-xs text-muted tabular-nums">
                        {service.latencyMs} ms
                      </span>
                    )}
                    <span className="text-xs font-medium text-deep">
                      {badge.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Runtime & Admin Security Summary */}
        <section className="space-y-6">
          <div className="rounded-2xl border border-[#E6DDD0] bg-white p-6">
            <h2 className="mb-4 font-serif text-lg font-medium text-deep">
              Node.js process runtime
            </h2>
            <dl className="space-y-3 text-sm">
              <div className="flex items-center justify-between border-b border-[#EEE6DA] pb-2.5">
                <dt className="text-body">Runtime version</dt>
                <dd className="font-mono text-xs font-medium text-deep">{runtime.nodeVersion}</dd>
              </div>
              <div className="flex items-center justify-between border-b border-[#EEE6DA] pb-2.5">
                <dt className="text-body">Process uptime</dt>
                <dd className="font-mono text-xs font-medium text-deep tabular-nums">
                  {formatUptime(runtime.uptimeSeconds)}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-[#EEE6DA] pb-2.5">
                <dt className="text-body">Resident memory (RSS)</dt>
                <dd className="font-mono text-xs font-medium text-deep tabular-nums">{runtime.rssMb} MB</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-body">V8 heap used</dt>
                <dd className="font-mono text-xs font-medium text-deep tabular-nums">{runtime.heapUsedMb} MB</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-[#E6DDD0] bg-white p-6">
            <div className="mb-2 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary-700" />
              <h2 className="font-serif text-lg font-medium text-deep">
                Administrator posture
              </h2>
            </div>
            <p className="text-xs text-body">
              Signed in as <span className="font-medium text-deep">{admin.email}</span>.
            </p>
            <div className="mt-4 flex items-center justify-between rounded-xl bg-[#FCF9F4] px-3.5 py-2.5 border border-[#E6DDD0]">
              <span className="text-xs font-medium text-deep">2FA Method</span>
              <span className="text-xs font-medium text-primary-700">
                {admin.twoFactorEnabled ? "Authenticator App (TOTP)" : "Resend Email OTP"}
              </span>
            </div>
            <Link
              href="/admin/security"
              className="mt-4 inline-flex w-full items-center justify-center rounded-xl border border-[#E6DDD0] bg-[#FAF6F0]/60 px-3.5 py-2 text-xs font-medium text-deep hover:border-deep/35 transition-colors"
            >
              Manage security &amp; 2FA
            </Link>
          </div>
        </section>
      </div>

      {/* Recent System Events */}
      <section className="rounded-2xl border border-[#E6DDD0] bg-white">
        <div className="flex items-center justify-between border-b border-[#E6DDD0] px-6 py-4">
          <h2 className="font-serif text-lg font-medium text-deep">
            Recent system events
          </h2>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-muted sm:inline">
              Latest {recentLogs.length} records
            </span>
            <Link
              href="/admin/logs"
              className="text-xs font-medium text-primary-700 hover:text-deep"
            >
              View all logs →
            </Link>
          </div>
        </div>

        {recentLogs.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-[#57505f]">
            No system events recorded yet. Security actions, officer provisioning, and logins appear
            here automatically.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-[#eee7e0] bg-[#fffcf8] text-xs font-medium text-[#57505f]">
                <tr>
                  <th className="px-6 py-3">Timestamp</th>
                  <th className="px-4 py-3">Level</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Detail</th>
                  <th className="px-6 py-3">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eee7e0]">
                {recentLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#fffcf8]/70">
                    <td className="whitespace-nowrap px-6 py-3 font-mono text-xs text-[#57505f]">
                      {formatTimestamp(log.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium uppercase ${getLogLevelStyle(log.level)}`}
                      >
                        {log.level}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-medium text-[#2d2038]">
                      {log.action}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#2d2038]">{log.message}</td>
                    <td className="whitespace-nowrap px-6 py-3 text-xs text-[#57505f]">
                      {log.actorEmail || "system"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
