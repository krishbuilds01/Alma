"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import {
  beginAdminTotpEnrollment,
  confirmAdminTotpEnrollment,
  disableAdminTotp,
  updateAdminPassword,
} from "@/actions/admin";

interface AdminSecurityViewProps {
  admin: {
    name: string;
    email: string;
    twoFactorEnabled: boolean;
    lastLoginAt: string | null;
  };
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "Not recorded yet";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function AdminSecurityView({ admin }: AdminSecurityViewProps) {
  const router = useRouter();
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(admin.twoFactorEnabled);

  // TOTP Enrollment state
  const [pendingSecret, setPendingSecret] = useState<string | null>(null);
  const [pendingOtpauthUrl, setPendingOtpauthUrl] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [enrolling, setEnrolling] = useState(false);
  const [copiedKey, setCopiedKey] = useState<"secret" | "uri" | null>(null);

  // Disable TOTP state
  const [disablePassword, setDisablePassword] = useState("");
  const [disabling, setDisabling] = useState(false);
  const [totpNotice, setTotpNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Admin password rotation state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  async function copyValue(value: string, key: "secret" | "uri") {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setTotpNotice({ type: "err", text: "Unable to copy automatically; copy the key manually." });
    }
  }

  async function handleStartEnrollment() {
    if (enrolling) return;
    setEnrolling(true);
    setTotpNotice(null);

    try {
      const result = await beginAdminTotpEnrollment();
      if (!result.success || !result.secret || !result.otpauthUrl) {
        setTotpNotice({
          type: "err",
          text: result.error || "Unable to initiate authenticator enrollment.",
        });
        return;
      }

      setPendingSecret(result.secret);
      setPendingOtpauthUrl(result.otpauthUrl);
    } catch {
      setTotpNotice({ type: "err", text: "Unexpected error starting TOTP setup." });
    } finally {
      setEnrolling(false);
    }
  }

  async function handleConfirmEnrollment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (enrolling) return;

    setEnrolling(true);
    setTotpNotice(null);

    try {
      const result = await confirmAdminTotpEnrollment(totpCode.trim());
      if (!result.success) {
        setTotpNotice({
          type: "err",
          text: result.error || "Invalid verification code. Please check your authenticator clock.",
        });
        return;
      }

      setTwoFactorEnabled(true);
      setPendingSecret(null);
      setPendingOtpauthUrl(null);
      setTotpCode("");
      setTotpNotice({
        type: "ok",
        text: "Authenticator app (TOTP) is now active for your administrator logins.",
      });
      router.refresh();
    } catch {
      setTotpNotice({ type: "err", text: "Failed to verify authenticator code." });
    } finally {
      setEnrolling(false);
    }
  }

