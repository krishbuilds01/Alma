import React from "react";
import { redirect } from "next/navigation";
import { getVerificationRequests } from "@/actions/officer";
import { VerificationQueue } from "../_components/verification-queue";


export const metadata = {
  title: "Alumni Credential Verifications | Alma",
  description: "Verify degree credentials and transcripts for prospective alumni mentors.",
};

export default async function VerificationsPage() {
  const res = await getVerificationRequests("all");
  if (!res.success && (res.errorCode === "UNAUTHORIZED" || res.errorCode === "FORBIDDEN")) {
    redirect("/api/v1/auth/clear-session?next=%2Fofficer%2Fverifications");
  }
  const requests = res.requests || [];

  return (
    <div className="max-w-[1440px] mx-auto space-y-6">
      <div className="alma-enter pb-5 border-b border-[#E6DDD0]">
        <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
          Alumni Credential Verification Queue
        </h1>
        <p className="text-sm text-body mt-1.5 max-w-2xl">
          Review submitted degree certificates, graduation years, and roll numbers before admitting alumni to the verified mentor directory.
        </p>
      </div>

      {!res.success ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {res.error || "Unable to load credential verification requests right now. Please refresh to retry."}
        </div>
      ) : null}

      <VerificationQueue initialRequests={requests} />
    </div>
  );
}
