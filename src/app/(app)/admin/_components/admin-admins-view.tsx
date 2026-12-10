"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import {
  provisionAdminAccount,
  resetAdminAccountPassword,
  toggleAdminSuspension,
  type AdminAccountItem,
  type AdminInstitutionOption,
} from "@/actions/admin";

interface AdminAdminsViewProps {
  currentAdminId: string;
  initialAdmins: AdminAccountItem[];
  institutions: AdminInstitutionOption[];
}

interface IssuedAdminCredentials {
  mode: "created" | "reset";
  email: string;
  password: string;
  emailSent?: boolean;
  emailSkipped?: boolean;
  emailWarning?: string;
}

function generateClientStrongPassword(length = 14): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "@#$%&*!?";
  const all = upper + lower + digits + symbols;

  const pick = (pool: string) => pool[Math.floor(Math.random() * pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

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

export function AdminAdminsView({
  currentAdminId,
  initialAdmins,
  institutions,
}: AdminAdminsViewProps) {
  const router = useRouter();
  const [admins, setAdmins] = useState<AdminAccountItem[]>(initialAdmins);
  const [searchQuery, setSearchQuery] = useState("");

  const defaultInstCode =
    institutions.find((i) => i.code === "INST-001")?.code || institutions[0]?.code || "INST-001";

  // Create form state
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [institutionId, setInstitutionId] = useState(defaultInstCode);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [sendEmail, setSendEmail] = useState(true);
  const [creating, setCreating] = useState(false);

  // Feedback & credentials notice
  const [formError, setFormError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedAdminCredentials | null>(null);
  const [copiedField, setCopiedField] = useState<"email" | "password" | null>(null);

  // Reset password modal state
  const [resetTarget, setResetTarget] = useState<AdminAccountItem | null>(null);
  const [resetCustomPassword, setResetCustomPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetMustChange, setResetMustChange] = useState(false);
  const [busyAdminId, setBusyAdminId] = useState<string | null>(null);

  const institutionMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const inst of institutions) {
      map.set(inst.code, inst.name);
    }
    return map;
  }, [institutions]);

  const filteredAdmins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return admins;
    return admins.filter((item) => {
      const instName = institutionMap.get(item.institutionId)?.toLowerCase() ?? "";
      return (
        item.name.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.institutionId.toLowerCase().includes(q) ||
        instName.includes(q)
      );
    });
  }, [admins, searchQuery, institutionMap]);

  async function copyText(value: string, field: "email" | "password") {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard blocked
    }
  }

  async function handleCreateAdmin(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setActionMessage(null);
    setCreating(true);

    const res = await provisionAdminAccount({
      name,
      email,
      password,
      institutionId,
      mustChangePassword,
      sendEmail,
    });

    setCreating(false);

    if (!res.success || !res.adminAccount || !res.issuedPassword) {
      setFormError(res.error || "Unable to create administrator account.");
      return;
    }

    setAdmins((prev) => [res.adminAccount!, ...prev]);
    setIssuedCredentials({
      mode: "created",
      email: res.adminAccount.email,
      password: res.issuedPassword,
      emailSent: res.emailSent,
      emailSkipped: res.emailSkipped,
      emailWarning: res.emailWarning,
    });
    setName("");
    setEmail("");
    setPassword("");
    router.refresh();
  }

  async function handleResetPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setBusyAdminId(resetTarget.id);
    setActionMessage(null);

    const res = await resetAdminAccountPassword({
      targetAdminId: resetTarget.id,
      customPassword: resetCustomPassword.trim() || undefined,
      mustChangePassword: resetMustChange,
    });

    setBusyAdminId(null);

    if (!res.success || !res.issuedPassword || !res.adminEmail) {
      setActionMessage({ type: "err", text: res.error || "Failed to reset password." });
      return;
    }

    setIssuedCredentials({
      mode: "reset",
      email: res.adminEmail,
      password: res.issuedPassword,
    });
    setResetTarget(null);
    setResetCustomPassword("");
    router.refresh();
  }

  async function handleToggleSuspend(item: AdminAccountItem) {
    const nextSuspend = !item.isSuspended;
    if (
      nextSuspend &&
      !window.confirm(`Suspend administrator access for ${item.email}?`)
    ) {
      return;
    }
    setBusyAdminId(item.id);
    setActionMessage(null);

    const res = await toggleAdminSuspension({
      targetAdminId: item.id,
      suspend: nextSuspend,
    });

    setBusyAdminId(null);

    if (!res.success) {
      setActionMessage({ type: "err", text: res.error || "Unable to update status." });
      return;
    }

    setAdmins((prev) =>
      prev.map((a) => (a.id === item.id ? { ...a, isSuspended: nextSuspend } : a))
    );
    setActionMessage({
      type: "ok",
      text: nextSuspend
        ? `Suspended administrator ${item.email}.`
        : `Restored administrator ${item.email}.`,
    });
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="rounded-2xl border border-[#eee7e0] bg-[#fffcf8] p-6 shadow-2xs">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#eee7e0] bg-white px-3 py-1 text-xs font-semibold text-[#2d2038]">
          <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
          System Administration Access
        </div>
        <h1 className="mt-2 font-heading text-2xl font-bold tracking-tight text-[#2d2038]">
          Administrator Accounts
        </h1>
        <p className="mt-1 text-sm text-[#6b5f73]">
          Provision new System Administrator credentials (ID &amp; password), rotate passwords,
          and monitor 2FA readiness across your institution.
        </p>
      </div>

      {/* One-time Credentials Notice */}
      {issuedCredentials && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-5 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                {issuedCredentials.mode === "created"
                  ? "Administrator Account Created"
                  : "Administrator Password Reset"}
              </p>
              <p className="mt-1 text-xs text-emerald-800">
                Share these credentials securely. All administrator logins also require 2FA
                verification (email OTP or TOTP).
                {issuedCredentials.emailSent
                  ? " A welcome email was also dispatched."
                  : issuedCredentials.emailSkipped
                  ? " Email delivery was skipped/not configured."
                  : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIssuedCredentials(null)}
              className="self-start rounded-lg p-1 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Admin Email ID
                </p>
                <p className="truncate font-mono text-xs font-semibold text-stone-900">
                  {issuedCredentials.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(issuedCredentials.email, "email")}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer shrink-0"
              >
                {copiedField === "email" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Password
                </p>
                <p className="truncate font-mono text-xs font-semibold text-stone-900">
                  {issuedCredentials.password}
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText(issuedCredentials.password, "password")}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer shrink-0"
              >
                {copiedField === "password" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {actionMessage && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            actionMessage.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {actionMessage.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Create Admin Form */}
        <div className="lg:col-span-5 rounded-2xl border border-[#eee7e0] bg-[#fffcf8] p-6 shadow-2xs">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2d2038] text-white">
              <UserPlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-heading text-base font-bold text-[#2d2038]">
                Create Administrator
              </h2>
              <p className="text-xs text-[#6b5f73]">
                Set login email ID &amp; password for a peer admin
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateAdmin} className="space-y-4">
            {formError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {formError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#2d2038] mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Priya Sharma"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-[#e4dbd2] bg-white px-3.5 py-2 text-sm text-[#2d2038] focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2d2038] mb-1">
                Admin Email ID *
              </label>
              <input
                type="email"
                required
                placeholder="e.g. admin.ops@university.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-[#e4dbd2] bg-white px-3.5 py-2 text-sm text-[#2d2038] focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-[#2d2038]">
                  Password *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generateClientStrongPassword(14));
                    setShowPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                  Generate Strong Password
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="Min 8 chars, upper, lower, digit & symbol"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-[#e4dbd2] bg-white pl-3.5 pr-10 py-2 text-sm text-[#2d2038] focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2d2038] mb-1">
                Institution
              </label>
              <select
                value={institutionId}
                onChange={(e) => setInstitutionId(e.target.value)}
                className="w-full rounded-xl border border-[#e4dbd2] bg-white px-3.5 py-2 text-sm text-[#2d2038] focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              >
                {institutions.map((inst) => (
                  <option key={inst.code} value={inst.code}>
                    {inst.name} ({inst.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2.5 text-xs text-[#4b3f54] cursor-pointer">
                <input
                  type="checkbox"
                  checked={mustChangePassword}
                  onChange={(e) => setMustChangePassword(e.target.checked)}
                  className="h-4 w-4 rounded border-[#d6ccc2]"
                />
                Require password change on first login
              </label>
              <label className="flex items-center gap-2.5 text-xs text-[#4b3f54] cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendEmail}
                  onChange={(e) => setSendEmail(e.target.checked)}
                  className="h-4 w-4 rounded border-[#d6ccc2]"
                />
                Email credentials to new administrator
              </label>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2d2038] hover:bg-[#3c2c4a] px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              {creating ? "Creating Admin Account..." : "Create Admin Account"}
            </button>
          </form>
        </div>

        {/* Right: Admin Directory */}
        <div className="lg:col-span-7 rounded-2xl border border-[#eee7e0] bg-[#fffcf8] p-6 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="font-heading text-base font-bold text-[#2d2038]">
                Active &amp; Suspended Administrators ({admins.length})
              </h2>
              <p className="text-xs text-[#6b5f73]">
                Manage peer administrator credentials and access status
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search name or email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-[#e4dbd2] bg-white pl-8 pr-3 py-1.5 text-xs text-[#2d2038] focus:outline-none focus:ring-2 focus:ring-amber-500/30"
              />
            </div>
          </div>

          <div className="space-y-3">
            {filteredAdmins.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#e4dbd2] p-8 text-center text-xs text-[#6b5f73]">
                No administrator accounts match your search.
              </p>
            ) : (
              filteredAdmins.map((item) => {
                const isSelf = item.id === currentAdminId;
                const isBusy = busyAdminId === item.id;

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[#eee7e0] bg-white p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#2d2038] truncate">{item.name}</p>
                        {isSelf && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                            You
                          </span>
                        )}
                        {item.isSuspended ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-semibold">
                            Suspended
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
                            Active
                          </span>
                        )}
                        {item.twoFactorEnabled ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 text-[10px] font-semibold">
                            <ShieldCheck className="h-3 w-3 text-emerald-600" />
                            TOTP 2FA
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 text-[10px] font-medium">
                            <ShieldAlert className="h-3 w-3 text-amber-600" />
                            Email OTP 2FA
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-[#6b5f73] truncate">{item.email}</p>
                      <p className="text-[11px] text-stone-500">
                        {institutionMap.get(item.institutionId) || item.institutionId} · Last login:{" "}
                        {formatDate(item.lastLoginAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setResetTarget(item);
                          setResetCustomPassword("");
                          setResetMustChange(false);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4dbd2] bg-white hover:bg-stone-50 px-3 py-1.5 text-xs font-semibold text-[#2d2038] cursor-pointer"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Reset Password
                      </button>

                      {!isSelf && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleSuspend(item)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                            item.isSuspended
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              : "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                          }`}
                        >
                          {item.isSuspended ? (
                            <>
                              <RotateCcw className="h-3.5 w-3.5" />
                              Restore
                            </>
                          ) : (
                            <>
                              <Ban className="h-3.5 w-3.5" />
                              Suspend
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 backdrop-blur-xs p-4"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#eee7e0] bg-white p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-heading text-base font-bold text-[#2d2038]">
                  Reset Administrator Password
                </h3>
                <p className="text-xs text-[#6b5f73] mt-0.5">{resetTarget.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-[#2d2038]">
                    New Password (leave blank to auto-generate)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetCustomPassword(generateClientStrongPassword(14));
                      setShowResetPassword(true);
                    }}
                    className="text-[11px] font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
                  >
                    Generate
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showResetPassword ? "text" : "password"}
                    placeholder="Enter custom password or leave blank"
                    value={resetCustomPassword}
                    onChange={(e) => setResetCustomPassword(e.target.value)}
                    className="w-full rounded-xl border border-[#e4dbd2] pl-3.5 pr-10 py-2 text-sm text-[#2d2038] focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
                  >
                    {showResetPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#4b3f54] cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetMustChange}
                  onChange={(e) => setResetMustChange(e.target.checked)}
                  className="h-4 w-4 rounded border-[#d6ccc2]"
                />
                Require password change on next login
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-xl border border-stone-200 px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAdminId === resetTarget.id}
                  className="rounded-xl bg-[#2d2038] hover:bg-[#3c2c4a] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                >
                  {busyAdminId === resetTarget.id ? "Resetting..." : "Confirm Reset"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