  async function handleDisableTotp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabling) return;

    setDisabling(true);
    setTotpNotice(null);

    try {
      const result = await disableAdminTotp(disablePassword);
      if (!result.success) {
        setTotpNotice({
          type: "err",
          text: result.error || "Unable to disable authenticator app.",
        });
        return;
      }

      setTwoFactorEnabled(false);
      setDisablePassword("");
      setTotpNotice({
        type: "ok",
        text: "Authenticator app disabled. Mandatory Resend Email 2FA remains enforced on login.",
      });
      router.refresh();
    } catch {
      setTotpNotice({ type: "err", text: "Failed to disable TOTP." });
    } finally {
      setDisabling(false);
    }
  }

  async function handleUpdatePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (updatingPassword) return;

    setPasswordNotice(null);

    if (newPassword !== confirmPassword) {
      setPasswordNotice({ type: "err", text: "New password confirmation does not match." });
      return;
    }

    setUpdatingPassword(true);

    try {
      const result = await updateAdminPassword({
        currentPassword,
        newPassword,
      });

      if (!result.success) {
        setPasswordNotice({
          type: "err",
          text: result.error || "Unable to update administrator password.",
        });
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNotice({
        type: "ok",
        text: "Administrator password updated successfully.",
      });
    } catch {
      setPasswordNotice({ type: "err", text: "Unexpected error updating password." });
    } finally {
      setUpdatingPassword(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[#eee7e0] bg-white p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-heading text-2xl font-semibold tracking-tight text-[#2d2038]">
              Administrator Security & 2FA
            </h1>
            <p className="mt-1 text-sm text-[#57505f]">
              Two-factor verification is strictly required on every administrator sign-in. Enroll an
              authenticator app or rotate your primary credential here.
            </p>
          </div>
          <div className="rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-4 py-2 text-xs">
            <p className="font-medium text-[#2d2038]">{admin.email}</p>
            <p className="text-[#57505f]">Last login: {formatDateTime(admin.lastLoginAt)}</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* TOTP Card */}
        <section className="space-y-4 rounded-2xl border border-[#eee7e0] bg-white p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-5 w-5 text-[#d96b0b]" />
              <div>
                <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                  Two-factor authentication
                </h2>
                <p className="text-xs text-[#57505f]">
                  {twoFactorEnabled
                    ? "Authenticator app (TOTP) is active"
                    : "Email OTP fallback is active until TOTP is enrolled"}
                </p>
              </div>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                twoFactorEnabled
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {twoFactorEnabled ? "TOTP Enabled" : "Email 2FA"}
            </span>
          </div>

          {totpNotice && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                totpNotice.type === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              {totpNotice.type === "ok" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{totpNotice.text}</span>
            </div>
          )}

          {!twoFactorEnabled ? (
            !pendingSecret ? (
              <div className="space-y-4 rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-4 text-xs text-[#57505f]">
                <p>
                  Pair Google Authenticator, Microsoft Authenticator, 1Password, or Authy with your
                  administrator account so login codes stay accessible even if email delivery is
                  delayed.
                </p>
                <button
                  type="button"
                  disabled={enrolling}
                  onClick={handleStartEnrollment}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2d2038] px-4 py-2 text-xs font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#fb923c]" />
                  <span>{enrolling ? "Preparing key..." : "Generate authenticator key"}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4 rounded-xl border border-[#fed7aa] bg-[#fff7ed]/60 p-4">
                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-[#2d2038]">
                    Step 1 — Add this setup key to your authenticator app
                  </p>
                  <p className="text-[#57505f]">
                    Choose &ldquo;Enter a setup key&rdquo; (time-based / 6 digits) and paste the
                    secret below:
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#fed7aa] bg-white px-3 py-2">
                  <code className="break-all font-mono text-xs font-semibold text-[#2d2038]">
                    {pendingSecret}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyValue(pendingSecret, "secret")}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#eee7e0] px-2 py-1 text-[11px] font-medium text-[#2d2038] hover:bg-[#fffcf8]"
                  >
                    {copiedKey === "secret" ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy key</span>
                      </>
                    )}
                  </button>
                </div>

                {pendingOtpauthUrl && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#eee7e0] bg-white px-3 py-2 text-[11px] text-[#57505f]">
                    <span className="truncate font-mono">{pendingOtpauthUrl}</span>
                    <button
                      type="button"
                      onClick={() => copyValue(pendingOtpauthUrl, "uri")}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#eee7e0] px-2 py-1 text-[11px] font-medium text-[#2d2038] hover:bg-[#fffcf8]"
                    >
                      {copiedKey === "uri" ? "Copied URI" : "Copy URI"}
                    </button>
                  </div>
                )}

                <form onSubmit={handleConfirmEnrollment} className="space-y-3">
                  <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
                    <span>Step 2 — Enter 6-digit authenticator code to activate</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="123456"
                      className="w-full rounded-xl border border-[#eee7e0] bg-white px-3 py-2 font-mono text-sm tracking-widest text-[#2d2038] focus:border-[#f97316] focus:outline-none"
                    />
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={enrolling || totpCode.length !== 6}
                      className="rounded-xl bg-[#2d2038] px-4 py-2 text-xs font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60"
                    >
                      {enrolling ? "Verifying..." : "Verify & enable authenticator"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingSecret(null);
                        setPendingOtpauthUrl(null);
                        setTotpCode("");
                      }}
                      className="rounded-xl border border-[#eee7e0] bg-white px-3.5 py-2 text-xs font-medium text-[#57505f] hover:text-[#2d2038]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )
          ) : (
            <form
              onSubmit={handleDisableTotp}
              className="space-y-3 rounded-xl border border-[#eee7e0] bg-[#fffcf8] p-4"
            >
              <p className="text-xs text-[#57505f]">
                Disabling your authenticator app falls back automatically to mandatory Resend Email
                OTP codes during administrator login.
              </p>
              <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
                <span>Confirm current password</span>
                <input
                  type="password"
                  required
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Enter your administrator password"
                  className="w-full rounded-xl border border-[#eee7e0] bg-white px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={disabling || !disablePassword}
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
              >
                {disabling ? "Updating..." : "Disable authenticator app"}
              </button>
            </form>
          )}
        </section>

        {/* Admin Password Rotation Card */}
        <section className="space-y-4 rounded-2xl border border-[#eee7e0] bg-white p-6">
          <div className="flex items-center gap-2.5">
            <Lock className="h-5 w-5 text-[#d96b0b]" />
            <div>
              <h2 className="font-heading text-base font-semibold text-[#2d2038]">
                Rotate administrator password
              </h2>
              <p className="text-xs text-[#57505f]">
                Requires at least 10 characters with uppercase, lowercase, and numeric characters.
              </p>
            </div>
          </div>

          {passwordNotice && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                passwordNotice.type === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              {passwordNotice.type === "ok" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{passwordNotice.text}</span>
            </div>
          )}

          <form onSubmit={handleUpdatePassword} className="space-y-3.5">
            <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
              <span>Current password</span>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
              <span>New password</span>
              <input
                type="password"
                required
                minLength={10}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-[#2d2038]">
              <span>Confirm new password</span>
              <input
                type="password"
                required
                minLength={10}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-xl border border-[#eee7e0] bg-[#fffcf8] px-3 py-2 text-sm text-[#2d2038] focus:border-[#f97316] focus:bg-white focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={updatingPassword}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2d2038] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#4c2a54] disabled:opacity-60"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#fb923c]" />
              <span>{updatingPassword ? "Updating password..." : "Update password"}</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
