import React from "react";
import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { DEFAULT_INSTITUTION_NAME } from "@/lib/config";
import { Institution } from "@/lib/models/Institution";
import { Grievance } from "@/lib/models/Grievance";
import { getRoleDashboard, isMentorRole } from "@/lib/token-verify";
import { AccountTerminationNoticeView } from "./_components/account-termination-notice-view";
import mongoose from "mongoose";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Account Termination Notice | Alma",
  description:
    "7-day account termination notice period and one-time grievance appeal.",
};

export default async function AccountNoticePage() {
  const session = await verifySessionUser({ allowPendingTermination: true });
  if (!session) {
    redirect("/login");
  }

  if (session.terminationStatus !== "pending_termination") {
    redirect(getRoleDashboard(session.role));
  }

  const [instDoc, appealGrievance] = await Promise.all([
    Institution.findOne({ code: session.institutionId }).select("name").lean(),
    mongoose.Types.ObjectId.isValid(session.userId)
      ? Grievance.findOne({
          reporterId: new mongoose.Types.ObjectId(session.userId),
          category: "account_termination",
        })
          .sort({ createdAt: -1 })
          .select("messages status resolutionNote")
          .lean()
      : Promise.resolve(null),
  ]);

  const officerReplies = (appealGrievance?.messages || [])
    .filter((m) => m.senderRole === "officer")
    .map((m) => ({
      senderName: m.senderName,
      body: m.body,
      createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
    }));

  const rawUser = session.user as {
    terminationReason?: string | null;
    terminationRequestedAt?: Date | string | null;
    terminationScheduledFor?: Date | string | null;
    terminationAppealSubmitted?: boolean;
    terminationAppealText?: string | null;
    terminationAppealAt?: Date | string | null;
  };

  const toIso = (val?: Date | string | null) =>
    val ? new Date(val).toISOString() : null;

  return (
    <AccountTerminationNoticeView
      userName={session.name}
      roleLabel={isMentorRole(session.role) ? "Mentor" : "Mentee"}
      institutionName={instDoc?.name || DEFAULT_INSTITUTION_NAME}
      terminationReason={
        rawUser.terminationReason ||
        session.terminationReason ||
        "Account scheduled for review and termination by institutional governance."
      }
      scheduledFor={
        session.terminationScheduledFor || toIso(rawUser.terminationScheduledFor)
      }
      requestedAt={toIso(rawUser.terminationRequestedAt)}
      initialAppealSubmitted={Boolean(
        session.terminationAppealSubmitted || rawUser.terminationAppealSubmitted
      )}
      initialAppealText={rawUser.terminationAppealText || null}
      initialAppealAt={toIso(rawUser.terminationAppealAt)}
      officerReplies={officerReplies}
    />
  );
}
