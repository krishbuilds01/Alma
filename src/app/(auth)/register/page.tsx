"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Eye,
  EyeOff,
  FileCheck2,
  Globe,
  GraduationCap,
  HeartHandshake,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  UploadCloud,
  User,
  Users,
  X,
} from "lucide-react";
import { AuthInput } from "../_components/auth-input";
import { LiveFaceCapture } from "./_components/live-face-capture";

const REGISTER_STEPS = [
  { num: 1, title: "Choose role", detail: "Student or alumni mentor" },
  { num: 2, title: "Institutional email", detail: "Where we send your verification code" },
  { num: 3, title: "Verify code", detail: "6-digit confirmation" },
  { num: 4, title: "Create password", detail: "At least 8 characters" },
  { num: 5, title: "Complete profile", detail: "Interests, role & credentials" },
] as const;

export default function RegisterPage() {
  const router = useRouter();

  const [step, setStep] = useState<number>(1);
  const [role, setRole] = useState<"student" | "alumni">("student");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Student profile fields state
  const [fullName, setFullName] = useState("");
  const [careerInterests, setCareerInterests] = useState("");
  const [rolesExploring, setRolesExploring] = useState("");
  const [industriesCurious, setIndustriesCurious] = useState("");

  // Alumni profile fields state
  const [institutionalId, setInstitutionalId] = useState("");
  const [graduationYear, setGraduationYear] = useState("");
  const [currentRole, setCurrentRole] = useState("");
  const [industry, setIndustry] = useState("");
  const [professionalHeadline, setProfessionalHeadline] = useState("");
  const [mentoringInterests, setMentoringInterests] = useState("");
  const [idProofFile, setIdProofFile] = useState<File | null>(null);
  const [extraDocFile, setExtraDocFile] = useState<File | null>(null);
  const [faceCaptureFile, setFaceCaptureFile] = useState<File | null>(null);
  const [facePreviewUrl, setFacePreviewUrl] = useState<string | null>(null);

  const [errorMessage, setErrorMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [resendNotification, setResendNotification] = useState(false);

  const passwordChecks = useMemo(
    () => [
      { label: "8+ characters", ok: password.length >= 8 },
      { label: "Letter & number", ok: /[A-Za-z]/.test(password) && /\d/.test(password) },
      { label: "Mixed case or symbol", ok: (/[A-Z]/.test(password) && /[a-z]/.test(password)) || /[^A-Za-z0-9]/.test(password) },
    ],
    [password]
  );

  const passwordScore = useMemo(
    () => passwordChecks.filter((c) => c.ok).length,
    [passwordChecks]
  );

  const handleContinueRole = () => {
    setErrorMessage("");
    setStep(2);
  };

  const handleContinueEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@") || !trimmed.includes(".")) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/v1/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMessage(data.error || "Unable to send verification code. Please try again.");
        setIsLoading(false);
        return;
      }

      setStep(3);
    } catch (err) {
      console.error("Send OTP error:", err);
      setErrorMessage("Network error while sending verification code. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    const cleanOtp = otp.trim();
    if (cleanOtp.length !== 6) {
      setErrorMessage("Please enter the 6-digit code sent to your email.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/v1/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), otp: cleanOtp }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMessage(data.error || "Invalid verification code.");
        setIsLoading(false);
        return;
      }

      setStep(4);
    } catch (err) {
      console.error("Verify OTP error:", err);
      setErrorMessage("Network error while verifying code.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setErrorMessage("");
    try {
      const response = await fetch("/api/v1/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });

      if (response.ok) {
        setResendNotification(true);
        setTimeout(() => setResendNotification(false), 5000);
      } else {
        const data = await response.json().catch(() => ({}));
        setErrorMessage(data.error || "Failed to resend code.");
      }
    } catch {
      setErrorMessage("Network error. Could not resend code.");
    }
  };

  const handleContinuePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters long.");
      return;
    }
    setStep(5);
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!fullName.trim()) {
      setErrorMessage("Please enter your full name.");
      return;
    }

    if (role === "alumni" && !idProofFile) {
      setErrorMessage(
        "Please upload your Institutional ID proof document so the officer can verify your request."
      );
      return;
    }

    if (role === "alumni" && !faceCaptureFile) {
      setErrorMessage(
        "Please complete the live camera face capture before submitting your alumni application."
      );
      return;
    }

    setIsLoading(true);

    try {
      const formData = new FormData();
      formData.append("email", email.trim().toLowerCase());
      formData.append("password", password);
      formData.append("role", role);
      formData.append("fullName", fullName.trim());

      if (role === "student") {
        formData.append("careerInterests", careerInterests.trim());
        formData.append("rolesExploring", rolesExploring.trim());
        formData.append("industriesCurious", industriesCurious.trim());
      } else {
        formData.append("institutionalId", institutionalId.trim());
        formData.append("graduationYear", graduationYear.trim());
        formData.append("currentRole", currentRole.trim());
        formData.append("industry", industry.trim());
        formData.append("professionalHeadline", professionalHeadline.trim());
        formData.append("mentoringInterests", mentoringInterests.trim());
        if (idProofFile) formData.append("idProof", idProofFile);
        if (extraDocFile) formData.append("extraDocument", extraDocFile);
        if (faceCaptureFile) formData.append("faceCapture", faceCaptureFile);
      }

      const response = await fetch("/api/v1/auth/register", {
        method: "POST",
        body: formData,
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMessage(data.error || "Unable to create account. Please try again.");
        setIsLoading(false);
        return;
      }

      setStep(6);
    } catch (err) {
      console.error("Registration submission error:", err);
      setErrorMessage("Network error. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const progressRatio = step >= 6 ? 1 : step / 5;

  return (
    <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
      {/* Left Context & Live Interactive Step Tracker */}
      <div
        style={{ "--stagger": 0 } as React.CSSProperties}
        className="alma-enter lg:col-span-5 space-y-6 order-2 lg:order-1 lg:sticky lg:top-28"
      >
        <div className="space-y-3">
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-deep leading-[1.1] tracking-tight">
            Join your university&apos;s alumni network.
          </h1>
          <p className="text-sm text-body leading-relaxed max-w-md">
            {role === "student"
              ? "Verify your university email, outline the roles you're exploring, and connect with alumni who have open seats."
              : "Verify your graduation credentials once, choose your active mentee cap, and mentor on your own schedule."}
          </p>
        </div>

        <ol className="rounded-2xl bg-white/85 border border-[#E6DDD0] p-5 space-y-3">
          {REGISTER_STEPS.map((item) => {
            const isCurrent = step === item.num;
            const isCompleted = step > item.num;
            const canJumpBack = isCompleted && step < 6;

            return (
              <li key={item.num}>
                <button
                  type="button"
                  disabled={!canJumpBack}
                  onClick={() => {
                    if (canJumpBack) {
                      setErrorMessage("");
                      setStep(item.num);
                    }
                  }}
                  className={`w-full text-left flex items-start gap-3 p-2 rounded-xl transition-colors ${
                    isCurrent
                      ? "bg-parchment"
                      : canJumpBack
                      ? "hover:bg-parchment/60 cursor-pointer"
                      : "cursor-default"
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5 transition-colors tabular-nums ${
                      isCompleted
                        ? "bg-primary-600 text-white"
                        : isCurrent
                        ? "bg-deep text-parchment"
                        : "bg-parchment-strong text-body"
                    }`}
                  >
                    {isCompleted ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : item.num}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={`block text-xs font-semibold ${
                        isCurrent || isCompleted ? "text-deep" : "text-body"
                      }`}
                    >
                      {item.title}
                    </span>
                    <span className="block text-[11.5px] text-body/80">{item.detail}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Right Multi-Step Card */}
      <div
        style={{ "--stagger": 1 } as React.CSSProperties}
        className="alma-enter lg:col-span-7 order-1 lg:order-2 flex justify-center lg:justify-end"
      >
        <div className="max-w-lg w-full bg-white text-deep rounded-2xl border border-[#E6DDD0] shadow-xs overflow-hidden">
          {/* Smooth GPU-scaled progress bar */}
          <div className="h-1 w-full bg-parchment-strong overflow-hidden">
            <div
              className="h-full bg-primary-600 origin-left transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
              style={{ transform: `scaleX(${progressRatio})` }}
            />
          </div>

          <div className="p-7 sm:p-8">
            <div key={`${step}-${role}`} className="alma-step-enter">
              {/* STEP 1: ROLE SELECTION */}
              {step === 1 && (
                <div className="flex flex-col">
                  <div className="flex items-center justify-between text-xs text-body mb-2">
                    <span className="font-medium text-primary-700">Step 1 of 5</span>
                    <span className="tabular-nums">20%</span>
                  </div>
                  <h2 className="font-serif text-2xl sm:text-[26px] font-semibold text-deep">
                    How are you joining Alma?
                  </h2>
                  <p className="text-sm text-body mt-1 mb-6">
                    Choose whether you&apos;re signing up as a student or an alumni mentor.
                  </p>

                  <div className="flex flex-col gap-3">
                    <button
                      type="button"
                      onClick={() => setRole("student")}
                      className={`alma-card-interactive p-4 rounded-xl border text-left flex items-start gap-3.5 transition-[border-color,background-color,transform] duration-150 ${
                        role === "student"
                          ? "border-primary-600 bg-primary-50/60 ring-1 ring-primary-600"
                          : "border-[#E6DDD0] hover:border-[#CBBBA4] bg-white"
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          role === "student"
                            ? "bg-primary-600 text-white"
                            : "bg-parchment text-deep"
                        }`}
                      >
                        <User className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-deep">
                            I&apos;m a student
                          </span>
                          {role === "student" && (
                            <span className="alma-pop-in w-4.5 h-4.5 rounded-full bg-primary-600 flex items-center justify-center text-white">
                              <Check className="w-3 h-3" aria-hidden="true" />
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-body mt-1">
                          Discover verified alumni mentors, schedule sessions, and track shared career goals.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRole("alumni")}
                      className={`alma-card-interactive p-4 rounded-xl border text-left flex items-start gap-3.5 transition-[border-color,background-color,transform] duration-150 ${
                        role === "alumni"
                          ? "border-primary-600 bg-primary-50/60 ring-1 ring-primary-600"
                          : "border-[#E6DDD0] hover:border-[#CBBBA4] bg-white"
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          role === "alumni"
                            ? "bg-primary-600 text-white"
                            : "bg-parchment text-deep"
                        }`}
                      >
                        <Users className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-deep">
                            I&apos;m an alum
                          </span>
                          {role === "alumni" && (
                            <span className="alma-pop-in w-4.5 h-4.5 rounded-full bg-primary-600 flex items-center justify-center text-white">
                              <Check className="w-3 h-3" aria-hidden="true" />
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-body mt-1">
                          Guide students within your own mentee limit, with personal contact details kept private.
                        </p>
                      </div>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleContinueRole}
                    className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-6 flex justify-center items-center gap-2 font-semibold text-sm"
                  >
                    <span>Continue</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <div className="mt-6 pt-5 border-t border-[#EEE6DA] flex items-center justify-between text-xs text-body">
                    <span>Already have an account?</span>
                    <Link
                      href="/login"
                      className="text-primary-700 hover:text-primary-800 font-semibold inline-flex items-center gap-1 group"
                    >
                      <span>Sign in</span>
                      <ArrowRight
                        className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </Link>
                  </div>
                </div>
              )}

              {/* STEP 2: EMAIL COLLECTION */}
              {step === 2 && (
                <form onSubmit={handleContinueEmail} className="flex flex-col">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-medium text-primary-700">Step 2 of 5</span>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage("");
                        setStep(1);
                      }}
                      className="text-body hover:text-deep inline-flex items-center gap-1 font-medium"
                    >
                      <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                      <span>Change role ({role === "student" ? "Student" : "Alum"})</span>
                    </button>
                  </div>

                  <h2 className="font-serif text-2xl sm:text-[26px] font-semibold text-deep">
                    {role === "student"
                      ? "What's your student email?"
                      : "What's your email address?"}
                  </h2>
                  <p className="text-sm text-body mt-1 mb-6">
                    {role === "student"
                      ? "Enter your email to receive a 6-digit verification code."
                      : "Enter your email for alumni identity verification."}
                  </p>

                  <AuthInput
                    id="register-email"
                    label="Email address"
                    type="email"
                    placeholder={role === "student" ? "name@university.edu" : "name@alumni.edu"}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMessage) setErrorMessage("");
                    }}
                    icon={<Mail className="w-4 h-4" />}
                    autoFocus
                    required
                    error={errorMessage}
                  />

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-5 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Sending verification code...</span>
                      </>
                    ) : (
                      <>
                        <span>Send verification code</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* STEP 3: OTP VERIFICATION */}
              {step === 3 && (
                <form onSubmit={handleVerifyOtp} className="flex flex-col">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-medium text-primary-700">Step 3 of 5</span>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage("");
                        setStep(2);
                      }}
                      className="text-body hover:text-deep inline-flex items-center gap-1 font-medium"
                    >
                      <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                      <span>Edit email</span>
                    </button>
                  </div>

                  <h2 className="font-serif text-2xl sm:text-[26px] font-semibold text-deep">
                    Verify your email.
                  </h2>
                  <p className="text-sm text-body mt-1 mb-5">
                    We sent a 6-digit code to{" "}
                    <span className="font-semibold text-deep">{email || "your email"}</span>.
                  </p>

                  <AuthInput
                    id="register-otp"
                    label="6-digit verification code"
                    type="text"
                    placeholder="123456"
                    value={otp}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, "").slice(0, 6);
                      setOtp(val);
                      if (errorMessage) setErrorMessage("");
                    }}
                    maxLength={6}
                    className="tracking-[0.35em] text-center font-mono font-semibold text-base"
                    icon={<ShieldCheck className="w-4 h-4" />}
                    autoFocus
                    required
                    error={errorMessage}
                  />

                  <div className="flex items-center gap-2.5 p-3 mt-3.5 bg-parchment border border-[#E6DDD0] rounded-xl text-xs text-deep">
                    <CheckCircle2 className="w-4 h-4 text-primary-700 shrink-0" aria-hidden="true" />
                    <span>Check your inbox and spam folder for the 6-digit code.</span>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-5 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Verifying code...</span>
                      </>
                    ) : (
                      <>
                        <span>Verify email</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>

                  <div className="flex items-center justify-between mt-4 text-xs text-body">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage("");
                        setStep(2);
                      }}
                      className="hover:text-deep font-medium"
                    >
                      Use a different email
                    </button>
                    <button
                      type="button"
                      onClick={handleResendOtp}
                      className="hover:text-deep font-medium"
                    >
                      Send a new code
                    </button>
                  </div>

                  {resendNotification && (
                    <div className="alma-step-enter text-center text-xs text-primary-700 mt-2 font-medium">
                      A new code was dispatched to your inbox.
                    </div>
                  )}
                </form>
              )}

              {/* STEP 4: PASSWORD CREATION + LIVE STRENGTH METER */}
              {step === 4 && (
                <form onSubmit={handleContinuePassword} className="flex flex-col">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-medium text-primary-700">Step 4 of 5</span>
                    <span className="tabular-nums text-body">80%</span>
                  </div>

                  <h2 className="font-serif text-2xl sm:text-[26px] font-semibold text-deep">
                    Create a password.
                  </h2>
                  <p className="text-sm text-body mt-1 mb-5">
                    Use at least 8 characters. You&apos;ll finish your profile on the next step.
                  </p>

                  <AuthInput
                    id="register-password"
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
                      showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />
                    }
                    rightIconLabel={showPassword ? "Hide password" : "Show password"}
                    onRightIconClick={() => setShowPassword(!showPassword)}
                    autoFocus
                    required
                    error={errorMessage}
                  />

                  {/* Live Password Strength Indicator */}
                  <div className="mt-3.5 space-y-2">
                    <div className="h-1.5 w-full rounded-full bg-parchment-strong overflow-hidden">
                      <div
                        className="h-full bg-primary-600 origin-left transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                        style={{ transform: `scaleX(${password ? Math.max(0.15, passwordScore / 3) : 0})` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                      {passwordChecks.map((check) => (
                        <span
                          key={check.label}
                          className={`inline-flex items-center gap-1 transition-colors ${
                            check.ok ? "text-deep font-medium" : "text-body/70"
                          }`}
                        >
                          <Check
                            className={`w-3.5 h-3.5 ${
                              check.ok ? "text-primary-600" : "text-body/35"
                            }`}
                            aria-hidden="true"
                          />
                          <span>{check.label}</span>
                        </span>
                      ))}
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-6 flex justify-center items-center gap-2 font-semibold text-sm"
                  >
                    <span>Continue to your profile</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </form>
              )}

              {/* STEP 5A: STUDENT PROFILE SETUP */}
              {step === 5 && role === "student" && (
                <form onSubmit={handleCreateAccount} className="flex flex-col">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-medium text-primary-700">Step 5 of 5 · Student</span>
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      className="text-body hover:text-deep inline-flex items-center gap-1 font-medium"
                    >
                      <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                      <span>Back</span>
                    </button>
                  </div>

                  <h2 className="font-serif text-2xl sm:text-[26px] font-semibold text-deep">
                    A little about you.
                  </h2>
                  <p className="text-sm text-body mt-1 mb-5">
                    Add your institution and the career areas you&apos;re exploring.
                  </p>

                  <div className="flex flex-col gap-3">
                    <AuthInput
                      id="student-full-name"
                      label="Full name"
                      type="text"
                      placeholder="e.g. Riya Mehta"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      icon={<User className="w-4 h-4" />}
                      required
                    />

                    <div>
                      <span className="block text-xs font-medium text-deep mb-1.5">
                        Institution
                      </span>
                      <div className="flex items-center gap-2.5 p-2.5 bg-parchment border border-[#E6DDD0] rounded-xl text-xs sm:text-sm text-deep font-medium select-none">
                        <Building2 className="w-4 h-4 text-primary-700 shrink-0" aria-hidden="true" />
                        <span>Lovely Professional University</span>
                      </div>
                    </div>

                    <AuthInput
                      id="student-career-interests"
                      label="Career interests"
                      type="text"
                      placeholder="Design, data, product"
                      value={careerInterests}
                      onChange={(e) => setCareerInterests(e.target.value)}
                      icon={<Compass className="w-4 h-4" />}
                    />

                    <AuthInput
                      id="student-roles-exploring"
                      label="Roles you're exploring"
                      type="text"
                      placeholder="Product designer, analyst"
                      value={rolesExploring}
                      onChange={(e) => setRolesExploring(e.target.value)}
                      icon={<Briefcase className="w-4 h-4" />}
                    />

                    <AuthInput
                      id="student-industries"
                      label="Industries you're curious about"
                      type="text"
                      placeholder="Technology, healthcare"
                      value={industriesCurious}
                      onChange={(e) => setIndustriesCurious(e.target.value)}
                      icon={<Globe className="w-4 h-4" />}
                    />
                  </div>

                  {errorMessage && (
                    <div className="alma-step-enter flex items-center gap-2 p-3 mt-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                      <span>{errorMessage}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-6 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Creating account...</span>
                      </>
                    ) : (
                      <>
                        <span>Create account</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* STEP 5B: ALUMNI PROFILE SETUP */}
              {step === 5 && role === "alumni" && (
                <form onSubmit={handleCreateAccount} className="flex flex-col">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-medium text-primary-700">Step 5 of 5 · Alumni</span>
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      className="text-body hover:text-deep inline-flex items-center gap-1 font-medium"
                    >
                      <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                      <span>Back</span>
                    </button>
                  </div>

                  <h2 className="font-serif text-2xl sm:text-[26px] font-semibold text-deep">
                    A little about you.
                  </h2>
                  <p className="text-sm text-body mt-1 mb-5">
                    Add your alumni details so your verification request can be reviewed.
                  </p>

                  <div className="flex flex-col gap-3">
                    <AuthInput
                      id="alumni-full-name"
                      label="Full name"
                      type="text"
                      placeholder="e.g. Karan Verma"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      icon={<User className="w-4 h-4" />}
                      required
                    />

                    <div>
                      <span className="block text-xs font-medium text-deep mb-1.5">
                        Institution
                      </span>
                      <div className="flex items-center gap-2.5 p-2.5 bg-parchment border border-[#E6DDD0] rounded-xl text-xs sm:text-sm text-deep font-medium select-none">
                        <Building2 className="w-4 h-4 text-primary-700 shrink-0" aria-hidden="true" />
                        <span>Lovely Professional University</span>
                      </div>
                    </div>

                    <AuthInput
                      id="alumni-institutional-id"
                      label="Institutional ID"
                      type="text"
                      placeholder="Your former student ID"
                      value={institutionalId}
                      onChange={(e) => setInstitutionalId(e.target.value)}
                      icon={<GraduationCap className="w-4 h-4" />}
                    />

                    <div className="grid grid-cols-2 gap-3">
                      <AuthInput
                        id="alumni-grad-year"
                        label="Graduation year"
                        type="text"
                        placeholder="e.g. 2020"
                        value={graduationYear}
                        onChange={(e) => setGraduationYear(e.target.value)}
                        icon={<Calendar className="w-4 h-4" />}
                      />
                      <AuthInput
                        id="alumni-current-role"
                        label="Current role"
                        type="text"
                        placeholder="e.g. Lead Designer"
                        value={currentRole}
                        onChange={(e) => setCurrentRole(e.target.value)}
                        icon={<Briefcase className="w-4 h-4" />}
                      />
                    </div>

                    <AuthInput
                      id="alumni-industry"
                      label="Industry"
                      type="text"
                      placeholder="e.g. FinTech, Healthcare"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                      icon={<Globe className="w-4 h-4" />}
                    />

                    <AuthInput
                      id="alumni-headline"
                      label="Professional headline (optional)"
                      type="text"
                      placeholder="e.g. Building scalable cloud platforms"
                      value={professionalHeadline}
                      onChange={(e) => setProfessionalHeadline(e.target.value)}
                      icon={<Briefcase className="w-4 h-4" />}
                    />

                    <AuthInput
                      id="alumni-interests"
                      label="Mentoring interests"
                      type="text"
                      placeholder="e.g. Portfolio reviews, career pivots"
                      value={mentoringInterests}
                      onChange={(e) => setMentoringInterests(e.target.value)}
                      icon={<HeartHandshake className="w-4 h-4" />}
                    />

                    {/* Institutional ID Proof Upload */}
                    <div className="w-full pt-1">
                      <div className="text-xs font-medium text-deep mb-1.5 flex items-center justify-between">
                        <span>
                          Institutional ID Proof <span className="text-rose-600">*</span>
                        </span>
                        <span className="text-[11px] text-body">PDF, PNG, JPG (Max 10MB)</span>
                      </div>
                      {idProofFile ? (
                        <div className="flex items-center justify-between p-3 bg-parchment border border-primary-300 rounded-xl text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileCheck2 className="w-4 h-4 text-primary-700 shrink-0" />
                            <div className="min-w-0">
                              <p className="font-semibold text-deep truncate">{idProofFile.name}</p>
                              <p className="text-[11px] text-body">
                                {(idProofFile.size / 1024).toFixed(0)} KB · Ready to verify
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setIdProofFile(null)}
                            aria-label="Remove ID proof file"
                            className="p-1 text-body hover:text-rose-600 rounded-lg ml-2 shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <label className="flex flex-col items-center justify-center p-4 border border-dashed border-[#D3C6B4] hover:border-primary-600 rounded-xl bg-parchment/50 hover:bg-primary-50/40 cursor-pointer transition-colors group">
                          <UploadCloud className="w-5 h-5 text-body/70 group-hover:text-primary-700 mb-1" />
                          <span className="text-xs font-semibold text-deep">
                            Upload Institutional ID Proof
                          </span>
                          <span className="text-[11px] text-body mt-0.5">
                            Student card, degree, or transcript
                          </span>
                          <input
                            type="file"
                            accept=".pdf,image/png,image/jpeg,image/webp"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) setIdProofFile(file);
                            }}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>

                    {/* Optional Supporting Document */}
                    <div className="w-full">
                      <div className="text-xs font-medium text-deep mb-1.5 flex items-center justify-between">
                        <span>Additional document (optional)</span>
                        <span className="text-[11px] text-body">Offer letter or work ID</span>
                      </div>
                      {extraDocFile ? (
                        <div className="flex items-center justify-between p-3 bg-parchment border border-primary-300 rounded-xl text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileCheck2 className="w-4 h-4 text-primary-700 shrink-0" />
                            <div className="min-w-0">
                              <p className="font-semibold text-deep truncate">{extraDocFile.name}</p>
                              <p className="text-[11px] text-body">
                                {(extraDocFile.size / 1024).toFixed(0)} KB · Attached
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExtraDocFile(null)}
                            aria-label="Remove supporting document"
                            className="p-1 text-body hover:text-rose-600 rounded-lg ml-2 shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <label className="flex flex-col items-center justify-center p-3.5 border border-dashed border-[#D3C6B4] hover:border-primary-600 rounded-xl bg-parchment/50 hover:bg-primary-50/40 cursor-pointer transition-colors group">
                          <UploadCloud className="w-5 h-5 text-body/70 group-hover:text-primary-700 mb-1" />
                          <span className="text-xs font-medium text-deep">
                            Upload supporting document
                          </span>
                          <input
                            type="file"
                            accept=".pdf,image/png,image/jpeg,image/webp"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) setExtraDocFile(file);
                            }}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>
                  </div>

                  <div className="mt-4">
                    <LiveFaceCapture
                      capturedPreviewUrl={facePreviewUrl}
                      onCapture={(file, previewUrl) => {
                        setFaceCaptureFile(file);
                        setFacePreviewUrl(previewUrl);
                      }}
                    />
                  </div>

                  <div className="p-3 bg-parchment border border-[#E6DDD0] rounded-xl text-xs text-deep leading-relaxed mt-3">
                    Your mentor profile stays pending until institutional staff verify your alumni status.
                  </div>

                  {errorMessage && (
                    <div className="alma-step-enter flex items-center gap-2 p-3 mt-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                      <span>{errorMessage}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 mt-5 flex justify-center items-center gap-2 font-semibold text-sm disabled:opacity-60"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Creating account...</span>
                      </>
                    ) : (
                      <>
                        <span>Create account</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* STEP 6: ACCOUNT CREATED SUCCESS */}
              {step === 6 && (
                <div className="flex flex-col items-center text-center py-4">
                  <div className="alma-pop-in w-12 h-12 rounded-2xl bg-primary-100 border border-primary-300 text-primary-700 flex items-center justify-center mb-4">
                    {role === "student" ? (
                      <Check className="w-6 h-6 stroke-[2.5]" aria-hidden="true" />
                    ) : (
                      <Clock className="w-6 h-6 stroke-[2.2]" aria-hidden="true" />
                    )}
                  </div>
                  <p className="text-xs font-medium text-primary-700">
                    {role === "student" ? "Welcome to Alma" : "Verification submitted"}
                  </p>
                  <h2 className="font-serif text-2xl font-semibold text-deep mt-1 mb-2">
                    {role === "student"
                      ? `You're all set${fullName ? `, ${fullName.split(" ")[0]}` : ""}.`
                      : "Verification request received."}
                  </h2>
                  <p className="text-sm text-body mb-6 leading-relaxed max-w-xs">
                    {role === "student"
                      ? "Your student account is active. Start exploring verified mentors right away."
                      : "Your alumni profile and ID proof are pending verification by the Alumni Relations Office."}
                  </p>

                  <button
                    type="button"
                    onClick={() =>
                      router.push(
                        role === "student" ? "/student/dashboard" : "/mentor/dashboard"
                      )
                    }
                    className="w-full bg-primary-600 hover:bg-primary-700 active:scale-[0.98] text-white rounded-xl py-3 flex justify-center items-center gap-2 font-semibold text-sm"
                  >
                    <span>
                      {role === "student"
                        ? "Go to your dashboard"
                        : "Check verification status"}
                    </span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
