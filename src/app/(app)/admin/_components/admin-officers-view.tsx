"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  LogOut,
  Mail,
  RotateCcw,
  Search,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import {
  provisionOfficerAccount,
  resetOfficerPassword,
  revokeOfficerSessions,
  toggleOfficerSuspension,
  type AdminInstitutionOption,
  type AdminOfficerItem,
  type ProvisionableOfficerRole,
} from "@/actions/admin";

interface AdminOfficersViewProps {
  initialOfficers: AdminOfficerItem[];
  institutions: AdminInstitutionOption[];
}

interface IssuedCredentialsNotice {
  mode: "created" | "reset";
  email: string;
  temporaryPassword: string;
  emailSent: boolean;
  emailSkipped: boolean;
  emailWarning?: string;
}

type StatusFilter = "all" | "active" | "pending" | "suspended";

function formatDate(iso: string | null): string {
  if (!iso) return "Never";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatRoleLabel(role: ProvisionableOfficerRole): string {
  return role === "placement_officer" ? "Placement Officer" : "Alumni Relations Officer";
}

export function AdminOfficersView({ initialOfficers, institutions }: AdminOfficersViewProps) {
  const router = useRouter();
  const [officers, setOfficers] = useState<AdminOfficerItem[]>(initialOfficers);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  // Create officer form state
  const defaultInstCode =
    institutions.find((i) => i.code === "INST-001")?.code || institutions[0]?.code || "INST-001";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ProvisionableOfficerRole>("alumni_relations_officer");
  const [institutionId, setInstitutionId] = useState(defaultInstCode);
  const [creating, setCreating] = useState(false);

  // Feedback & one-time credential box
  const [formError, setFormError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedCredentialsNotice | null>(null);
  const [copiedField, setCopiedField] = useState<"email" | "password" | null>(null);

  // Per-row action states
  const [busyOfficerId, setBusyOfficerId] = useState<string | null>(null);
  const [suspendTargetId, setSuspendTargetId] = useState<string | null>(null);
  const [suspendReason, setSuspendReason] = useState("");

  const institutionMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const inst of institutions) {
      map.set(inst.code, inst.name);
    }
    return map;
  }, [institutions]);

  const filteredOfficers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return officers.filter((item) => {
      if (statusFilter === "active" && (item.isSuspended || item.mustChangePassword)) {
        return false;
      }
      if (statusFilter === "pending" && (!item.mustChangePassword || item.isSuspended)) {
        return false;
      }
      if (statusFilter === "suspended" && !item.isSuspended) {
        return false;
      }
      if (!query) return true;
      const instName = institutionMap.get(item.institutionId)?.toLowerCase() ?? "";
      return (
        item.name.toLowerCase().includes(query) ||
        item.email.toLowerCase().includes(query) ||
        item.institutionId.toLowerCase().includes(query) ||
        instName.includes(query) ||
        formatRoleLabel(item.role).toLowerCase().includes(query)
      );
    });
  }, [officers, searchQuery, statusFilter, institutionMap]);

  async function copyText(value: string, field: "email" | "password") {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      setActionMessage({
        type: "err",
        text: "Clipboard access was blocked by your browser. Please select and copy manually.",
      });
    }
  }

  async function handleProvisionOfficer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;

    setCreating(true);
    setFormError(null);
    setActionMessage(null);

    try {
      const result = await provisionOfficerAccount({
        name: name.trim(),
        email: email.trim(),
        role,
        institutionId,
      });

      if (!result.success || !result.officer) {
        setFormError(result.error || "Unable to create officer account.");
        return;
      }

      setOfficers((prev) => [result.officer!, ...prev]);
      setName("");
      setEmail("");

      if (result.temporaryPassword) {
        setIssuedCredentials({
          mode: "created",
          email: result.officer.email,
          temporaryPassword: result.temporaryPassword,
          emailSent: Boolean(result.emailSent),
          emailSkipped: Boolean(result.emailSkipped),
          emailWarning: result.emailWarning,
        });
      }

      router.refresh();
    } catch {
      setFormError("Unexpected error while provisioning officer account.");
    } finally {
      setCreating(false);
    }
  }

  async function handleResetPassword(officer: AdminOfficerItem) {
    if (busyOfficerId) return;
    setBusyOfficerId(officer.id);
    setActionMessage(null);

    try {
      const result = await resetOfficerPassword(officer.id);
      if (!result.success) {
        setActionMessage({ type: "err", text: result.error || "Unable to reset password." });
        return;
      }

      setOfficers((prev) =>
        prev.map((item) => (item.id === officer.id ? { ...item, mustChangePassword: true } : item))
      );

      if (result.temporaryPassword) {
        setIssuedCredentials({
          mode: "reset",
          email: result.officerEmail || officer.email,
          temporaryPassword: result.temporaryPassword,
          emailSent: Boolean(result.emailSent),
          emailSkipped: Boolean(result.emailSkipped),
          emailWarning: result.emailWarning,
        });
      }

      setActionMessage({
        type: "ok",
        text: `Temporary password regenerated for ${officer.email}. Active sessions were revoked.`,
      });
      router.refresh();
    } catch {
      setActionMessage({ type: "err", text: "Failed to reset officer password." });
    } finally {
      setBusyOfficerId(null);
    }
  }

  async function handleRevokeSessions(officer: AdminOfficerItem) {
    if (busyOfficerId) return;
    setBusyOfficerId(officer.id);
    setActionMessage(null);

    try {
      const result = await revokeOfficerSessions(officer.id);
      if (!result.success) {
        setActionMessage({ type: "err", text: result.error || "Unable to revoke sessions." });
        return;
      }
      setActionMessage({
        type: "ok",
        text: `Revoked ${result.revokedCount ?? 0} active refresh token session(s) for ${officer.email}.`,
      });
      router.refresh();
    } catch {
      setActionMessage({ type: "err", text: "Failed to revoke officer sessions." });
    } finally {
      setBusyOfficerId(null);
    }
  }

  async function handleConfirmSuspension(officer: AdminOfficerItem, suspend: boolean) {
    if (busyOfficerId) return;
    setBusyOfficerId(officer.id);
    setActionMessage(null);

    try {
      const reason = suspend ? suspendReason.trim() || "Suspended by System Admin" : undefined;
      const result = await toggleOfficerSuspension({
        officerId: officer.id,
        suspend,
        reason,
      });

      if (!result.success) {
        setActionMessage({ type: "err", text: result.error || "Unable to update officer status." });
        return;
      }

      setOfficers((prev) =>
        prev.map((item) =>
          item.id === officer.id
            ? {
                ...item,
                isSuspended: suspend,
                suspendedAt: suspend ? new Date().toISOString() : null,
                suspendedReason: suspend ? (reason ?? null) : null,
              }
            : item
        )
      );
      setSuspendTargetId(null);
      setSuspendReason("");
      setActionMessage({
        type: "ok",
        text: suspend
          ? `${officer.email} has been suspended and all refresh tokens were revoked.`
          : `${officer.email} has been reactivated for /officer login.`,
      });
      router.refresh();
    } catch {
      setActionMessage({ type: "err", text: "Failed to update officer suspension state." });
    } finally {
      setBusyOfficerId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <section className="rounded-2xl border border-[#eee7e0] bg-white p-6">
        <h1 className="font-heading text-2xl font-semibold tracking-tight text-[#2d2038]">
          Officer Access & Provisioning
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-[#57505f]">
          Issue university officer credentials with automatic temporary passwords emailed via Resend.
          Newly provisioned officers must set a personal password on first sign-in before accessing
          the Officer portal.
        </p>
      </section>

      {/* One-Time Temporary Password Banner */}
      {issuedCredentials && (
        <section
          aria-live="polite"
          className="rounded-2xl border border-[#fed7aa] bg-[#fff7ed] p-5 text-[#2d2038]"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#d96b0b]" />
                <h2 className="font-heading text-base font-semibold">
                  {issuedCredentials.mode === "created"
                    ? "Officer credentials issued"
                    : "Temporary password reset"}
                </h2>
              </div>
              <p className="text-xs text-[#57505f]">
                Copy this temporary password now if needed. For security, it will not be displayed
                again once dismissed.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIssuedCredentials(null)}
              className="self-start rounded-lg border border-[#fed7aa] bg-white px-3 py-1 text-xs font-medium text-[#2d2038] hover:bg-[#ffedd5]"
            >
              Dismiss
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#fed7aa] bg-white px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#57505f]">Officer login ID</p>
                <p className="truncate font-mono text-xs font-semibold text-[#2d2038]">
                  {issuedCredentials.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(issuedCredentials.email, "email")}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#eee7e0] px-2.5 py-1 text-xs font-medium text-[#2d2038] hover:bg-[#fffcf8]"
              >
                {copiedField === "email" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#fed7aa] bg-white px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#57505f]">
                  One-time temporary password
                </p>
                <p className="truncate font-mono text-sm font-semibold text-[#d96b0b]">
                  {issuedCredentials.temporaryPassword}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(issuedCredentials.temporaryPassword, "password")}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#eee7e0] px-2.5 py-1 text-xs font-medium text-[#2d2038] hover:bg-[#fffcf8]"
              >
                {copiedField === "password" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            {issuedCredentials.emailSent ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <Mail className="h-3.5 w-3.5" />
                Credentials email delivered via Resend.
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5" />
                {issuedCredentials.emailWarning ||
                  "Resend could not deliver the email automatically — share the copied password above securely."}
              </span>
            )}
          </div>
        </section>
      )}

      {/* Action Status Feedback */}
      {actionMessage && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            actionMessage.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {actionMessage.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{actionMessage.text}</span>
        </div>
      )}

      {/* Provision Form */}
      <section className="rounded-2xl border border-[#eee7e0] bg-white p-6">
        <div className="mb-4 flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-[#d96b0b]" />
          <h2 className="font-heading text-base font-semibold text-[#2d2038]">
            Assign new officer login
          </h2>
        </div>

        <form onSubmit={handleProvisionOfficer} className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
            <span>Officer full name</span>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Dr. Meera Nair"
              className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] placeholder:text-stone-400 focus:border-[#f97316] focus:bg-white focus:outline-none"
            />
          </label>

          <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
            <span>University email ID</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="officer@lpu.in"
              className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] placeholder:text-stone-400 focus:border-[#f97316] focus:bg-white focus:outline-none"
            />
          </label>

          <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
            <span>Officer portal role</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as ProvisionableOfficerRole)}
              className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:bg-white focus:outline-none"
            >
              <option value="alumni_relations_officer">Alumni Relations Officer</option>
              <option value="placement_officer">Placement Officer</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
            <span>Institution tenant</span>
            <select
              value={institutionId}
              onChange={(e) => setInstitutionId(e.target.value)}
              className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:bg-white focus:outline-none"
            >
              {institutions.map((inst) => (
                <option key={inst.code} value={inst.code}>
                  {inst.name} ({inst.code})
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col justify-between gap-3 pt-1 sm:flex-row sm:items-center md:col-span-4">
            <p className="text-xs text-[#57505f]">
              Admin accounts cannot be created here. Officers only gain access to{" "}
              <span className="font-mono text-[#2d2038]">/officer</span>.
            </p>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#2d2038] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#4c2a54] disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4 text-[#fb923c]" />
              <span>{creating ? "Provisioning..." : "Create officer & send password"}</span>
            </button>
          </div>
        </form>

        {formError && (
          <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {formError}
          </p>
        )}
      </section>

      {/* Officers Table */}
      <section className="rounded-2xl border border-[#eee7e0] bg-white">
        <div className="flex flex-col gap-3 border-b border-[#eee7e0] px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#d96b0b]" />
            <h2 className="font-heading text-base font-semibold text-[#2d2038]">
              Provisioned officers ({filteredOfficers.length})
            </h2>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57505f]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, or institution"
                className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] py-1.5 pl-9 pr-3 text-xs text-[#2d2038] focus:border-[#f97316] focus:bg-white focus:outline-none sm:w-64"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-1 text-xs">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "active", label: "Active" },
                  { id: "pending", label: "Pending reset" },
                  { id: "suspended", label: "Suspended" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    statusFilter === tab.id
                      ? "bg-[#2d2038] text-white"
                      : "text-[#57505f] hover:text-[#2d2038]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredOfficers.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[#57505f]">
            No officer accounts match your current filter.
          </div>
        ) : (
          <div className="divide-y divide-[#eee7e0]">
            {filteredOfficers.map((officer) => {
              const isBusy = busyOfficerId === officer.id;
              const showingSuspendForm = suspendTargetId === officer.id;

              return (
                <div key={officer.id} className="px-6 py-4">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#2d2038]">{officer.name}</p>
                        <span className="rounded-md bg-[#fff7ed] px-2 py-0.5 text-xs font-medium text-[#d96b0b]">
                          {formatRoleLabel(officer.role)}
                        </span>
                        {officer.isSuspended ? (
                          <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                            Suspended
                          </span>
                        ) : officer.mustChangePassword ? (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                            First-login password pending
                          </span>
                        ) : (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            Active
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57505f]">
                        <span className="font-mono text-[#2d2038]">{officer.email}</span>
                        <span>
                          {institutionMap.get(officer.institutionId) || officer.institutionId} (
                          <span className="font-mono">{officer.institutionId}</span>)
                        </span>
                        <span>Last login: {formatDate(officer.lastLoginAt)}</span>
                        <span>Provisioned: {formatDate(officer.createdAt)}</span>
                      </div>

                      {officer.isSuspended && officer.suspendedReason && (
                        <p className="text-xs text-rose-700">
                          Suspension reason: {officer.suspendedReason}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleResetPassword(officer)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#eee7e0] bg-[#fffcf8] px-3 py-1.5 text-xs font-medium text-[#2d2038] hover:border-[#fed7aa] hover:bg-[#fff7ed] disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset password</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRevokeSessions(officer)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#eee7e0] bg-[#fffcf8] px-3 py-1.5 text-xs font-medium text-[#2d2038] hover:border-[#fed7aa] hover:bg-[#fff7ed] disabled:opacity-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Revoke sessions</span>
                      </button>

                      {officer.isSuspended ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConfirmSuspension(officer, false)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Reactivate</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setSuspendTargetId(showingSuspendForm ? null : officer.id);
                            setSuspendReason("");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>Suspend</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline suspension confirmation bar */}
                  {showingSuspendForm && !officer.isSuspended && (
                    <div className="mt-3 flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={suspendReason}
                        onChange={(e) => setSuspendReason(e.target.value)}
                        placeholder="Optional suspension note for audit log (e.g. Role transition)"
                        className="flex-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs text-[#2d2038] focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConfirmSuspension(officer, true)}
                          className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-60"
                        >
                          Confirm suspend
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSuspendTargetId(null);
                            setSuspendReason("");
                          }}
                          className="rounded-lg border border-[#eee7e0] bg-white px-3 py-1.5 text-xs font-medium text-[#57505f] hover:text-[#2d2038]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
