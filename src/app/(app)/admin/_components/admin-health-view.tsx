"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  RefreshCw,
  Server,
} from "lucide-react";
import type { AdminHealthSnapshot, HealthProbeState } from "@/lib/admin-health";

interface AdminHealthViewProps {
  initialSnapshot: AdminHealthSnapshot;
}

function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${totalSeconds % 60}s`;
}

function getStatusPill(status: HealthProbeState) {
  switch (status) {
    case "healthy":
      return {
        label: "Healthy",
        dot: "bg-emerald-500",
        cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
      };
    case "degraded":
      return {
        label: "Degraded",
        dot: "bg-amber-500",
        cls: "border-amber-200 bg-amber-50 text-amber-800",
      };
    case "down":
      return {
        label: "Down",
        dot: "bg-rose-500",
        cls: "border-rose-200 bg-rose-50 text-rose-700",
      };
    default:
      return {
        label: "Unconfigured",
        dot: "bg-stone-400",
        cls: "border-stone-200 bg-stone-100 text-stone-600",
      };
  }
}

export function AdminHealthView({ initialSnapshot }: AdminHealthViewProps) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<AdminHealthSnapshot>(initialSnapshot);
  const [probing, setProbing] = useState(false);
  const [probeLatencyMs, setProbeLatencyMs] = useState<number | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  async function handleRunLiveProbe() {
    if (probing) return;
    setProbing(true);
    setProbeError(null);
    const start = performance.now();

    try {
      const res = await fetch("/api/admin/health", { cache: "no-store" });
      const elapsed = Math.round(performance.now() - start);
      setProbeLatencyMs(elapsed);

      if (!res.ok && res.status !== 503) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        setProbeError(errPayload.error || `Endpoint returned HTTP ${res.status}`);
        return;
      }

      const fresh = (await res.json()) as AdminHealthSnapshot;
      setSnapshot(fresh);
      router.refresh();
    } catch {
      setProbeError("Network error querying /api/admin/health.");
    } finally {
      setProbing(false);
    }
  }

  const overallColor =
    snapshot.overallStatus === "healthy"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : snapshot.overallStatus === "degraded"
      ? "border-amber-200 bg-amber-50 text-amber-800"
      : "border-rose-200 bg-rose-50 text-rose-800";

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-2xl border border-[#eee7e0] bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-heading text-2xl font-semibold tracking-tight text-[#2d2038]">
              System Health & Infrastructure
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${overallColor}`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {snapshot.overallStatus}
            </span>
          </div>
          <p className="text-sm text-[#57505f]">
            Live server-side dependency diagnostics via{" "}
            <code className="rounded bg-[#fff7ed] px-1.5 py-0.5 font-mono text-xs text-[#d96b0b]">
              GET /api/admin/health
            </code>
            . Checked at {new Date(snapshot.checkedAt).toLocaleTimeString("en-IN")}.
            {probeLatencyMs !== null && (
              <span className="ml-2 font-mono text-xs text-[#2d2038]">
                ({probeLatencyMs} ms round-trip)
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRunLiveProbe}
          disabled={probing}
          className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl bg-[#2d2038] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60 sm:self-center"
        >
          <RefreshCw className={`h-4 w-4 text-[#fb923c] ${probing ? "animate-spin" : ""}`} />
          <span>{probing ? "Probing API..." : "Run live /api/admin/health check"}</span>
        </button>
      </section>

      {probeError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {probeError}
        </div>
      )}

      {/* Service Matrix */}
      <section className="rounded-2xl border border-[#eee7e0] bg-white">
        <div className="flex items-center justify-between border-b border-[#eee7e0] px-6 py-4">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[#d96b0b]" />
            <h2 className="font-heading text-base font-semibold text-[#2d2038]">
              External & Backing Services
            </h2>
          </div>
          <span className="text-xs text-[#57505f]">{snapshot.services.length} probes</span>
        </div>

        <div className="divide-y divide-[#eee7e0]">
          {snapshot.services.map((svc) => {
            const pill = getStatusPill(svc.status);
            return (
              <div
                key={svc.key}
                className="flex flex-col gap-2 px-6 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2.5">
                    <span className={`h-2.5 w-2.5 rounded-full ${pill.dot}`} />
                    <p className="text-sm font-semibold text-[#2d2038]">{svc.label}</p>
                  </div>
                  <p className="text-xs text-[#57505f]">{svc.detail}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3 self-start sm:self-center">
                  {typeof svc.latencyMs === "number" && (
                    <span className="font-mono text-xs font-medium text-[#2d2038]">
                      {svc.latencyMs} ms
                    </span>
                  )}
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${pill.cls}`}
                  >
                    {pill.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Database Stats + Render/Node Runtime */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#eee7e0] bg-white p-6">
          <div className="mb-4 flex items-center gap-2">
            <Database className="h-4 w-4 text-[#d96b0b]" />
            <h2 className="font-heading text-base font-semibold text-[#2d2038]">
              MongoDB Atlas Storage Footprint
            </h2>
          </div>
          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
              <dt className="text-[#57505f]">Database name</dt>
              <dd className="font-mono font-medium text-[#2d2038]">
                {snapshot.databaseStats.dbName}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
              <dt className="text-[#57505f]">Collections / Documents</dt>
              <dd className="font-mono font-medium text-[#2d2038]">
                {snapshot.databaseStats.collections} collections ·{" "}
                {snapshot.databaseStats.objects.toLocaleString()} docs
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
              <dt className="text-[#57505f]">Logical data size</dt>
              <dd className="font-mono font-medium text-[#2d2038]">
                {snapshot.databaseStats.dataSizeMb} MB
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
              <dt className="text-[#57505f]">Allocated storage + indexes</dt>
              <dd className="font-mono font-medium text-[#2d2038]">
                {snapshot.databaseStats.storageSizeMb} MB + {snapshot.databaseStats.indexSizeMb} MB
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="font-medium text-[#2d2038]">Combined physical footprint</dt>
              <dd className="font-mono font-semibold text-[#d96b0b]">
                {snapshot.databaseStats.totalSizeMb} MB
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-[#eee7e0] bg-white p-6">
          <div className="mb-4 flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#d96b0b]" />
            <h2 className="font-heading text-base font-semibold text-[#2d2038]">
              Render & Node.js Runtime
            </h2>
          </div>
          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
              <dt className="text-[#57505f]">Node.js / Platform</dt>
              <dd className="font-mono font-medium text-[#2d2038]">
                {snapshot.runtime.nodeVersion} · {snapshot.runtime.platform}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
              <dt className="text-[#57505f]">Uptime & vCPUs</dt>
              <dd className="font-mono font-medium text-[#2d2038]">
                {formatUptime(snapshot.runtime.uptimeSeconds)} · {snapshot.runtime.cpuCount} cores
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
              <dt className="text-[#57505f]">Memory (RSS / Heap Used)</dt>
              <dd className="font-mono font-medium text-[#2d2038]">
                {snapshot.runtime.rssMb} MB RSS · {snapshot.runtime.heapUsedMb}/
                {snapshot.runtime.heapTotalMb} MB heap
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-[#eee7e0] pb-2.5">
              <dt className="text-[#57505f]">Render service</dt>
              <dd className="font-mono text-xs text-[#2d2038]">
                {snapshot.runtime.renderServiceName || "Local / non-Render environment"}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="flex items-center gap-1.5 text-[#57505f]">
                <Activity className="h-3.5 w-3.5" />
                <span>Deployed commit</span>
              </dt>
              <dd className="font-mono text-xs text-[#2d2038]">
                {snapshot.runtime.renderGitCommit
                  ? snapshot.runtime.renderGitCommit.slice(0, 10)
                  : "Local build"}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
