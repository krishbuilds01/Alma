"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Mail,
  Megaphone,
  Radar,
  ShieldAlert,
} from "lucide-react";
import {
  acknowledgeSystemAlert,
  resolveSystemAlert,
  runAdminDiagnosticsScan,
  updatePlatformOpsSettings,
  type SerializedSystemAlert,
} from "@/actions/admin-support";
import type { SerializedPlatformOpsSettings } from "@/lib/admin-alerts";

interface AdminAlertsViewProps {
  initialAlerts: SerializedSystemAlert[];
  initialSettings: SerializedPlatformOpsSettings;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getSeverityBadge(severity: SerializedSystemAlert["severity"]) {
  if (severity === "critical") return "bg-rose-50 text-rose-700 border-rose-200";
  if (severity === "warning") return "bg-amber-50 text-amber-800 border-amber-200";
  return "bg-stone-100 text-[#2d2038] border-[#eee7e0]";
}

export function AdminAlertsView({ initialAlerts, initialSettings }: AdminAlertsViewProps) {
  const router = useRouter();
  const [alerts, setAlerts] = useState<SerializedSystemAlert[]>(initialAlerts);
  const [scanning, setScanning] = useState(false);
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Ops settings & maintenance notice state
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(
    initialSettings.maintenanceNotice.enabled
  );
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    initialSettings.maintenanceNotice.message
  );
  const [maintenanceSeverity, setMaintenanceSeverity] = useState<"info" | "warning">(
    initialSettings.maintenanceNotice.severity
  );
  const [alertEmailEnabled, setAlertEmailEnabled] = useState(initialSettings.alertEmailEnabled);
  const [savingSettings, setSavingSettings] = useState(false);

  async function handleRunScan() {
    if (scanning) return;
    setScanning(true);
    setNotice(null);
    try {
      const res = await runAdminDiagnosticsScan();
      if (!res.success || !res.alerts) {
        setNotice({ type: "err", text: res.error || "Diagnostics scan failed." });
        return;
      }
      setAlerts(res.alerts);
      setNotice({ type: "ok", text: "Completed live alert threshold scan across DB, ML, and logs." });
      router.refresh();
    } finally {
      setScanning(false);
    }
  }

  async function handleAcknowledge(id: string) {
    if (busyAlertId) return;
    setBusyAlertId(id);
    setNotice(null);
    try {
      const res = await acknowledgeSystemAlert(id);
      if (!res.success || !res.alert) {
        setNotice({ type: "err", text: res.error || "Unable to acknowledge alert." });
        return;
      }
      setAlerts((prev) => prev.map((a) => (a.id === id ? res.alert! : a)));
      router.refresh();
    } finally {
      setBusyAlertId(null);
    }
  }

  async function handleResolve(id: string) {
    if (busyAlertId) return;
    setBusyAlertId(id);
    setNotice(null);
    try {
      const res = await resolveSystemAlert(id);
      if (!res.success || !res.alert) {
        setNotice({ type: "err", text: res.error || "Unable to resolve alert." });
        return;
      }
      setAlerts((prev) => prev.map((a) => (a.id === id ? res.alert! : a)));
      router.refresh();
    } finally {
      setBusyAlertId(null);
    }
  }

