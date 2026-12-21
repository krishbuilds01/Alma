import React from "react";
import { redirect } from "next/navigation";
import { isMentorRole } from "@/lib/token-verify";
import { connectDB, toPlainDatabaseError } from "@/lib/db";
import { User } from "@/lib/models/User";
import { VerificationRequest } from "@/lib/models/Verification";
import {
  getCachedMentorProfile,
  getCachedPendingRequestsCount,
  verifySessionUser,
} from "@/lib/dal";
import { MentorHeader } from "./_components/mentor-header";
import { MentorVerificationPending } from "./_components/mentor-verification-pending";
import { ChatDrawerProvider } from "@/components/shared/chat-drawer";

export const dynamic = "force-dynamic";

export default async function MentorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await verifySessionUser();
  if (!session || !isMentorRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fmentor%2Fdashboard");
  }

  const mentorId = session.userId;
  const mentorName = session.name || "Mentor";
  const mentorEmail = session.email || "";
  let pendingRequestsCount = 0;
  let isVerified = false;
  let verificationStatus = "pending";
  let verificationData: {
    institutionalIdentifier?: string;
    graduationYear?: number;
    degree?: string;
    submittedAt?: string;
    rejectionReason?: string;
    status?: string;
    documents?: Array<{
      id: string;
      fileName: string;
      fileUrl: string;
      documentType?: string;
      sizeBytes?: number;
    }>;
  } | null = null;

  let avatarUrl: string | undefined;

  try {
    await connectDB();
    const user = session.user as {
      isVerified?: boolean;
      verificationStatus?: string;
      mentorProfile?: { avatarUrl?: string };
    };
    const [profile, reqCount, verificationReq] = await Promise.all([
      getCachedMentorProfile(mentorId),
      getCachedPendingRequestsCount(mentorId),
      VerificationRequest.findOne({
        $or: [{ userId: mentorId }, { alumnusId: mentorId }],
      })
        .sort({ submittedAt: -1 })
        .populate("documents")
        .lean(),
    ]);

    avatarUrl = profile?.avatarUrl || user.mentorProfile?.avatarUrl;
    pendingRequestsCount = reqCount;

    // Determine verification status
    if (
      user.isVerified === true ||
      user.verificationStatus === "verified" ||
      verificationReq?.status === "verified" ||
      profile?.isVerified === true
    ) {
      isVerified = true;
      verificationStatus = "verified";

      // Self-heal user document if needed
      if (!user.isVerified || user.verificationStatus !== "verified") {
        await User.findByIdAndUpdate(mentorId, {
          $set: { isVerified: true, verificationStatus: "verified" },
        });
      }
    } else if (
      user.verificationStatus === "rejected" ||
      verificationReq?.status === "rejected"
    ) {
      isVerified = false;
      verificationStatus = "rejected";
    } else {
      isVerified = false;
      verificationStatus = "pending";
    }

    if (verificationReq) {
      const rawDocs = Array.isArray(verificationReq.documents) ? verificationReq.documents : [];
      verificationData = {
        institutionalIdentifier: verificationReq.institutionalIdentifier,
        graduationYear: verificationReq.graduationYear,
        degree: verificationReq.degree,
        submittedAt: verificationReq.submittedAt ? verificationReq.submittedAt.toISOString() : undefined,
        rejectionReason: verificationReq.rejectionReason,
        status: verificationReq.status,
        documents: rawDocs.map((d: unknown) => {
          const doc = d as {
            _id: unknown;
            fileName?: string;
            fileUrl?: string;
            documentType?: string;
            sizeBytes?: number;
          };
          return {
            id: String(doc._id),
            fileName: doc.fileName || "Uploaded_Document",
            fileUrl: doc.fileUrl || "#",
            documentType: doc.documentType || "institutional_id_proof",
            sizeBytes: doc.sizeBytes || 0,
          };
        }),
      };
    }
  } catch (err) {
    throw toPlainDatabaseError(err);
  }

  // If alumni is NOT verified, restrict access and show Verification Pending Screen
  if (!isVerified) {
    return (
      <div className="min-h-screen flex flex-col text-deep">
        <MentorVerificationPending
          user={{
            id: mentorId,
            name: mentorName,
            email: mentorEmail,
            verificationStatus,
            isVerified,
          }}
          verification={verificationData}
        />
      </div>
    );
  }

  // Once verified, full mentor workspace is rendered!
  return (
    <ChatDrawerProvider>
      <div className="min-h-screen flex flex-col text-deep">
        <MentorHeader
          user={{ name: mentorName, avatarUrl }}
          pendingRequestsCount={pendingRequestsCount}
        />
        <main className="flex-1 py-6 sm:py-8">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10">
            {children}
          </div>
        </main>
      </div>
    </ChatDrawerProvider>
  );
}
