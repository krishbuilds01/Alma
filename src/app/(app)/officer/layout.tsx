import React from "react";
import { redirect } from "next/navigation";
import { isOfficerRole } from "@/lib/token-verify";
import { connectDB, toPlainDatabaseError } from "@/lib/db";
import { verifySessionUser } from "@/lib/dal";
import { User } from "@/lib/models/User";
import { VerificationRequest } from "@/lib/models/Verification";
import { Mentorship, Session } from "@/lib/models/Mentorship";
import { Grievance } from "@/lib/models/Grievance";
import { SupportTicket } from "@/lib/models/AdminOps";
import { OfficerHeader } from "./_components/officer-header";
import { OfficerForcePasswordGate } from "./_components/officer-force-password-gate";


export default async function OfficerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await verifySessionUser();
  if (!session || !isOfficerRole(session.role)) {
    redirect("/api/v1/auth/clear-session?next=%2Fofficer");
  }

  if (session.mustChangePassword) {
    return (
      <OfficerForcePasswordGate
        officerName={session.name}
        officerEmail={session.email}
      />
    );
  }

  const officerName = session.name || "Officer";
  let pendingVerificationsCount = 0;
  let stalledMentorshipsCount = 0;
  let unresolvedGrievancesCount = 0;
  let unreadSupportCount = 0;

  let avatarUrl: string | undefined;
  try {
    await connectDB();
    const user = session.user as { avatarUrl?: string; institutionId?: string };
    const institutionId = session.institutionId || "INST-001";
    const tenantIds =
      institutionId === "INST-001"
        ? ["INST-001", "Lovely Professional University"]
        : [institutionId];
    const scopedUsers = await User.find(
      institutionId === "INST-001"
        ? {
            $or: [
              { institutionId: { $in: tenantIds } },
              { institutionId: { $exists: false } },
              { institutionId: null },
            ],
          }
        : { institutionId: { $in: tenantIds } }
    )
      .select("_id")
      .lean();
    const scopedUserIds = scopedUsers.map((u) => u._id);

    const [pendingCount, activeMentorships, openGrievancesCount, supportUnreadCount] =
      await Promise.all([
        VerificationRequest.countDocuments({
          institutionId: { $in: tenantIds },
          status: "pending",
        }),
        Mentorship.find({ mentorId: { $in: scopedUserIds }, status: "active" })
          .select("_id createdAt mentorId studentId")
          .lean(),
        Grievance.countDocuments({
          institutionId: { $in: tenantIds },
          status: { $ne: "resolved" },
        }),
        SupportTicket.countDocuments({
          officerId: session.userId,
          unreadByOfficer: { $gt: 0 },
        }),
      ]);

    avatarUrl = user.avatarUrl;
    pendingVerificationsCount = pendingCount;
    unresolvedGrievancesCount = openGrievancesCount;
    unreadSupportCount = supportUnreadCount;

    // Calculate stalled count (>= 14 days inactive) with parallel index-covered queries
    const now = Date.now();
    const sessions = await Promise.all(
      activeMentorships.map((m) =>
        Session.findOne({
          mentorId: m.mentorId,
          menteeId: m.studentId,
        })
          .sort({ date: -1 })
          .select("date")
          .lean()
      )
    );

    sessions.forEach((lastSession, idx) => {
      const m = activeMentorships[idx];
      const lastActivity = lastSession?.date ? new Date(lastSession.date).getTime() : new Date(m.createdAt).getTime();
      const daysInactive = Math.floor((now - lastActivity) / (1000 * 60 * 60 * 24));
      if (daysInactive >= 14) {
        stalledMentorshipsCount++;
      }
    });
  } catch (err) {
    throw toPlainDatabaseError(err);
  }

  return (
    <div className="min-h-screen flex flex-col text-deep">
      <OfficerHeader
        user={{
          name: officerName,
          role: session.role,
          avatarUrl,
        }}
        pendingVerificationsCount={pendingVerificationsCount}
        stalledMentorshipsCount={stalledMentorshipsCount}
        unresolvedGrievancesCount={unresolvedGrievancesCount}
        unreadSupportCount={unreadSupportCount}
      />
      <main className="flex-1 py-6 sm:py-8">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10">
          {children}
        </div>
      </main>
    </div>
  );
}
