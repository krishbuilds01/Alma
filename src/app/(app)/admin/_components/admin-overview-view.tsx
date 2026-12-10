"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Activity,
  Cpu,
  KeyRound,
  RefreshCw,
  Server,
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
  adminSummary: {
    total: number;
    active: number;
    twoFactorEnabled: number;
    suspended: number;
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
  adminSummary,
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
      <section className="flex flex-col gap-4 rounded-2xl border border-[#eee7e0] bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#57505f]">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#fff7ed] px-2 py-0.5 font-medium text-[#d96b0b]">
              Lovely Professional University
            </span>
            <span className="font-mono text-[#57505f]">INST-001</span>
          </div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-[#2d2038] sm:text-3xl">
            System Administration
          </h1>
          <p className="max-w-2xl text-sm text-[#57505f]">
            Monitor infrastructure connectivity, control institutional officer access, and review
            platform security activity. Student and mentor analytics remain in the Officer portal.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3.5 py-2 text-sm font-medium text-[#2d2038] transition-colors hover:border-[#fed7aa] hover:bg-[#fff7ed] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh telemetry</span>
          </button>
          <Link
            href="/admin/admins"
            className="inline-flex items-center gap-2 rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3.5 py-2 text-sm font-medium text-[#2d2038] transition-colors hover:border-[#fed7aa] hover:bg-[#fff7ed]"
          >
            <ShieldCheck className="h-4 w-4 text-[#d96b0b]" />
            <span>Create admin</span>
          </Link>
          <Link
            href="/admin/officers"
            className="inline-flex items-center gap-2 rounded-xl bg-[#2d2038] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#4c2a54]"
          >
            <UserPlus className="h-4 w-4 text-[#fb923c]" />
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

      {/* Officer, Admin & Infrastructure Summary Bar */}
      <section className="grid grid-cols-2 divide-y divide-[#eee7e0] rounded-2xl border border-[#eee7e0] bg-white lg:grid-cols-5 lg:divide-x lg:divide-y-0">
        <Link href="/admin/admins" className="p-5 transition-colors hover:bg-[#fffcf8]">
          <p className="text-xs font-medium text-[#57505f]">Administrators</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#2d2038]">
            {adminSummary.active}
            <span className="ml-1 text-xs font-normal text-[#57505f]">
              / {adminSummary.total}
            </span>
          </p>
          <p className="mt-1 text-xs text-[#57505f]">
            {adminSummary.twoFactorEnabled} with TOTP 2FA
          </p>
        </Link>
        <div className="p-5">
          <p className="text-xs font-medium text-[#57505f]">Total officers</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#2d2038]">
            {officerSummary.total}
          </p>
          <p className="mt-1 text-xs text-[#57505f]">Across all university portals</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#57505f]">Active officers</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700">
            {officerSummary.active}
          </p>
          <p className="mt-1 text-xs text-[#57505f]">Cleared for portal access</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#57505f]">First-login password pending</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#d96b0b]">
            {officerSummary.pendingPasswordSetup}
          </p>
          <p className="mt-1 text-xs text-[#57505f]">Awaiting initial password reset</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-[#57505f]">Suspended / Services OK</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold text-rose-700">
              {officerSummary.suspended}
            </span>
            <span className="text-xs text-[#57505f]">suspended</span>
            <span className="text-stone-300">/</span>
            <span className="font-mono text-base font-semibold text-[#2d2038]">
              {healthyCount}/{services.length}
            </span>
            <span className="text-xs text-[#57505f]">services ok</span>
          </div>
          <p className="mt-1 text-xs text-[#57505f]">
            {degradedOrDownCount > 0
              ? `${degradedOrDownCount} dependency attention needed`
              : "All core checks responsive"}
          </p>
        </div>
      </section>

      {/* Main Split: Live Service Probes + Runtime Snapshot */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Service Probes */}
        <section className="rounded-2xl border border-[#eee7e0] bg-white lg:col-span-2">
          <div className="flex items-center justify-between border-b border-[#eee7e0] px-6 py-4">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[#d96b0b]" />
              <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                Infrastructure dependencies
              </h2>
            </div>
            <span className="text-xs text-[#57505f]">Live server-side probes</span>
          </div>

          <div className="divide-y divide-[#eee7e0]">
            {services.map((service) => {
              const badge = getServiceBadge(service.status);
              return (
                <div
                  key={service.key}
                  className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2.5">
                      <span className={`h-2 w-2 rounded-full ${badge.dot}`} />
                      <p className="text-sm font-semibold text-[#2d2038]">{service.label}</p>
                    </div>
                    <p className="truncate text-xs text-[#57505f]">{service.detail}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 self-start sm:self-center">
                    {typeof service.latencyMs === "number" && (
                      <span className="font-mono text-xs text-[#57505f]">
                        {service.latencyMs} ms
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.pill}`}
                    >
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
          <div className="rounded-2xl border border-[#eee7e0] bg-white p-6">
            <div className="mb-4 flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#d96b0b]" />
              <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                Node.js process runtime
              </h2>
            </div>
            <dl className="space-y-3 text-sm">
              <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
                <dt className="text-[#57505f]">Runtime version</dt>
                <dd className="font-mono font-medium text-[#2d2038]">{runtime.nodeVersion}</dd>
              </div>
              <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
                <dt className="text-[#57505f]">Process uptime</dt>
                <dd className="font-mono font-medium text-[#2d2038]">
                  {formatUptime(runtime.uptimeSeconds)}
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
                <dt className="text-[#57505f]">Resident memory (RSS)</dt>
                <dd className="font-mono font-medium text-[#2d2038]">{runtime.rssMb} MB</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-[#57505f]">V8 heap used</dt>
                <dd className="font-mono font-medium text-[#2d2038]">{runtime.heapUsedMb} MB</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-2xl border border-[#eee7e0] bg-white p-6">
            <div className="mb-3 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#d96b0b]" />
              <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                Administrator posture
              </h2>
            </div>
            <p className="text-xs text-[#57505f]">
              Signed in as <span className="font-medium text-[#2d2038]">{admin.email}</span>.
            </p>
            <div className="mt-4 flex items-center justify-between rounded-xl bg-[#fffcf8] px-3.5 py-2.5 border border-[#eee7e0]">
              <span className="text-xs font-medium text-[#2d2038]">2FA Method</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  admin.twoFactorEnabled
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-800"
                }`}
              >
                {admin.twoFactorEnabled ? "Authenticator App (TOTP)" : "Resend Email OTP"}
              </span>
            </div>
            <Link
              href="/admin/security"
              className="mt-4 inline-flex w-full items-center justify-center rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3.5 py-2 text-xs font-medium text-[#2d2038] hover:border-[#fed7aa] hover:bg-[#fff7ed]"
            >
              Manage security & 2FA
            </Link>
          </div>
        </section>
      </div>

      {/* Recent System Events */}
      <section className="rounded-2xl border border-[#eee7e0] bg-white">
        <div className="flex items-center justify-between border-b border-[#eee7e0] px-6 py-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#d96b0b]" />
            <h2 className="font-heading text-base font-semibold text-[#2d2038]">
              Recent system events
            </h2>
          </div>
          <span className="text-xs text-[#57505f]">Latest 12 operational records</span>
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
