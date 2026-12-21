"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { performClientLogout } from "@/lib/client-logout";
import {
  Clock,
  FileText,
  ExternalLink,
  AlertCircle,
  RefreshCw,
  LogOut,
  Mail,
  Building2,
} from "lucide-react";

interface DocumentItem {
  id: string;
  fileName: string;
  fileUrl: string;
  documentType?: string;
  sizeBytes?: number;
}

interface MentorVerificationPendingProps {
  user: {
    id: string;
    name: string;
    email: string;
    verificationStatus?: string;
    isVerified?: boolean;
  };
  verification?: {
    institutionalIdentifier?: string;
    graduationYear?: number;
    degree?: string;
    submittedAt?: string;
    rejectionReason?: string;
    status?: string;
    documents?: DocumentItem[];
  } | null;
}

export function MentorVerificationPending({
  user,
  verification,
}: MentorVerificationPendingProps) {
  const router = useRouter();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const isRejected =
    user.verificationStatus === "rejected" || verification?.status === "rejected";

  const handleRefresh = () => {
    setIsRefreshing(true);
    router.refresh();
    setTimeout(() => setIsRefreshing(false), 800);
  };

  const handleLogout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    const result = await performClientLogout("/login");
    if (!result.ok) {
      setIsLoggingOut(false);
      if (result.error) {
        window.alert(result.error);
      }
    }
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return "Document attached";
    return `${(bytes / 1024).toFixed(0)} KB`;
  };

  const documents = verification?.documents || [];

  return (
    <div className="min-h-[80vh] flex flex-col items-center justify-center py-10 px-4 sm:px-6">
      <div className="alma-enter max-w-2xl w-full bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_12px_36px_rgba(34,20,43,0.06)] overflow-hidden">
        {/* Top Status Header */}
        <div
          className={`p-6 sm:p-8 border-b ${
            isRejected
              ? "bg-rose-50/70 border-rose-200"
              : "bg-[#FAF4EC] border-[#E6DDD0]"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border ${
                isRejected
                  ? "bg-rose-100 text-rose-800 border-rose-200"
                  : "bg-white text-deep border-[#E6DDD0]"
              }`}
            >
              {isRejected ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                  <span>Verification Rejected</span>
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5 text-primary-600" />
                  <span>Verification Pending Review</span>
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5 text-muted text-xs">
              <Building2 className="w-3.5 h-3.5 text-primary-600" />
              <span className="font-medium text-deep">Lovely Professional University</span>
            </div>
          </div>

          <h1 className="text-2xl sm:text-3xl font-semibold font-serif text-deep tracking-tight">
            {isRejected
              ? "Verification Request Disapproved"
              : "Your Mentorship Request is Pending Review"}
          </h1>

          <p className="text-sm text-body mt-2 leading-relaxed">
            {isRejected ? (
              <span>
                The Alumni Relations Office was unable to verify your credentials. Reason:{" "}
                <strong className="text-rose-700">
                  {verification?.rejectionReason || "Credential mismatch with university records."}
                </strong>
              </span>
            ) : (
              <span>
                Your alumni credentials and uploaded institutional ID documents have been submitted to the{" "}
                <strong className="text-deep">Lovely Professional University Alumni Relations Office</strong>. Our officer is
                currently verifying your document.
              </span>
            )}
          </p>
        </div>

        {/* Notice Strip */}
        {!isRejected && (
          <div className="px-6 sm:px-8 py-3.5 bg-[#FAF6F0] border-b border-[#E6DDD0] flex items-start gap-3 text-xs text-body">
            <Mail className="w-4 h-4 text-primary-600 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <span>
                You will receive an email confirmation at{" "}
                <strong className="font-semibold text-deep">{user.email}</strong> once your
                verification has been processed. Until the officer verifies your document, mentor
                workspace features remain locked.
              </span>
            </div>
          </div>
        )}

        {/* Verification Summary Details */}
        <div className="p-6 sm:p-8 space-y-6">
          <div>
            <h2 className="text-sm font-semibold font-serif text-deep mb-3">
              Submitted Verification Credentials
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
                <span className="text-[11px] font-medium text-muted block mb-0.5">
                  Alumnus Name
                </span>
                <span className="text-sm font-semibold text-deep">{user.name}</span>
              </div>

              <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
                <span className="text-[11px] font-medium text-muted block mb-0.5">
                  Institutional / Student ID
                </span>
                <span className="text-sm font-mono font-semibold text-deep">
                  {verification?.institutionalIdentifier || "LPU-PENDING"}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
                <span className="text-[11px] font-medium text-muted block mb-0.5">
                  Graduation Year
                </span>
                <span className="text-sm font-semibold text-deep tabular-nums">
                  {verification?.graduationYear || new Date().getFullYear()}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-[#E6DDD0]">
                <span className="text-[11px] font-medium text-muted block mb-0.5">
                  Submission Date
                </span>
                <span className="text-sm font-semibold text-deep tabular-nums">
                  {verification?.submittedAt
                    ? new Date(verification.submittedAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })
                    : new Date().toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                </span>
              </div>
            </div>
          </div>

          {/* Uploaded Documents List */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold font-serif text-deep">
                Attached Documents ({documents.length})
              </h2>
              <span className="text-xs text-muted">Under review by officer</span>
            </div>

            {documents.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-[#D8CEC0] bg-[#FAF6F0]/60 text-center">
                <p className="text-xs text-body">
                  Institutional ID proof document attached with your application.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {documents.map((doc, idx) => (
                  <div
                    key={doc.id || idx}
                    className="p-3.5 rounded-xl border border-[#E6DDD0] bg-white flex items-center justify-between gap-3 hover:border-[#D4C7B8] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#FAF4EC] border border-[#E6DDD0] text-primary-600 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-deep truncate">
                          {doc.fileName || `Document_${idx + 1}`}
                        </p>
                        <p className="text-[11px] text-muted">
                          {doc.documentType === "institutional_id_proof"
                            ? "Institutional ID Proof"
                            : "Additional Supporting Document"}{" "}
                          &bull; {formatFileSize(doc.sizeBytes)}
                        </p>
                      </div>
                    </div>

                    {doc.fileUrl && (
                      <a
                        href={doc.fileUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="px-3 py-1.5 rounded-lg bg-[#FAF6F0] hover:bg-[#FAF4EC] border border-[#E6DDD0] text-deep text-xs font-semibold transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <span>View</span>
                        <ExternalLink className="w-3 h-3 text-muted" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Verification Roadmap Tracker */}
          <div className="pt-2">
            <h2 className="text-sm font-semibold font-serif text-deep mb-3">
              Verification Progress
            </h2>
            <div className="relative border-l-2 border-[#E6DDD0] pl-5 space-y-4 ml-2">
              <div className="relative">
                <span className="absolute -left-[27px] top-0.5 w-4 h-4 rounded-full bg-deep text-parchment flex items-center justify-center text-[10px] font-bold">
                  1
                </span>
                <p className="text-xs font-semibold text-deep">
                  Profile Registered &amp; ID Proof Uploaded
                </p>
                <p className="text-[11px] text-muted">
                  Your credentials and documentation were dispatched to the verification queue.
                </p>
              </div>

              <div className="relative">
                <span
                  className={`absolute -left-[27px] top-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                    isRejected ? "bg-rose-600 text-white" : "bg-primary-600 text-white"
                  }`}
                >
                  2
                </span>
                <p className="text-xs font-semibold text-deep">
                  Alumni Relations Officer Document Review
                </p>
                <p className="text-[11px] text-muted">
                  {isRejected
                    ? "Review concluded with disapproval."
                    : "The officer is reviewing your institutional ID proof and university records."}
                </p>
              </div>

              <div className="relative opacity-65">
                <span className="absolute -left-[27px] top-0.5 w-4 h-4 rounded-full bg-[#EFE7DA] border border-[#D8CEC0] text-deep flex items-center justify-center text-[10px] font-bold">
                  3
                </span>
                <p className="text-xs font-semibold text-deep">
                  Email Dispatch &amp; Mentor Workspace Unlocked
                </p>
                <p className="text-[11px] text-muted">
                  Once verified, an email notification will be dispatched and you can enter the
                  mentor workspace.
                </p>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-4 border-t border-[#E6DDD0] flex flex-col sm:flex-row items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              <span>{isRefreshing ? "Checking Status..." : "Check Verification Status"}</span>
            </button>

            <form action="/api/v1/auth/logout" method="POST" onSubmit={handleLogout} className="w-full sm:w-auto">
              <button
                type="submit"
                disabled={isLoggingOut}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] hover:bg-[#FAF4EC] text-deep text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <LogOut className="w-3.5 h-3.5 text-muted" />
                <span>{isLoggingOut ? "Signing out..." : "Sign Out"}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