  async function handleSaveSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    setNotice(null);
    try {
      const res = await updatePlatformOpsSettings({
        maintenanceEnabled,
        maintenanceMessage,
        maintenanceSeverity,
        alertEmailEnabled,
      });
      if (!res.success) {
        setNotice({ type: "err", text: res.error || "Unable to save settings." });
        return;
      }
      setNotice({
        type: "ok",
        text: maintenanceEnabled
          ? "Maintenance banner activated for portal users and settings saved."
          : "Operations settings saved cleanly.",
      });
      router.refresh();
    } finally {
      setSavingSettings(false);
    }
  }

  const openAlerts = alerts.filter((a) => a.status !== "resolved");
  const resolvedAlerts = alerts.filter((a) => a.status === "resolved");

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-2xl border border-[#eee7e0] bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-[#2d2038]">
            System Alerts & Maintenance Control
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#57505f]">
            Monitor critical operational alerts (quota &gt;80%, ML downtime, urgent officer reports),
            throttled Resend alert notifications, and platform-wide maintenance notices.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRunScan}
          disabled={scanning}
          className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl bg-[#2d2038] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60 sm:self-center"
        >
          <Radar className={`h-4 w-4 text-[#fb923c] ${scanning ? "animate-spin" : ""}`} />
          <span>{scanning ? "Scanning..." : "Run diagnostics scan"}</span>
        </button>
      </section>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            notice.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {notice.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Maintenance Notice & Email Controls */}
        <section className="rounded-2xl border border-[#eee7e0] bg-white p-6 lg:col-span-5">
          <div className="mb-4 flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-[#d96b0b]" />
            <h2 className="font-heading text-base font-semibold text-[#2d2038]">
              Maintenance banner & alert delivery
            </h2>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-3.5">
              <div className="space-y-0.5 text-xs">
                <span className="font-semibold text-[#2d2038]">
                  Show maintenance notice banner
                </span>
                <p className="text-[#57505f]">
                  Displays a non-blocking advisory bar across Officer & member workspaces without
                  interrupting Admin access.
                </p>
              </div>
              <input
                type="checkbox"
                checked={maintenanceEnabled}
                onChange={(e) => setMaintenanceEnabled(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#d96b0b]"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
              <span>Notice severity</span>
              <select
                value={maintenanceSeverity}
                onChange={(e) =>
                  setMaintenanceSeverity(e.target.value === "warning" ? "warning" : "info")
                }
                className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:outline-none"
              >
                <option value="info">Advisory (Info)</option>
                <option value="warning">Degraded Service (Warning)</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
              <span>Banner message</span>
              <textarea
                rows={3}
                required
                minLength={5}
                value={maintenanceMessage}
                onChange={(e) => setMaintenanceMessage(e.target.value)}
                className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:outline-none"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-3.5">
              <div className="space-y-0.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#2d2038]">
                  <Mail className="h-3.5 w-3.5 text-[#d96b0b]" />
                  Throttled critical alert emails
                </span>
                <p className="text-[#57505f]">
                  Emails administrators via Resend on critical incidents or urgent officer tickets
                  (max 1 email / hour per issue).
                </p>
              </div>
              <input
                type="checkbox"
                checked={alertEmailEnabled}
                onChange={(e) => setAlertEmailEnabled(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#d96b0b]"
              />
            </label>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full rounded-xl bg-[#2d2038] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60"
            >
              {savingSettings ? "Saving..." : "Save operational settings"}
            </button>
          </form>
        </section>

        {/* Right: Active & Resolved Alerts Feed */}
        <section className="rounded-2xl border border-[#eee7e0] bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#eee7e0] px-6 py-4">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#d96b0b]" />
              <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                Active system alerts ({openAlerts.length})
              </h2>
            </div>
            <span className="text-xs text-[#57505f]">{resolvedAlerts.length} resolved</span>
          </div>

          {openAlerts.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-600" />
              <p className="mt-2 text-sm font-semibold text-[#2d2038]">No active incidents</p>
              <p className="mt-1 text-xs text-[#57505f]">
                Database quota, ML recommendation checks, and critical officer escalations are clear.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#eee7e0]">
              {openAlerts.map((alert) => {
                const isBusy = busyAlertId === alert.id;
                return (
                  <div key={alert.id} className="space-y-3 px-6 py-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${getSeverityBadge(alert.severity)}`}
                          >
                            {alert.severity}
                          </span>
                          <span className="rounded-md bg-stone-100 px-2 py-0.5 font-mono text-[10px] text-[#57505f]">
                            {alert.category}
                          </span>
                          {alert.status === "acknowledged" && (
                            <span className="text-[11px] font-medium text-amber-800">
                              Acknowledged by {alert.acknowledgedBy || "Admin"}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-[#2d2038]">{alert.title}</p>
                        <p className="text-xs text-[#57505f]">{alert.message}</p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {alert.status === "open" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAcknowledge(alert.id)}
                            className="rounded-lg border border-[#eee7e0] bg-[#fffcf8] px-3 py-1.5 text-xs font-medium text-[#2d2038] hover:border-[#fed7aa] hover:bg-[#fff7ed]"
                          >
                            Acknowledge
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleResolve(alert.id)}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                        >
                          Resolve
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#57505f]">
                      <span>Opened: {formatDateTime(alert.createdAt)}</span>
                      {alert.lastEmailSentAt && (
                        <span>Last Resend alert: {formatDateTime(alert.lastEmailSentAt)}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {resolvedAlerts.length > 0 && (
            <div className="border-t border-[#eee7e0] bg-[#fffcf8] px-6 py-4">
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#57505f]">
                <ShieldAlert className="h-3.5 w-3.5" />
                Recently resolved ({Math.min(5, resolvedAlerts.length)})
              </h3>
              <ul className="space-y-1.5 text-xs text-[#57505f]">
                {resolvedAlerts.slice(0, 5).map((alert) => (
                  <li key={alert.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{alert.title}</span>
                    <span className="shrink-0 font-mono text-[11px]">
                      {formatDateTime(alert.resolvedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
