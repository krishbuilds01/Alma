"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  Gauge,
  Play,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  deleteLoadTestRun,
  getAdminPerformanceData,
  saveUiSanityProbeReport,
  type AdminPerformanceData,
  type SerializedLoadTestRun,
} from "@/actions/admin-performance";

interface AdminPerformanceViewProps {
  initialData: AdminPerformanceData;
}

const SANITY_PROBE_ROUTES = [
  "/api/admin/health",
  "/api/v1/me",
  "/login",
  "/discover",
] as const;

const SANITY_TOTAL_REQUESTS = 20;
const SANITY_CONCURRENCY = 4;

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdminPerformanceView({ initialData }: AdminPerformanceViewProps) {
  const router = useRouter();
  const [data, setData] = useState<AdminPerformanceData>(initialData);
  const [windowHours, setWindowHours] = useState<1 | 24 | 168>(initialData.windowHours);
  const [loadingWindow, setLoadingWindow] = useState(false);

  // Sanity probe execution state
  const [runningProbe, setRunningProbe] = useState(false);
  const [probeCompleted, setProbeCompleted] = useState(0);
  const [latestProbeRun, setLatestProbeRun] = useState<SerializedLoadTestRun | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [copiedCli, setCopiedCli] = useState(false);
  const [chartMounted, setChartMounted] = useState(false);
  const [deletingRunId, setDeletingRunId] = useState<string | null>(null);

  useEffect(() => {
    setChartMounted(true);
  }, []);

  const cliCommand =
    "pnpm loadtest -- --url http://localhost:3000 --requests 200 --concurrency 20 --label \"Local Pre-Deploy Benchmark\"";

  async function switchWindow(nextWindow: 1 | 24 | 168) {
    if (loadingWindow) return;
    setWindowHours(nextWindow);
    setLoadingWindow(true);
    try {
      const res = await getAdminPerformanceData(nextWindow);
      if (res.success) {
        setData(res.data);
      } else {
        setNotice({ type: "err", text: res.error });
      }
    } finally {
      setLoadingWindow(false);
    }
  }

  async function handleRunSanityProbe() {
    if (runningProbe) return;
    setRunningProbe(true);
    setProbeCompleted(0);
    setNotice(null);

    try {
      const samples: Array<{ route: string; statusCode: number; durationMs: number }> = [];
      let nextIdx = 0;
      const suiteStarted = performance.now();

      async function worker() {
        while (true) {
          const i = nextIdx++;
          if (i >= SANITY_TOTAL_REQUESTS) break;
          const route = SANITY_PROBE_ROUTES[i % SANITY_PROBE_ROUTES.length];
          const reqStart = performance.now();
          let statusCode = 0;

          try {
            const res = await fetch(route, {
              method: "GET",
              cache: "no-store",
              credentials: "same-origin",
              redirect: "manual",
            });
            statusCode = res.status;
            await res.arrayBuffer().catch(() => {});
          } catch {
            statusCode = 0;
          }

          samples.push({
            route,
            statusCode,
            durationMs: Math.round((performance.now() - reqStart) * 100) / 100,
          });
          setProbeCompleted((prev) => prev + 1);
        }
      }

      await Promise.all(Array.from({ length: SANITY_CONCURRENCY }, () => worker()));
      const durationTotalMs = Math.max(1, performance.now() - suiteStarted);

      const saved = await saveUiSanityProbeReport({
        label: "In-UI Sanity Probe (20 Requests)",
        targetBaseUrl: window.location.origin,
        concurrency: SANITY_CONCURRENCY,
        durationTotalMs,
        samples,
      });

      if (!saved.success || !saved.run) {
        setNotice({ type: "err", text: saved.error || "Unable to save sanity probe report." });
        return;
      }

      setLatestProbeRun(saved.run);
      setData((prev) => ({
        ...prev,
        recentRuns: [saved.run!, ...prev.recentRuns],
      }));
      setNotice({
        type: "ok",
        text: `20-request sanity probe finished: p50=${saved.run.p50Ms}ms, p95=${saved.run.p95Ms}ms, p99=${saved.run.p99Ms}ms.`,
      });
      router.refresh();
    } catch {
      setNotice({ type: "err", text: "Unexpected error during browser sanity probe." });
    } finally {
      setRunningProbe(false);
    }
  }

  async function handleCopyCli() {
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopiedCli(true);
      window.setTimeout(() => setCopiedCli(false), 1800);
    } catch {
      setNotice({ type: "err", text: "Copy the command manually from the snippet block." });
    }
  }

  async function handleDeleteRun(runId: string) {
    if (deletingRunId) return;
    setDeletingRunId(runId);
    try {
      const res = await deleteLoadTestRun(runId);
      if (!res.success) {
        setNotice({ type: "err", text: res.error || "Unable to delete report." });
        return;
      }
      setData((prev) => ({
        ...prev,
        recentRuns: prev.recentRuns.filter((r) => r.id !== runId),
      }));
      router.refresh();
    } finally {
      setDeletingRunId(null);
    }
  }

  const chartData = data.perRoute.map((r) => ({
    name: r.route.replace("/api/", "/"),
    p50: r.p50Ms,
    p95: r.p95Ms,
    p99: r.p99Ms,
  }));

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#eee7e0] bg-white p-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-[#2d2038]">
            Latency Percentiles & Load Testing
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#57505f]">
            Passive route-level <span className="font-mono text-[#2d2038]">p50 / p95 / p99</span>{" "}
            telemetry captured from real API traffic, paired with a safe 20-request browser sanity
            probe and CLI benchmark history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-1 text-xs">
            {(
              [
                { hrs: 1, label: "1h" },
                { hrs: 24, label: "24h" },
                { hrs: 168, label: "7d" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.hrs}
                type="button"
                disabled={loadingWindow}
                onClick={() => switchWindow(opt.hrs)}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  windowHours === opt.hrs
                    ? "bg-[#2d2038] text-white"
                    : "text-[#57505f] hover:text-[#2d2038]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={runningProbe}
            onClick={handleRunSanityProbe}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2d2038] px-4 py-2 text-sm font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60"
          >
            <Play className="h-4 w-4 text-[#fb923c]" />
            <span>
              {runningProbe
                ? `Probing (${probeCompleted}/${SANITY_TOTAL_REQUESTS})...`
                : "Run 20-req sanity probe"}
            </span>
          </button>
        </div>
      </section>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            notice.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice.text}</span>
        </div>
      )}

      {/* Percentile KPI Bar */}
      <section className="grid grid-cols-2 divide-y divide-[#eee7e0] rounded-2xl border border-[#eee7e0] bg-white sm:grid-cols-5 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <p className="text-xs text-[#57505f]">Tracked requests</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#2d2038]">
            {data.overall.sampleCount.toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-[#57505f]">Window: last {windowHours}h</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#57505f]">p50 (Median)</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#2d2038]">
            {data.overall.p50Ms} <span className="text-xs font-normal text-[#57505f]">ms</span>
          </p>
          <p className="mt-1 text-[11px] text-[#57505f]">Avg: {data.overall.avgMs} ms</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#57505f]">p95 Latency</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#d96b0b]">
            {data.overall.p95Ms} <span className="text-xs font-normal text-[#57505f]">ms</span>
          </p>
          <p className="mt-1 text-[11px] text-[#57505f]">95th percentile</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#57505f]">p99 Tail Latency</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#4c2a54]">
            {data.overall.p99Ms} <span className="text-xs font-normal text-[#57505f]">ms</span>
          </p>
          <p className="mt-1 text-[11px] text-[#57505f]">Worst 1% tail</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#57505f]">5xx Error Rate</p>
          <p
            className={`mt-1 font-mono text-2xl font-semibold ${
              data.overall.errorRatePct > 1 ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {data.overall.errorRatePct}%
          </p>
          <p className="mt-1 text-[11px] text-[#57505f]">
            {data.overall.errorCount} server errors
          </p>
        </div>
      </section>

      {/* Chart + CLI Instructions Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-[#eee7e0] bg-white p-6 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-[#d96b0b]" />
              <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                Passive Route Percentiles (ms)
              </h2>
            </div>
            <span className="text-xs text-[#57505f]">Lower is faster</span>
          </div>

          {!chartMounted ? (
            <div className="flex h-64 items-center justify-center text-xs text-[#57505f]">
              Preparing latency chart...
            </div>
          ) : chartData.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center text-center text-xs text-[#57505f]">
              <Activity className="mb-2 h-6 w-6 text-[#d96b0b]" />
              <p className="font-medium text-[#2d2038]">No passive API samples recorded yet</p>
              <p className="mt-1 max-w-sm">
                Click &ldquo;Run 20-req sanity probe&rdquo; above or use core endpoints like{" "}
                <code className="font-mono">/api/v1/me</code> and{" "}
                <code className="font-mono">/api/admin/health</code> to populate live percentiles.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eee7e0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#57505f" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#57505f" }} unit="ms" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#ffffff",
                      borderColor: "#eee7e0",
                      borderRadius: "12px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar dataKey="p50" name="p50 (ms)" fill="#f97316" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="p95" name="p95 (ms)" fill="#4c2a54" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="p99" name="p99 (ms)" fill="#2d2038" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="space-y-4 rounded-2xl border border-[#eee7e0] bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[#d96b0b]" />
            <h2 className="font-heading text-base font-semibold text-[#2d2038]">
              External CLI Load Runner
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-[#57505f]">
            Heavy concurrency tests should run outside the web process against staging or Render
            production URLs so benchmark load doesn&apos;t contend with UI threads. Reports push
            directly into MongoDB and appear below automatically.
          </p>

          <div className="rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-3">
            <code className="block break-all font-mono text-[11px] text-[#2d2038]">
              {cliCommand}
            </code>
            <button
              type="button"
              onClick={handleCopyCli}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#eee7e0] bg-white px-2.5 py-1 text-xs font-medium text-[#2d2038] hover:bg-[#fff7ed]"
            >
              {copiedCli ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Copied command</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy CLI command</span>
                </>
              )}
            </button>
          </div>

          {latestProbeRun && (
            <div className="rounded-xl border border-[#fed7aa] bg-[#fff7ed] p-3.5 text-xs">
              <p className="font-semibold text-[#2d2038]">Latest Sanity Probe Result</p>
              <p className="mt-1 font-mono text-[#d96b0b]">
                p50={latestProbeRun.p50Ms}ms · p95={latestProbeRun.p95Ms}ms · p99=
                {latestProbeRun.p99Ms}ms ({latestProbeRun.rps} req/s)
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Per-route passive breakdown */}
      {data.perRoute.length > 0 && (
        <section className="rounded-2xl border border-[#eee7e0] bg-white">
          <div className="border-b border-[#eee7e0] px-6 py-4">
            <h2 className="font-heading text-base font-semibold text-[#2d2038]">
              Per-Route Latency Breakdown
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-[#eee7e0] bg-[#fffcf8] font-medium text-[#57505f]">
                <tr>
                  <th className="px-6 py-3">Method & Route</th>
                  <th className="px-4 py-3 text-right">Requests</th>
                  <th className="px-4 py-3 text-right">Avg (ms)</th>
                  <th className="px-4 py-3 text-right">p50 (ms)</th>
                  <th className="px-4 py-3 text-right">p95 (ms)</th>
                  <th className="px-4 py-3 text-right">p99 (ms)</th>
                  <th className="px-6 py-3 text-right">5xx %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eee7e0]">
                {data.perRoute.map((row) => (
                  <tr key={`${row.method}:${row.route}`} className="hover:bg-[#fffcf8]/70">
                    <td className="px-6 py-3 font-mono font-semibold text-[#2d2038]">
                      <span className="mr-2 rounded bg-[#fff7ed] px-1.5 py-0.5 text-[10px] text-[#d96b0b]">
                        {row.method}
                      </span>
                      {row.route}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#2d2038]">
                      {row.requests}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#57505f]">{row.avgMs}</td>
                    <td className="px-4 py-3 text-right font-mono text-[#2d2038]">{row.p50Ms}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-[#d96b0b]">
                      {row.p95Ms}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-[#4c2a54]">
                      {row.p99Ms}
                    </td>
                    <td className="px-6 py-3 text-right font-mono text-[#57505f]">
                      {row.errorRatePct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Saved Benchmark Runs Table */}
      <section className="rounded-2xl border border-[#eee7e0] bg-white">
        <div className="flex items-center justify-between border-b border-[#eee7e0] px-6 py-4">
          <h2 className="font-heading text-base font-semibold text-[#2d2038]">
            Saved Load Test & Sanity Reports ({data.recentRuns.length})
          </h2>
          <span className="text-xs text-[#57505f]">From CLI & Browser probes</span>
        </div>

        {data.recentRuns.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-[#57505f]">
            No saved benchmark reports yet. Run a 20-request sanity probe above or execute{" "}
            <code className="font-mono text-[#2d2038]">pnpm loadtest</code> from your terminal.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-[#eee7e0] bg-[#fffcf8] font-medium text-[#57505f]">
                <tr>
                  <th className="px-6 py-3">Date</th>
                  <th className="px-3 py-3">Benchmark</th>
                  <th className="px-3 py-3">Load</th>
                  <th className="px-3 py-3 text-right">RPS</th>
                  <th className="px-3 py-3 text-right">p50</th>
                  <th className="px-3 py-3 text-right">p95</th>
                  <th className="px-3 py-3 text-right">p99</th>
                  <th className="px-3 py-3 text-right">Errors</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eee7e0]">
                {data.recentRuns.map((run) => (
                  <tr key={run.id} className="hover:bg-[#fffcf8]/70">
                    <td className="whitespace-nowrap px-6 py-3 font-mono text-[#57505f]">
                      {formatDateTime(run.createdAt)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                            run.source === "ui_sanity"
                              ? "bg-[#fff7ed] text-[#d96b0b]"
                              : "bg-[#2d2038] text-white"
                          }`}
                        >
                          {run.source === "ui_sanity" ? "UI Probe" : "CLI"}
                        </span>
                        <span className="font-semibold text-[#2d2038]">{run.label}</span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-[#57505f]">
                        {run.targetBaseUrl}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[#2d2038]">
                      {run.totalRequests} req @ c={run.concurrency}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-[#2d2038]">
                      {run.rps}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-[#2d2038]">
                      {run.p50Ms} ms
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold text-[#d96b0b]">
                      {run.p95Ms} ms
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold text-[#4c2a54]">
                      {run.p99Ms} ms
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-[#57505f]">
                      {run.errorCount} ({run.errorRatePct}%)
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-right">
                      <button
                        type="button"
                        disabled={deletingRunId === run.id}
                        onClick={() => handleDeleteRun(run.id)}
                        title="Delete report"
                        className="inline-flex rounded-lg border border-[#eee7e0] p-1.5 text-[#57505f] hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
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
