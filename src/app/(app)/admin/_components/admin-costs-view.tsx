"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Database,
  DollarSign,
  HardDrive,
  Link2,
  Mail,
  RefreshCw,
} from "lucide-react";
import {
  updateAdminCostSettings,
  type AdminCostsSnapshot,
} from "@/actions/admin-telemetry";

interface AdminCostsViewProps {
  snapshot: AdminCostsSnapshot;
}

function MeterBar({ pct }: { pct: number }) {
  const clamped = Math.min(100, Math.max(0, pct));
  const barColor =
    pct >= 95 ? "bg-rose-600" : pct >= 80 ? "bg-amber-500" : "bg-[#f97316]";
  return (
    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#eee7e0]">
      <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function AdminCostsView({ snapshot }: AdminCostsViewProps) {
  const router = useRouter();
  const qc = snapshot.quotaConfig;

  const [mongoLimitMb, setMongoLimitMb] = useState(String(qc.mongoLimitMb));
  const [emailDailyLimit, setEmailDailyLimit] = useState(String(qc.emailDailyLimit));
  const [cloudinaryLimitMb, setCloudinaryLimitMb] = useState(String(qc.cloudinaryLimitMb));
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState(String(qc.monthlyBudgetUsd));

  const [renderPlanCostUsd, setRenderPlanCostUsd] = useState(String(qc.renderPlanCostUsd));
  const [mongoPlanCostUsd, setMongoPlanCostUsd] = useState(String(qc.mongoPlanCostUsd));
  const [resendPlanCostUsd, setResendPlanCostUsd] = useState(String(qc.resendPlanCostUsd));
  const [cloudinaryPlanCostUsd, setCloudinaryPlanCostUsd] = useState(
    String(qc.cloudinaryPlanCostUsd)
  );
  const [upstashPlanCostUsd, setUpstashPlanCostUsd] = useState(String(qc.upstashPlanCostUsd));

  const [renderServiceId, setRenderServiceId] = useState(qc.renderServiceId);
  const [atlasProjectId, setAtlasProjectId] = useState(qc.atlasProjectId);
  const [customNotes, setCustomNotes] = useState(qc.customNotes);

  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    setSaving(true);
    setNotice(null);

    try {
      const res = await updateAdminCostSettings({
        mongoLimitMb: Math.max(10, Number(mongoLimitMb) || 512),
        emailDailyLimit: Math.max(10, Number(emailDailyLimit) || 100),
        cloudinaryLimitMb: Math.max(10, Number(cloudinaryLimitMb) || 1024),
        monthlyBudgetUsd: Math.max(1, Number(monthlyBudgetUsd) || 50),
        renderPlanCostUsd: Math.max(0, Number(renderPlanCostUsd) || 0),
        mongoPlanCostUsd: Math.max(0, Number(mongoPlanCostUsd) || 0),
        resendPlanCostUsd: Math.max(0, Number(resendPlanCostUsd) || 0),
        cloudinaryPlanCostUsd: Math.max(0, Number(cloudinaryPlanCostUsd) || 0),
        upstashPlanCostUsd: Math.max(0, Number(upstashPlanCostUsd) || 0),
        renderServiceId: renderServiceId.trim(),
        atlasProjectId: atlasProjectId.trim(),
        customNotes: customNotes.trim(),
      });

      if (!res.success) {
        setNotice({ type: "err", text: res.error || "Unable to save quota settings." });
        return;
      }

      setNotice({
        type: "ok",
        text: "Quotas, plan budgets, and billing API integration IDs saved.",
      });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-2xl border border-[#eee7e0] bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-[#2d2038]">
            Cost, Quotas & Billing Hooks
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#57505f]">
            Automatic resource consumption telemetry (MongoDB MB, Resend daily email count,
            Cloudinary storage, Upstash keys), configurable monthly budgets, and optional Render /
            Atlas API sync.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setRefreshing(true);
            router.refresh();
            window.setTimeout(() => setRefreshing(false), 600);
          }}
          className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-4 py-2 text-sm font-medium text-[#2d2038] hover:border-[#fed7aa] hover:bg-[#fff7ed] sm:self-center"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          <span>Sync live meters</span>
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

      {/* Automatic Usage & Quota Meters */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#eee7e0] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#57505f]">
            <span className="inline-flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5 text-[#d96b0b]" />
              MongoDB Storage
            </span>
            <span className="font-mono font-semibold text-[#2d2038]">
              {snapshot.usage.mongoPct}%
            </span>
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-[#2d2038]">
            {snapshot.usage.mongoUsedMb} / {qc.mongoLimitMb} MB
          </p>
          <MeterBar pct={snapshot.usage.mongoPct} />
          <p className="mt-2 text-[11px] text-[#57505f]">
            {snapshot.usage.mongoDataMb} MB data · {snapshot.usage.mongoIndexMb} MB indexes
          </p>
        </div>

        <div className="rounded-2xl border border-[#eee7e0] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#57505f]">
            <span className="inline-flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-[#d96b0b]" />
              Resend Daily Emails
            </span>
            <span className="font-mono font-semibold text-[#2d2038]">
              {snapshot.usage.emailDailyPct}%
            </span>
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-[#2d2038]">
            {snapshot.usage.emails24h} / {qc.emailDailyLimit}
          </p>
          <MeterBar pct={snapshot.usage.emailDailyPct} />
          <p className="mt-2 text-[11px] text-[#57505f]">
            {snapshot.usage.emails30d} emails dispatched in past 30 days
          </p>
        </div>

        <div className="rounded-2xl border border-[#eee7e0] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#57505f]">
            <span className="inline-flex items-center gap-1.5">
              <HardDrive className="h-3.5 w-3.5 text-[#d96b0b]" />
              Cloudinary Media
            </span>
            <span className="font-mono font-semibold text-[#2d2038]">
              {snapshot.usage.cloudinary.storagePct}%
            </span>
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-[#2d2038]">
            {snapshot.usage.cloudinary.usedStorageMb} / {qc.cloudinaryLimitMb} MB
          </p>
          <MeterBar pct={snapshot.usage.cloudinary.storagePct} />
          <p className="mt-2 text-[11px] text-[#57505f]">
            {snapshot.usage.cloudinary.objectsCount} assets ·{" "}
            {snapshot.usage.cloudinary.usedBandwidthMb} MB bandwidth
          </p>
        </div>

        <div className="rounded-2xl border border-[#eee7e0] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#57505f]">
            <span className="inline-flex items-center gap-1.5">
              <DollarSign className="h-3.5 w-3.5 text-[#d96b0b]" />
              Monthly Plan Budget
            </span>
            <span className="font-mono font-semibold text-[#2d2038]">
              {snapshot.budget.budgetPct}%
            </span>
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-[#2d2038]">
            ${snapshot.budget.totalMonthlyUsd.toFixed(2)} / ${snapshot.budget.budgetLimitUsd}
          </p>
          <MeterBar pct={snapshot.budget.budgetPct} />
          <p className="mt-2 text-[11px] text-[#57505f]">
            Upstash keys: {snapshot.usage.redis.keyCount ?? "unconfigured"}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Plan Budgets & Quotas Configuration */}
        <section className="rounded-2xl border border-[#eee7e0] bg-white p-6 lg:col-span-7">
          <h2 className="font-heading text-base font-semibold text-[#2d2038]">
            Quota Thresholds & Monthly Plan Cost Tracking
          </h2>
          <p className="mt-1 text-xs text-[#57505f]">
            Crossing 80% of storage quotas or monthly USD spend automatically flags a system alert.
          </p>

          <form onSubmit={handleSave} className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
                <span>MongoDB quota (MB)</span>
                <input
                  type="number"
                  min={10}
                  value={mongoLimitMb}
                  onChange={(e) => setMongoLimitMb(e.target.value)}
                  className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-sm text-[#2d2038]"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
                <span>Resend daily cap</span>
                <input
                  type="number"
                  min={10}
                  value={emailDailyLimit}
                  onChange={(e) => setEmailDailyLimit(e.target.value)}
                  className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-sm text-[#2d2038]"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
                <span>Cloudinary quota (MB)</span>
                <input
                  type="number"
                  min={10}
                  value={cloudinaryLimitMb}
                  onChange={(e) => setCloudinaryLimitMb(e.target.value)}
                  className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-sm text-[#2d2038]"
                />
              </label>
            </div>

            <div className="border-t border-[#eee7e0] pt-4">
              <p className="mb-3 text-xs font-semibold text-[#2d2038]">
                Monthly Provider Plan Costs (USD)
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label className="block space-y-1 text-xs text-[#57505f]">
                  <span>Render Compute ($)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={renderPlanCostUsd}
                    onChange={(e) => setRenderPlanCostUsd(e.target.value)}
                    className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-sm text-[#2d2038]"
                  />
                </label>

                <label className="block space-y-1 text-xs text-[#57505f]">
                  <span>MongoDB Atlas ($)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={mongoPlanCostUsd}
                    onChange={(e) => setMongoPlanCostUsd(e.target.value)}
                    className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-sm text-[#2d2038]"
                  />
                </label>

                <label className="block space-y-1 text-xs text-[#57505f]">
                  <span>Resend Email ($)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={resendPlanCostUsd}
                    onChange={(e) => setResendPlanCostUsd(e.target.value)}
                    className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-sm text-[#2d2038]"
                  />
                </label>

                <label className="block space-y-1 text-xs text-[#57505f]">
                  <span>Cloudinary ($)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={cloudinaryPlanCostUsd}
                    onChange={(e) => setCloudinaryPlanCostUsd(e.target.value)}
                    className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-sm text-[#2d2038]"
                  />
                </label>

                <label className="block space-y-1 text-xs text-[#57505f]">
                  <span>Upstash Redis ($)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={upstashPlanCostUsd}
                    onChange={(e) => setUpstashPlanCostUsd(e.target.value)}
                    className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-sm text-[#2d2038]"
                  />
                </label>

                <label className="block space-y-1 text-xs font-semibold text-[#2d2038]">
                  <span>Monthly Budget Cap ($)</span>
                  <input
                    type="number"
                    step="1"
                    min={1}
                    value={monthlyBudgetUsd}
                    onChange={(e) => setMonthlyBudgetUsd(e.target.value)}
                    className="w-full rounded-xl border border-[#fed7aa] bg-[#fff7ed] px-3 py-2 font-mono text-sm text-[#2d2038]"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-[#eee7e0] pt-4 sm:grid-cols-2">
              <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
                <span>Render Service ID (optional hook)</span>
                <input
                  type="text"
                  value={renderServiceId}
                  onChange={(e) => setRenderServiceId(e.target.value)}
                  placeholder="srv-xxxxxxxxxxxxxxxxxxxx"
                  className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-xs text-[#2d2038]"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
                <span>MongoDB Atlas Project ID (optional hook)</span>
                <input
                  type="text"
                  value={atlasProjectId}
                  onChange={(e) => setAtlasProjectId(e.target.value)}
                  placeholder="64char-project-group-id"
                  className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 font-mono text-xs text-[#2d2038]"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-[#2d2038] sm:col-span-2">
                <span>Billing & renewal notes</span>
                <input
                  type="text"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="e.g. Render Starter renewal on 1st of month; Atlas M0 sandbox"
                  className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-xs text-[#2d2038]"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#2d2038] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save quotas & cost config"}
            </button>
          </form>
        </section>

        {/* Right: Platform Billing API Hooks Status */}
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-[#eee7e0] bg-white p-6">
            <div className="mb-3 flex items-center gap-2">
              <Cloud className="h-4 w-4 text-[#d96b0b]" />
              <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                Render Hosting API Hook
              </h2>
            </div>

            <p className="text-xs text-[#57505f]">
              {snapshot.billingIntegrations.renderLiveStatus.detail}
            </p>

            {snapshot.billingIntegrations.renderLiveStatus.synced && (
              <dl className="mt-4 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-[#57505f]">Service</dt>
                  <dd className="font-mono font-semibold text-[#2d2038]">
                    {snapshot.billingIntegrations.renderLiveStatus.serviceName}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#57505f]">Instance Plan</dt>
                  <dd className="font-mono text-[#2d2038]">
                    {snapshot.billingIntegrations.renderLiveStatus.plan}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#57505f]">Region</dt>
                  <dd className="font-mono text-[#2d2038]">
                    {snapshot.billingIntegrations.renderLiveStatus.region}
                  </dd>
                </div>
              </dl>
            )}

            <div className="mt-3 rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3.5 py-2.5 text-[11px] text-[#57505f]">
              Secret env check:{" "}
              <span className="font-mono font-medium text-[#2d2038]">
                RENDER_API_KEY={snapshot.billingIntegrations.renderApiKeyConfigured ? "present" : "unset"}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-[#eee7e0] bg-white p-6">
            <div className="mb-3 flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#d96b0b]" />
              <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                MongoDB Atlas & Cloudinary APIs
              </h2>
            </div>

            <div className="space-y-3 text-xs text-[#57505f]">
              <div className="rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-3">
                <p className="font-semibold text-[#2d2038]">MongoDB Atlas Organization/Project</p>
                <p className="mt-1">{snapshot.billingIntegrations.atlasDetail}</p>
              </div>

              <div className="rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-3">
                <p className="font-semibold text-[#2d2038]">Cloudinary Usage API</p>
                <p className="mt-1">{snapshot.usage.cloudinary.detail}</p>
              </div>

              <div className="rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-3">
                <p className="font-semibold text-[#2d2038]">Upstash Redis</p>
                <p className="mt-1">{snapshot.usage.redis.detail}</p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
