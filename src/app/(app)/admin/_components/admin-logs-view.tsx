"use client";

import { useState } from "react";
import { Activity, Database, Download, FileSpreadsheet, FileText, RefreshCw, RotateCcw, Search, Terminal } from "lucide-react";
import {
  getAdminLogsData,
  testGrafanaLokiAction,
  type CollectionMetricRow,
  type SerializedDbAuditRow,
  type SerializedSystemLogRow,
} from "@/actions/admin-telemetry";

interface AdminLogsViewProps {
  initialSystemLogs: SerializedSystemLogRow[];
  initialStats24h: {
    total: number;
    info: number;
    warn: number;
    error: number;
    critical: number;
  };
  initialAuditLogs: SerializedDbAuditRow[];
  initialCollections: CollectionMetricRow[];
  lokiConfigured?: boolean;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getLevelStyle(level: SerializedSystemLogRow["level"]) {
  if (level === "critical" || level === "error") {
    return "border-rose-200 bg-rose-50 text-rose-700";
  }
  if (level === "warn") {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  return "border-[#eee7e0] bg-stone-100 text-[#2d2038]";
}

export function AdminLogsView({
  initialSystemLogs,
  initialStats24h,
  initialAuditLogs,
  initialCollections,
  lokiConfigured = false,
}: AdminLogsViewProps) {
  const [activeTab, setActiveTab] = useState<"system" | "database">("system");
  const [systemLogs, setSystemLogs] = useState<SerializedSystemLogRow[]>(initialSystemLogs);
  const [stats24h, setStats24h] = useState(initialStats24h);
  const [auditLogs, setAuditLogs] = useState<SerializedDbAuditRow[]>(initialAuditLogs);
  const [collections, setCollections] = useState<CollectionMetricRow[]>(initialCollections);

  const [levelFilter, setLevelFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [testingLoki, setTestingLoki] = useState(false);
  const [lokiNotice, setLokiNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function applyFilters(nextLevel = levelFilter, nextCat = categoryFilter, nextSearch = searchQuery) {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getAdminLogsData({
        level: nextLevel,
        category: nextCat,
        search: nextSearch,
      });
      if (!res.success) {
        setErrorMsg(res.error);
        return;
      }
      setSystemLogs(res.systemLogs);
      setStats24h(res.logStats24h);
      setAuditLogs(res.databaseAuditLogs);
      setCollections(res.collections);
    } finally {
      setLoading(false);
    }
  }

  async function handleTestLoki() {
    if (testingLoki) return;
    setTestingLoki(true);
    setLokiNotice(null);
    try {
      const res = await testGrafanaLokiAction();
      setLokiNotice({ ok: res.success, text: res.message });
      if (res.success) {
        await applyFilters();
      }
    } finally {
      setTestingLoki(false);
    }
  }

  function exportCsv() {
    const escapeCell = (val: unknown) => {
      const str = String(val ?? "").replace(/"/g, '""');
      return `"${str}"`;
    };
    let csv = "";
    if (activeTab === "system") {
      csv = [
        ["Timestamp", "Level", "Category", "Action", "Message", "ActorEmail", "ActorRole"].join(","),
        ...systemLogs.map((l) =>
          [l.createdAt, l.level, l.category, l.action, l.message, l.actorEmail || "", l.actorRole || ""]
            .map(escapeCell)
            .join(",")
        ),
      ].join("\n");
    } else {
      csv = [
        ["Timestamp", "Action", "Resource", "ResourceId", "ActorRole", "Details"].join(","),
        ...auditLogs.map((a) =>
          [a.timestamp, a.action, a.resource, a.resourceId, a.actorRole, a.summary]
            .map(escapeCell)
            .join(",")
        ),
      ].join("\n");
    }
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `alma-${activeTab}-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-2xl border border-[#eee7e0] bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                lokiConfigured
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-stone-200 bg-stone-100 text-stone-600"
              }`}
            >
              <Activity className="h-3 w-3" />
              {lokiConfigured ? "Grafana Cloud Loki: Configured" : "Stdout + MongoDB only"}
            </span>
            {lokiConfigured && (
              <button
                type="button"
                onClick={handleTestLoki}
                disabled={testingLoki}
                className="inline-flex items-center gap-1 rounded-full border border-[#eee7e0] bg-[#fffcf8] px-2.5 py-0.5 text-[11px] font-medium text-[#2d2038] hover:border-[#fed7aa] hover:bg-[#fff7ed] disabled:opacity-60"
              >
                {testingLoki ? "Testing..." : "Send Test Log"}
              </button>
            )}
          </div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-[#2d2038]">
            System & Database Logs
          </h1>
          <p className="mt-1 text-sm text-[#57505f]">
            Inspect 30-day rolling application events, MongoDB collection footprints, and immutable
            data mutation records.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-1 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab("system")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-medium transition-colors ${
              activeTab === "system" ? "bg-[#2d2038] text-white" : "text-[#57505f] hover:text-[#2d2038]"
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>System Logs (TTL)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("database")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-medium transition-colors ${
              activeTab === "database"
                ? "bg-[#2d2038] text-white"
                : "text-[#57505f] hover:text-[#2d2038]"
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            <span>Database & Audit Logs</span>
          </button>
        </div>
      </section>

      {/* 24h KPI Bar */}
      <section className="grid grid-cols-2 divide-y divide-[#eee7e0] rounded-2xl border border-[#eee7e0] bg-white sm:grid-cols-5 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <p className="text-xs text-[#57505f]">24h total events</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#2d2038]">{stats24h.total}</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#57505f]">Info</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#2d2038]">{stats24h.info}</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#57505f]">Warnings</p>
          <p className="mt-1 font-mono text-xl font-semibold text-amber-700">{stats24h.warn}</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#57505f]">Errors</p>
          <p className="mt-1 font-mono text-xl font-semibold text-rose-700">{stats24h.error}</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#57505f]">Critical</p>
          <p className="mt-1 font-mono text-xl font-semibold text-rose-800">{stats24h.critical}</p>
        </div>
      </section>

      {/* Filter Toolbar */}
      <section className="flex flex-col gap-3 rounded-2xl border border-[#eee7e0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            applyFilters();
          }}
          className="flex flex-1 flex-wrap items-center gap-2.5"
        >
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57505f]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by action, message, resource, or actor email"
              className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] py-2 pl-9 pr-3 text-xs text-[#2d2038] focus:border-[#f97316] focus:bg-white focus:outline-none"
            />
          </div>

          {activeTab === "system" && (
            <>
              <select
                value={levelFilter}
                onChange={(e) => {
                  setLevelFilter(e.target.value);
                  applyFilters(e.target.value, categoryFilter, searchQuery);
                }}
                className="rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-xs font-medium text-[#2d2038]"
              >
                <option value="all">All levels</option>
                <option value="info">Info</option>
                <option value="warn">Warning</option>
                <option value="error">Error</option>
                <option value="critical">Critical</option>
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  applyFilters(levelFilter, e.target.value, searchQuery);
                }}
                className="rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-xs font-medium text-[#2d2038]"
              >
                <option value="all">All categories</option>
                <option value="auth">Auth</option>
                <option value="admin">Admin</option>
                <option value="officer">Officer</option>
                <option value="database">Database</option>
                <option value="integration">Integration</option>
                <option value="system">System</option>
              </select>
            </>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2d2038] px-4 py-2 text-xs font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Query logs</span>
          </button>

          {(levelFilter !== "all" || categoryFilter !== "all" || searchQuery !== "") && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setLevelFilter("all");
                setCategoryFilter("all");
                setSearchQuery("");
                applyFilters("all", "all", "");
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-xs font-medium text-[#57505f] hover:text-[#2d2038]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3.5 py-2 text-xs font-medium text-[#2d2038] hover:border-[#fed7aa] hover:bg-[#fff7ed]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const payload = activeTab === "system" ? systemLogs : auditLogs;
              const blob = new Blob([JSON.stringify(payload, null, 2)], {
                type: "application/json",
              });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `alma-${activeTab}-logs-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3.5 py-2 text-xs font-medium text-[#2d2038] hover:border-[#fed7aa] hover:bg-[#fff7ed]"
          >
            <Download className="h-3.5 w-3.5 text-[#d96b0b]" />
            <span>Export JSON</span>
          </button>
        </form>
      </section>

      {lokiNotice && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            lokiNotice.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {lokiNotice.text}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {errorMsg}
        </div>
      )}

      {activeTab === "system" ? (
        <section className="rounded-2xl border border-[#eee7e0] bg-white">
          <div className="border-b border-[#eee7e0] px-6 py-4">
            <h2 className="font-heading text-base font-semibold text-[#2d2038]">
              Application Event Stream ({systemLogs.length})
            </h2>
          </div>

          {systemLogs.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-[#57505f]">
              No system log entries match your active filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-[#eee7e0] bg-[#fffcf8] font-medium text-[#57505f]">
                  <tr>
                    <th className="px-6 py-3">Timestamp</th>
                    <th className="px-3 py-3">Level</th>
                    <th className="px-3 py-3">Category</th>
                    <th className="px-3 py-3">Action</th>
                    <th className="px-3 py-3">Message</th>
                    <th className="px-6 py-3">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eee7e0]">
                  {systemLogs.map((row) => (
                    <tr key={row.id} className="hover:bg-[#fffcf8]/70">
                      <td className="whitespace-nowrap px-6 py-3 font-mono text-[#57505f]">
                        {formatDateTime(row.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span
                          className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${getLevelStyle(row.level)}`}
                        >
                          {row.level}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-[#57505f]">
                        {row.category}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono font-semibold text-[#2d2038]">
                        {row.action}
                      </td>
                      <td className="max-w-md px-3 py-3 text-[#2d2038]">{row.message}</td>
                      <td className="whitespace-nowrap px-6 py-3 text-[#57505f]">
                        {row.actorEmail || row.actorRole || "system"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-6">
          {/* MongoDB Collections Inventory */}
          <section className="rounded-2xl border border-[#eee7e0] bg-white">
            <div className="flex items-center justify-between border-b border-[#eee7e0] px-6 py-4">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-[#d96b0b]" />
                <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                  MongoDB Collections & Index Footprint ({collections.length})
                </h2>
              </div>
              <span className="text-xs text-[#57505f]">Sorted by allocated MB</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-[#eee7e0] bg-[#fffcf8] font-medium text-[#57505f]">
                  <tr>
                    <th className="px-6 py-3">Collection</th>
                    <th className="px-4 py-3 text-right">Documents</th>
                    <th className="px-4 py-3 text-right">Data (MB)</th>
                    <th className="px-4 py-3 text-right">Storage (MB)</th>
                    <th className="px-4 py-3 text-right">Index Size (MB)</th>
                    <th className="px-6 py-3 text-right">Indexes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eee7e0]">
                  {collections.map((c) => (
                    <tr key={c.name} className="hover:bg-[#fffcf8]/70">
                      <td className="px-6 py-3 font-mono font-semibold text-[#2d2038]">
                        {c.name}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#2d2038]">
                        {c.count.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#57505f]">
                        {c.dataSizeMb.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#57505f]">
                        {c.storageSizeMb.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#57505f]">
                        {c.indexSizeMb.toFixed(2)}
                      </td>
                      <td className="px-6 py-3 text-right font-mono text-[#2d2038]">
                        {c.totalIndexes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Immutable Database Audit Stream */}
          <section className="rounded-2xl border border-[#eee7e0] bg-white">
            <div className="flex items-center justify-between border-b border-[#eee7e0] px-6 py-4">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#d96b0b]" />
                <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                  Database Mutation Audit Log ({auditLogs.length})
                </h2>
              </div>
              <span className="text-xs text-[#57505f]">Latest 120 AuditLog records</span>
            </div>

            {auditLogs.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-[#57505f]">
                No matching database audit entries found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="border-b border-[#eee7e0] bg-[#fffcf8] font-medium text-[#57505f]">
                    <tr>
                      <th className="px-6 py-3">Timestamp</th>
                      <th className="px-3 py-3">Tenant</th>
                      <th className="px-3 py-3">Action</th>
                      <th className="px-3 py-3">Resource</th>
                      <th className="px-3 py-3">Role</th>
                      <th className="px-6 py-3">Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eee7e0]">
                    {auditLogs.map((row) => (
                      <tr key={row.id} className="hover:bg-[#fffcf8]/70">
                        <td className="whitespace-nowrap px-6 py-3 font-mono text-[#57505f]">
                          {formatDateTime(row.timestamp)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-[#57505f]">
                          {row.institutionId}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono font-semibold text-[#2d2038]">
                          {row.action}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-[#2d2038]">
                          {row.resource}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-[#57505f]">
                          {row.actorRole || "—"}
                        </td>
                        <td className="max-w-md truncate px-6 py-3 font-mono text-[11px] text-[#57505f]">
                          {row.summary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
