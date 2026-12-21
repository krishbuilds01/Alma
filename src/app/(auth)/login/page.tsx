"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { AuthInput } from "../_components/auth-input";

const WORKSPACE_PREVIEWS = [
  {
    id: "student",
    title: "Students",
    summary: "Compare verified alumni with open seats, schedule sessions, and track shared goals.",
  },
  {
    id: "alumni",
    title: "Alumni mentors",
    summary: "Review intro requests, cap active mentees, and keep personal contact details private.",
  },
  {
    id: "staff",
    title: "University coordinators",
    summary: "Verify alumni credentials, spot stalled pairings early, and export cohort reports.",
  },
] as const;

export default function LoginPage() {
  const router = useRouter();

  const [view, setView] = useState<"login" | "forgot-password" | "admin-2fa">("login");
  const [selectedRolePreview, setSelectedRolePreview] = useState<"student" | "alumni" | "staff">(
    "student"
  );

  // Admin mandatory 2FA challenge state
  const [admin2faMethod, setAdmin2faMethod] = useState<"totp" | "email_otp">("email_otp");
  const [admin2faEmail, setAdmin2faEmail] = useState("");
  const [admin2faCode, setAdmin2faCode] = useState("");
  const [admin2faNotice, setAdmin2faNotice] = useState("");

  // Login method tab: "password" or "otp"
  const [loginMethod, setLoginMethod] = useState<"password" | "otp">("password");

  // Form field states
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // OTP Login states
  const [loginOtpStep, setLoginOtpStep] = useState<1 | 2>(1);
  const [loginOtp, setLoginOtp] = useState("");

  // Forgot Password states
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [forgotOtp, setForgotOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);

  // UI state
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [resendNotification, setResendNotification] = useState(false);

  const handleSwitchTab = (tab: "password" | "otp") => {
    setLoginMethod(tab);
    setErrorMessage("");
    setSuccessMessage("");
    setLoginOtpStep(1);
    setLoginOtp("");
  };

  const handleSwitchToForgotPassword = () => {
    setView("forgot-password");
    setErrorMessage("");
    setSuccessMessage("");
    setForgotStep(1);
    setForgotOtp("");
    setNewPassword("");
    setConfirmPassword("");
  };

  const handleBackToLogin = () => {
    setView("login");
    setErrorMessage("");
    setSuccessMessage("");
  };

  const applyAuthSuccessNavigation = (
    data: {
      requiresAdmin2fa?: boolean;
      method?: string;
      email?: string;
      devNotice?: string;
      user?: { role?: string; terminationPending?: boolean };
    },
    fallbackEmail: string
  ) => {
    if (data.requiresAdmin2fa) {
      setAdmin2faMethod(data.method === "totp" ? "totp" : "email_otp");
      setAdmin2faEmail(data.email || fallbackEmail.toLowerCase());
      setAdmin2faCode("");
      setAdmin2faNotice(
        data.devNotice ||
          (data.method === "totp"
            ? "Enter the 6-digit code from your authenticator app."
            : `We sent a 6-digit security verification code to ${data.email || fallbackEmail}.`)
      );
      setView("admin-2fa");
      setIsLoading(false);
      return;
    }

    if (data.user?.terminationPending) {
      router.push("/account-notice");
      return;
    }

    const role = String(data.user?.role || "").toLowerCase();
    if (role === "administrator" || role === "admin") {
      router.push("/admin");
    } else if (role === "alumni" || role === "mentor" || role === "alumni_mentor") {
      router.push("/mentor/dashboard");
    } else if (role === "alumni_relations_officer" || role === "placement_officer") {
      router.push("/officer");
    } else {
      router.push("/student/dashboard");
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage("Please enter both your email and password.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail.toLowerCase(),
          password,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMessage(data.error || "Unable to sign in. Please verify your credentials.");
        setIsLoading(false);
        return;
      }

      applyAuthSuccessNavigation(data, email.trim());
    } catch (err) {
      console.error("Login submission error:", err);
      setErrorMessage("Network error. Please try again.");
      setIsLoading(false);
    }
  };

  const handleSendLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@") || !trimmedEmail.includes(".")) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/v1/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail.toLowerCase(),
          purpose: "login",
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMessage(data.error || "Unable to send sign-in code.");
        setIsLoading(false);
        return;
      }

      setLoginOtpStep(2);
      setSuccessMessage(`We sent a 6-digit sign-in code to ${trimmedEmail}.`);
    } catch {
      setErrorMessage("Network error while sending code. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    const cleanOtp = loginOtp.trim();
    if (cleanOtp.length !== 6) {
      setErrorMessage("Please enter the 6-digit sign-in code.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/v1/auth/login-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: cleanOtp,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMessage(data.error || "Invalid verification code.");
        setIsLoading(false);
        return;
      }

      applyAuthSuccessNavigation(data, email.trim());
    } catch {
      setErrorMessage("Network error while signing in with code.");
      setIsLoading(false);
    }
  };

  const handleResendLoginOtp = async () => {
    setErrorMessage("");
    try {
      const response = await fetch("/api/v1/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          purpose: "login",
        }),
      });

      if (response.ok) {
        setResendNotification(true);
        setTimeout(() => setResendNotification(false), 5000);
      } else {
        const data = await response.json().catch(() => ({}));
        setErrorMessage(data.error || "Could not resend code.");
      }
    } catch {
      setErrorMessage("Network error. Please try again.");
    }
  };

  const handleVerifyAdmin2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    const cleanCode = admin2faCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setErrorMessage("Please enter the 6-digit Administrator verification code.");
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch("/api/v1/auth/admin-verify-2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", code: cleanCode }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setErrorMessage(data.error || "Invalid verification code.");
        setIsLoading(false);
        return;
      }

      router.push("/admin");
    } catch {
      setErrorMessage("Network error during 2FA verification.");
      setIsLoading(false);
    }
  };

  const handleResendAdmin2fa = async () => {
    setErrorMessage("");
    setSuccessMessage("");
    try {
      const response = await fetch("/api/v1/auth/admin-verify-2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend" }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setErrorMessage(data.error || "Unable to resend verification code.");
        return;
      }
      setSuccessMessage(data.devNotice || "A fresh 6-digit security code was sent to your email.");
    } catch {
      setErrorMessage("Network error resending verification code.");
    }
  };

  const handleSendForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@") || !trimmedEmail.includes(".")) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/v1/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail.toLowerCase(),
          purpose: "reset-password",
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMessage(data.error || "Unable to send password reset code.");
        setIsLoading(false);
        return;
      }

      setForgotStep(2);
      setSuccessMessage(`We sent a 6-digit password reset code to ${trimmedEmail}.`);
    } catch {
      setErrorMessage("Network error while requesting reset code.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    const cleanOtp = forgotOtp.trim();
    if (cleanOtp.length !== 6) {
      setErrorMessage("Please enter the 6-digit verification code.");
      return;
    }

    if (newPassword.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("Passwords do not match. Please re-enter.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/v1/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: cleanOtp,
          newPassword,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMessage(data.error || "Unable to reset password.");
        setIsLoading(false);
        return;
      }

      setView("login");
      setLoginMethod("password");
      setPassword("");
      setSuccessMessage("Your password was updated. Sign in with your new password below.");
    } catch {
      setErrorMessage("Network error while resetting password.");
    } finally {
      setIsLoading(false);
    }
  };

  const activePreview =
    WORKSPACE_PREVIEWS.find((item) => item.id === selectedRolePreview) ?? WORKSPACE_PREVIEWS[0];

  const viewKey =
    view === "login"
      ? `login-${loginMethod}-${loginOtpStep}`
      : view === "forgot-password"
      ? `forgot-${forgotStep}`
      : "admin-2fa";

  return (
    <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
      {/* Left Editorial Context & Interactive Workspace Preview */}
      <div
        style={{ "--stagger": 0 } as React.CSSProperties}
        className="alma-enter lg:col-span-5 space-y-6 order-2 lg:order-1"
      >
        <div className="space-y-3">
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-deep leading-[1.1] tracking-tight">
            Sign in to your mentoring workspace.
          </h1>
          <p className="text-sm text-body leading-relaxed max-w-md">
            Sign in with your password or request a one-time verification code sent straight to your email.
          </p>
        </div>

        <div className="rounded-2xl bg-white/85 border border-[#E6DDD0] p-5 space-y-4">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Role access overview">
            {WORKSPACE_PREVIEWS.map((item) => {
              const active = item.id === selectedRolePreview;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedRolePreview(item.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors active:scale-95 ${
                    active
                      ? "bg-deep text-parchment"
                      : "bg-parchment text-body hover:text-deep"
                  }`}
                >
                  {item.title}
                </button>
              );
            })}
          </div>

          <p key={activePreview.id} className="alma-step-enter text-sm text-deep leading-relaxed">
            {activePreview.summary}
          </p>
        </div>
      </div>

      {/* Right Interactive Auth Card */}
      <div
        style={{ "--stagger": 1 } as React.CSSProperties}
        className="alma-enter lg:col-span-7 order-1 lg:order-2 flex justify-center lg:justify-end"
      >
        <div className="max-w-md w-full bg-white text-deep rounded-2xl border border-[#E6DDD0] shadow-xs p-7 sm:p-8">
          {/* Global Alerts */}
          {errorMessage && (
            <div className="alma-step-enter flex items-start gap-2 p-3 mb-5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="alma-step-enter flex items-start gap-2 p-3 mb-5 bg-parchment border border-primary-300 rounded-xl text-xs text-deep">
              <CheckCircle2 className="w-4 h-4 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{successMessage}</span>
            </div>
          )}

          {resendNotification && (
            <div className="alma-step-enter flex items-start gap-2 p-3 mb-5 bg-parchment border border-primary-300 rounded-xl text-xs text-deep">
              <CheckCircle2 className="w-4 h-4 text-primary-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>A fresh verification code was sent to your email.</span>
            </div>
          )}

          <div key={viewKey} className="alma-step-enter">
            {view === "admin-2fa" ? (
              <div className="flex flex-col">
                <p className="text-xs font-medium text-primary-700">Administrator verification</p>
                <h2 className="font-serif text-2xl font-semibold text-deep mt-1 mb-1">
                  Verify your identity.
                </h2>
                <p className="text-sm text-body mb-5 leading-relaxed">
                  {admin2faNotice ||
                    (admin2faMethod === "totp"
                      ? "Enter the 6-digit code from your authenticator app."
                      : `Enter the 6-digit verification code sent to ${admin2faEmail}.`)}
                </p>

                <form onSubmit={handleVerifyAdmin2fa} className="flex flex-col gap-4">
                  <AuthInput
                    id="admin-2fa-code"
                    label={
                      admin2faMethod === "totp"
                        ? "6-digit authenticator code"
                        : "6-digit email security code"
                    }
                    type="text"
                    placeholder="123456"
                    maxLength={6}
                    value={admin2faCode}
                    onChange={(e) => setAdmin2faCode(e.target.value.replace(/\D/g, ""))}
                    icon={<ShieldCheck className="w-4 h-4" />}
                    className="tracking-[0.28em] font-mono text-center text-base"
                    autoFocus
                    required
                  />

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Verifying...</span>
                      </>
                    ) : (
                      <>
                        <span>Enter admin portal</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>

                  <div className="flex items-center justify-between text-xs text-body pt-1">
                    {admin2faMethod === "email_otp" ? (
                      <button
                        type="button"
                        onClick={handleResendAdmin2fa}
                        className="hover:text-deep font-medium"
                      >
                        Resend email code
                      </button>
                    ) : (
                      <span className="text-body/75">Authenticator TOTP active</span>
                    )}
                    <button
                      type="button"
                      onClick={handleBackToLogin}
                      className="hover:text-deep inline-flex items-center gap-1 font-medium"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Back to sign in</span>
                    </button>
                  </div>
                </form>
              </div>
            ) : view === "forgot-password" ? (
              <div className="flex flex-col">
                <p className="text-xs font-medium text-primary-700">Account recovery</p>
                <h2 className="font-serif text-2xl font-semibold text-deep mt-1 mb-1">
                  Reset your password.
                </h2>
                <p className="text-sm text-body mb-5 leading-relaxed">
                  {forgotStep === 1
                    ? "Enter your registered Alma email to receive a reset code."
                    : `Enter the code sent to ${email} and choose a new password.`}
                </p>

                {forgotStep === 1 ? (
                  <form onSubmit={handleSendForgotOtp} className="flex flex-col gap-4">
                    <AuthInput
                      id="forgot-email"
                      label="Registered email address"
                      type="email"
                      placeholder="aarav@university.edu"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      icon={<Mail className="w-4 h-4" />}
                      autoFocus
                      required
                    />

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Sending code...</span>
                        </>
                      ) : (
                        <>
                          <span>Send reset code</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleBackToLogin}
                      className="inline-flex items-center justify-center gap-1.5 text-xs text-body hover:text-deep pt-1 font-medium"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Back to sign in</span>
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleResetPassword} className="flex flex-col gap-3.5">
                    <AuthInput
                      id="forgot-otp"
                      label="6-digit verification code"
                      type="text"
                      placeholder="123456"
                      maxLength={6}
                      value={forgotOtp}
                      onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, ""))}
                      icon={<ShieldCheck className="w-4 h-4" />}
                      className="tracking-[0.28em] font-mono text-center text-base"
                      autoFocus
                      required
                    />

                    <AuthInput
                      id="forgot-new-password"
                      label="New password"
                      type={showNewPassword ? "text" : "password"}
                      placeholder="At least 8 characters"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      icon={<Lock className="w-4 h-4" />}
                      rightIcon={
                        showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />
                      }
                      rightIconLabel={showNewPassword ? "Hide password" : "Show password"}
                      onRightIconClick={() => setShowNewPassword(!showNewPassword)}
                      required
                    />

                    <AuthInput
                      id="forgot-confirm-password"
                      label="Confirm new password"
                      type={showNewPassword ? "text" : "password"}
                      placeholder="Re-type new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      icon={<Lock className="w-4 h-4" />}
                      required
                    />

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-1 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Updating password...</span>
                        </>
                      ) : (
                        <>
                          <span>Set new password</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>

                    <div className="flex items-center justify-between text-xs text-body pt-1">
                      <button
                        type="button"
                        onClick={handleSendForgotOtp}
                        className="hover:text-deep font-medium"
                      >
                        Resend code
                      </button>
                      <button
                        type="button"
                        onClick={handleBackToLogin}
                        className="hover:text-deep font-medium"
                      >
                        Back to sign in
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <div className="flex flex-col">
                <h2 className="font-serif text-2xl sm:text-[26px] font-semibold text-deep">
                  Welcome back to Alma.
                </h2>
                <p className="text-sm text-body mt-1 mb-5">
                  Choose a sign-in method to continue.
                </p>

                {/* Animated Sliding Segmented Control */}
                <div className="relative grid grid-cols-2 p-1 rounded-xl bg-parchment border border-[#E6DDD0] mb-5">
                  <span
                    aria-hidden="true"
                    className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-lg bg-white border border-[#E6DDD0]/80 shadow-2xs transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                    style={{
                      transform:
                        loginMethod === "otp" ? "translateX(100%)" : "translateX(0%)",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleSwitchTab("password")}
                    className={`relative z-10 py-2 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-colors duration-150 ${
                      loginMethod === "password"
                        ? "text-deep font-semibold"
                        : "text-body hover:text-deep font-medium"
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                    <span>Password</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchTab("otp")}
                    className={`relative z-10 py-2 rounded-lg text-xs flex items-center justify-center gap-1.5 transition-colors duration-150 ${
                      loginMethod === "otp"
                        ? "text-deep font-semibold"
                        : "text-body hover:text-deep font-medium"
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
                    <span>Email Code (OTP)</span>
                  </button>
                </div>

                {loginMethod === "password" ? (
                  <form onSubmit={handlePasswordLogin} className="flex flex-col gap-3.5">
                    <AuthInput
                      id="login-email"
                      label="Email address"
                      type="email"
                      placeholder="name@university.edu"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errorMessage) setErrorMessage("");
                      }}
                      icon={<Mail className="w-4 h-4" />}
                      autoFocus
                      required
                    />

                    <div>
                      <AuthInput
                        id="login-password"
                        label="Password"
                        type={showPassword ? "text" : "password"}
                        placeholder="••••••••••••"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (errorMessage) setErrorMessage("");
                        }}
                        icon={<Lock className="w-4 h-4" />}
                        rightIcon={
                          showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )
                        }
                        rightIconLabel={showPassword ? "Hide password" : "Show password"}
                        onRightIconClick={() => setShowPassword(!showPassword)}
                        required
                      />
                      <div className="flex justify-end mt-1.5">
                        <button
                          type="button"
                          onClick={handleSwitchToForgotPassword}
                          className="text-xs text-body hover:text-primary-700 font-medium"
                        >
                          Forgot password?
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-1 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Signing in...</span>
                        </>
                      ) : (
                        <>
                          <span>Sign in with password</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </form>
                ) : loginOtpStep === 1 ? (
                  <form onSubmit={handleSendLoginOtp} className="flex flex-col gap-3.5">
                    <AuthInput
                      id="otp-login-email"
                      label="Email address"
                      type="email"
                      placeholder="name@university.edu"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errorMessage) setErrorMessage("");
                      }}
                      icon={<Mail className="w-4 h-4" />}
                      autoFocus
                      required
                    />

                    <p className="text-xs text-body">
                      We&apos;ll send a 6-digit one-time code to this address for passwordless sign-in.
                    </p>

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-1 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Sending code...</span>
                        </>
                      ) : (
                        <>
                          <span>Send login code</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyLoginOtp} className="flex flex-col gap-3.5">
                    <div className="p-3 bg-parchment border border-[#E6DDD0] rounded-xl text-xs text-deep flex items-center justify-between">
                      <span className="truncate font-medium">{email}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setLoginOtpStep(1);
                          setLoginOtp("");
                        }}
                        className="text-primary-700 hover:underline font-semibold shrink-0 ml-2"
                      >
                        Change
                      </button>
                    </div>

                    <AuthInput
                      id="otp-login-code"
                      label="6-digit sign-in code"
                      type="text"
                      placeholder="123456"
                      maxLength={6}
                      value={loginOtp}
                      onChange={(e) => setLoginOtp(e.target.value.replace(/\D/g, ""))}
                      icon={<ShieldCheck className="w-4 h-4" />}
                      className="tracking-[0.28em] font-mono text-center text-base"
                      autoFocus
                      required
                    />

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-1 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Verifying...</span>
                        </>
                      ) : (
                        <>
                          <span>Verify &amp; sign in</span>
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>

                    <div className="flex items-center justify-between text-xs text-body pt-1">
                      <button
                        type="button"
                        onClick={handleResendLoginOtp}
                        className="hover:text-deep font-medium"
                      >
                        Send a new code
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchTab("password")}
                        className="hover:text-deep font-medium"
                      >
                        Use password instead
                      </button>
                    </div>
                  </form>
                )}

                <div className="mt-6 pt-5 border-t border-[#EEE6DA] flex items-center justify-between text-xs text-body">
                  <span>Don&apos;t have an account yet?</span>
                  <Link
                    href="/register"
                    className="text-primary-700 hover:text-primary-800 font-semibold inline-flex items-center gap-1 group"
                  >
                    <span>Register</span>
                    <ArrowRight
                      className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
