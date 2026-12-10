"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { connectDB, toPlainDatabaseError } from "@/lib/db";
import { User, StudentProfile, MentorProfile } from "@/lib/models/User";
import { Mentorship, MentorCapacity } from "@/lib/models/Mentorship";
import { Institution } from "@/lib/models/Institution";
import { AuditLog } from "@/lib/models/Analytics";
import { Grievance } from "@/lib/models/Grievance";
import {
  OfficerBroadcast,
  type OfficerBroadcastAudience,
  type OfficerBroadcastPriority,
} from "@/lib/models/OfficerBroadcast";
import { isAdminRole, isMentorRole, isOfficerRole, isStudentRole } from "@/lib/token-verify";
import {
  classifyOfficerError,
  getOfficerContext,
  getTenantInstitutionIds,
  getTenantUserFilter,
  type OfficerActionErrorCode,
} from "@/lib/officer-context";
import { DEFAULT_INSTITUTION_NAME } from "@/lib/config";
import {
  buildAlmaEmailHtml,
  buildEmailUrl,
  escapeHtml,
  sendAlmaEmail,
} from "@/lib/email";
import {
  invalidateMentorDirectoryCache,
  verifySessionUser,
} from "@/lib/dal";
import { invalidateCache } from "@/lib/redis";
import {
  ACCOUNT_TERMINATION_NOTICE_DAYS,
  computeScheduledTerminationDate,
  purgeExpiredTerminatedAccounts,
} from "@/lib/utils/account-termination";

export interface DirectoryAccountItem {
  id: string;
  name: string;
  email: string;
  roleType: "student" | "mentor";
  subtitle: string;
  verificationStatus?: string;
  isVerified?: boolean;
  activeMentorshipsCount: number;
  maxMentees?: number;
  acceptingRequests?: boolean;
  pauseSource?: "officer" | "mentor" | null;
  joinedAt: string;
  terminationStatus: "none" | "pending_termination";
  terminationReason: string | null;
  terminationRequestedAt: string | null;
  terminationScheduledFor: string | null;
  terminationAppealSubmitted: boolean;
  terminationAppealText: string | null;
}

export type GovernanceDirectoryResult =
  | {
      success: true;
      mentees: DirectoryAccountItem[];
      mentors: DirectoryAccountItem[];
      purgedCount: number;
    }
  | {
      success: false;
      error: string;
      errorCode?: OfficerActionErrorCode;
    };

/**
 * Loads the institutional Mentee and Mentor directory sets for the Governance Hub,
 * automatically purging any accounts whose 7-day notice period has elapsed.
 */
export async function getGovernanceDirectoryData(): Promise<GovernanceDirectoryResult> {
  try {
    const { institutionId } = await getOfficerContext();

    const purgedCount = await purgeExpiredTerminatedAccounts(institutionId);

    const tenantFilter = getTenantUserFilter(institutionId);
    const [users, activeMentorships] = await Promise.all([
      User.find({
        ...tenantFilter,
        role: { $in: ["student", "alumni", "alumni_mentor"] },
      })
        .select(
          "name email role verificationStatus isVerified studentProfile mentorProfile createdAt terminationStatus terminationReason terminationRequestedAt terminationScheduledFor terminationAppealSubmitted terminationAppealText"
        )
        .sort({ createdAt: -1 })
        .lean(),
      Mentorship.find({ status: "active", isDeleted: { $ne: true } })
        .select("studentId mentorId")
        .lean(),
    ]);

    const userIds = users.map((u) => u._id);
    const [studentProfiles, mentorProfiles, capacities] = await Promise.all([
      StudentProfile.find({ userId: { $in: userIds } })
        .select("userId major graduationYear")
        .lean(),
      MentorProfile.find({ userId: { $in: userIds } })
        .select("userId jobTitle company")
        .lean(),
      MentorCapacity.find({ mentorId: { $in: userIds } })
        .select("mentorId maxMentees activeMentees acceptingRequests pauseSource")
        .lean(),
    ]);

    const studentMap = new Map(studentProfiles.map((p) => [String(p.userId), p]));
    const mentorMap = new Map(mentorProfiles.map((p) => [String(p.userId), p]));
    const capacityMap = new Map(capacities.map((c) => [String(c.mentorId), c]));

    const studentActiveCounts = new Map<string, number>();
    const mentorActiveCounts = new Map<string, number>();
    for (const m of activeMentorships) {
      const sId = String(m.studentId);
      const mId = String(m.mentorId);
      studentActiveCounts.set(sId, (studentActiveCounts.get(sId) || 0) + 1);
      mentorActiveCounts.set(mId, (mentorActiveCounts.get(mId) || 0) + 1);
    }

    const mentees: DirectoryAccountItem[] = [];
    const mentors: DirectoryAccountItem[] = [];

    for (const u of users) {
      const id = String(u._id);
      const isMentor = isMentorRole(u.role);
      const terminationStatus =
        u.terminationStatus === "pending_termination"
          ? "pending_termination"
          : "none";

      const baseItem: Omit<
        DirectoryAccountItem,
        "roleType" | "subtitle" | "activeMentorshipsCount"
      > = {
        id,
        name: u.name || (isMentor ? "Alumni Mentor" : "Student Mentee"),
        email: u.email,
        joinedAt: u.createdAt
          ? new Date(u.createdAt).toISOString()
          : new Date().toISOString(),
        terminationStatus,
        terminationReason: u.terminationReason || null,
        terminationRequestedAt: u.terminationRequestedAt
          ? new Date(u.terminationRequestedAt).toISOString()
          : null,
        terminationScheduledFor: u.terminationScheduledFor
          ? new Date(u.terminationScheduledFor).toISOString()
          : null,
        terminationAppealSubmitted: Boolean(u.terminationAppealSubmitted),
        terminationAppealText: u.terminationAppealText || null,
      };

      if (isMentor) {
        const mp = mentorMap.get(id);
        const emb = (u.mentorProfile || {}) as Record<string, unknown>;
        const cap = capacityMap.get(id);
        const jobTitle =
          (mp?.jobTitle as string) || (emb.jobTitle as string) || "Alumni Mentor";
        const company =
          (mp?.company as string) || (emb.company as string) || "";

        mentors.push({
          ...baseItem,
          roleType: "mentor",
          subtitle: company ? `${jobTitle} @ ${company}` : jobTitle,
          verificationStatus: u.verificationStatus || "pending",
          isVerified: Boolean(u.isVerified),
          activeMentorshipsCount:
            cap?.activeMentees ?? mentorActiveCounts.get(id) ?? 0,
          maxMentees: cap?.maxMentees ?? 3,
          acceptingRequests: cap?.acceptingRequests ?? true,
          pauseSource: cap?.pauseSource ?? null,
        });
      } else if (isStudentRole(u.role)) {
        const sp = studentMap.get(id);
        const emb = (u.studentProfile || {}) as Record<string, unknown>;
        const major =
          (sp?.major as string) || (emb.major as string) || "Student";
        const gradYear =
          (sp?.graduationYear as number) || (emb.graduationYear as number);

        mentees.push({
          ...baseItem,
          roleType: "student",
          subtitle: gradYear ? `${major} • Class of ${gradYear}` : major,
          activeMentorshipsCount: studentActiveCounts.get(id) ?? 0,
        });
      }
    }

    const sortByPendingFirst = (a: DirectoryAccountItem, b: DirectoryAccountItem) => {
      if (a.terminationStatus !== b.terminationStatus) {
        return a.terminationStatus === "pending_termination" ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    };

    mentees.sort(sortByPendingFirst);
    mentors.sort(sortByPendingFirst);

    return {
      success: true,
      mentees,
      mentors,
      purgedCount,
    };
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) {
      throw error;
    }
    const plainError = toPlainDatabaseError(error);
    console.error("Failed to fetch governance directory:", plainError);
    return {
      success: false,
      errorCode: classifyOfficerError(plainError),
      error: plainError.message || "Error loading account directory.",
    };
  }
}

/**
 * Initiates a 7-day account termination notice with a mandatory officer reason
 * and dispatches a branded Resend notification email to the user.
 */
export async function initiateAccountTermination(input: {
  userId: string;
  reason: string;
}): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  scheduledFor?: string;
}> {
  try {
    const { officerId, officerName, role, institutionId } =
      await getOfficerContext();

    if (!input.userId || !mongoose.Types.ObjectId.isValid(input.userId)) {
      return { success: false, error: "Valid account ID is required." };
    }

    const trimmedReason =
      typeof input.reason === "string" ? input.reason.trim() : "";
    if (trimmedReason.length < 5) {
      return {
        success: false,
        error: "Please state a clear reason (at least 5 characters).",
      };
    }
    if (trimmedReason.length > 1000) {
      return {
        success: false,
        error: "Reason cannot exceed 1000 characters.",
      };
    }

    const [targetUser, instDoc] = await Promise.all([
      User.findById(input.userId),
      Institution.findOne({ code: institutionId }).select("name").lean(),
    ]);

    if (!targetUser || targetUser.isDeleted === true) {
      return { success: false, error: "Target user account not found." };
    }

    if (isOfficerRole(targetUser.role) || isAdminRole(targetUser.role)) {
      return {
        success: false,
        error: "Officer and administrator accounts cannot be terminated from this directory.",
      };
    }

    const allowedInstIds = getTenantInstitutionIds(institutionId);
    if (
      targetUser.institutionId &&
      !allowedInstIds.includes(targetUser.institutionId) &&
      !(institutionId === "INST-001" && !targetUser.institutionId)
    ) {
      return {
        success: false,
        error: "Forbidden: Target user belongs to a different institution.",
      };
    }

    if (targetUser.terminationStatus === "pending_termination") {
      return {
        success: false,
        error: "This account already has an active 7-day termination notice.",
      };
    }

    const roleType = isMentorRole(targetUser.role) ? "mentor" : "student";
    const roleLabel = roleType === "mentor" ? "Mentor" : "Mentee";
    const targetName = targetUser.name || roleLabel;
    const institutionName = instDoc?.name || DEFAULT_INSTITUTION_NAME;

    const now = new Date();
    const scheduledFor = computeScheduledTerminationDate(now);

    targetUser.terminationStatus = "pending_termination";
    targetUser.terminationReason = trimmedReason;
    targetUser.terminationRequestedAt = now;
    targetUser.terminationScheduledFor = scheduledFor;
    targetUser.terminationRequestedBy = new mongoose.Types.ObjectId(officerId);
    targetUser.terminationAppealSubmitted = false;
    targetUser.terminationAppealText = null;
    targetUser.terminationAppealAt = null;
    await targetUser.save();

    let emailSent = false;
    try {
      if (targetUser.email) {
        const portalLoginUrl = buildEmailUrl("/login");
        const formattedDeadline = scheduledFor.toUTCString();
        const subject = `Important Notice: Your ${institutionName} Alma Account Is Scheduled for Termination`;
        const bodyText =
          `Hello ${targetName},\n\n` +
          `An Alumni Relations Officer (${officerName}) has initiated a ${ACCOUNT_TERMINATION_NOTICE_DAYS}-day termination notice on your ${institutionName} Alma (${roleLabel}) account.\n\n` +
          `Reason given by officer:\n"${trimmedReason}"\n\n` +
          `Scheduled permanent deletion date: ${formattedDeadline}\n\n` +
          `What happens during this ${ACCOUNT_TERMINATION_NOTICE_DAYS}-day notice period:\n` +
          `- When you sign in, portal features are restricted to an Account Termination Notice screen showing your remaining time.\n` +
          `- You may submit a one-time formal grievance/appeal from that notice page for officer review.\n` +
          `- If an officer revokes this notice before the deadline, your account returns to normal.\n` +
          `- Otherwise, your account data, login credentials, and password will be permanently deleted after ${ACCOUNT_TERMINATION_NOTICE_DAYS} days.\n\n` +
          `Review notice or appeal: ${portalLoginUrl}\n\n` +
          `Regards,\nAlumni Relations Office\n${institutionName}`;

        const sendResult = await sendAlmaEmail({
          to: targetUser.email,
          subject,
          text: bodyText,
          html: buildAlmaEmailHtml({
            previewText: `Important ${ACCOUNT_TERMINATION_NOTICE_DAYS}-day notice regarding your ${institutionName} Alma account.`,
            institutionName,
            ctaLabel: "Sign In to View Notice & Appeal",
            ctaPath: "/login",
            ctaVariant: "dark",
            bodyHtml: `
              <p style="font-size: 16px; margin: 0 0 14px 0;">Hello ${escapeHtml(targetName)},</p>
              <p style="font-size: 15px; margin: 0 0 16px 0;">
                An Alumni Relations Officer (<strong>${escapeHtml(officerName)}</strong>) has scheduled your <strong>${escapeHtml(institutionName)}</strong> Alma account (${roleLabel}) for termination following a <strong>${ACCOUNT_TERMINATION_NOTICE_DAYS}-day notice period</strong>.
              </p>
              <div style="background-color: #fff1f2; border-left: 4px solid #e11d48; padding: 14px 16px; margin: 18px 0; border-radius: 6px;">
                <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #9f1239;">
                  Reason Given by Officer
                </p>
                <p style="margin: 0; font-size: 14px; color: #881337;">${escapeHtml(trimmedReason).replace(/\n/g, "<br />")}</p>
              </div>
              <p style="font-size: 14px; color: #334155; margin: 0 0 12px 0;">
                <strong>Scheduled permanent deletion:</strong> ${escapeHtml(formattedDeadline)}
              </p>
              <ul style="font-size: 14px; color: #475569; padding-left: 20px; margin: 0 0 10px 0;">
                <li>During these ${ACCOUNT_TERMINATION_NOTICE_DAYS} days, signing in displays only the Account Termination Notice page with your remaining countdown.</li>
                <li>You have a <strong>one-time grievance appeal</strong> option on that notice page if you believe this action requires review.</li>
                <li>Unless revoked by an officer before the deadline, your account data, login email, and password will be permanently deleted.</li>
              </ul>
            `,
          }),
        });
        emailSent = sendResult.sent;
        if (sendResult.error) {
          console.warn(
            `[ALMA EMAIL] Account termination notice error for ${targetUser.email}:`,
            sendResult.error
          );
        }
      }
    } catch (mailErr) {
      console.warn("[ALMA EMAIL] Account termination email failed (non-fatal):", mailErr);
    }

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "ACCOUNT_TERMINATION_INITIATED",
      resource: "User",
      resourceId: String(targetUser._id),
      details: {
        targetUserId: String(targetUser._id),
        targetName,
        targetRole: roleType,
        reason: trimmedReason,
        scheduledFor: scheduledFor.toISOString(),
        initiatedBy: officerName,
        emailSent,
      },
      timestamp: now,
    });

    await Promise.all([
      invalidateCache(`officer:dashboard:${institutionId}`),
      invalidateMentorDirectoryCache(institutionId),
    ]);

    revalidatePath("/officer/governance");
    revalidatePath("/officer");
    revalidatePath("/officer", "layout");

    return {
      success: true,
      scheduledFor: scheduledFor.toISOString(),
      message: `${ACCOUNT_TERMINATION_NOTICE_DAYS}-day termination notice initiated for ${targetName}.${emailSent ? " Email notification sent." : ""}`,
    };
  } catch (error) {
    console.error("Failed to initiate account termination:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Error scheduling account termination.",
    };
  }
}

/**
 * Revokes an active 7-day termination notice and restores normal account access.
 */
export async function revokeAccountTermination(input: {
  userId: string;
}): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const { officerId, officerName, role, institutionId } =
      await getOfficerContext();

    if (!input.userId || !mongoose.Types.ObjectId.isValid(input.userId)) {
      return { success: false, error: "Valid account ID is required." };
    }

    const [targetUser, instDoc] = await Promise.all([
      User.findById(input.userId),
      Institution.findOne({ code: institutionId }).select("name").lean(),
    ]);

    if (!targetUser || targetUser.isDeleted === true) {
      return { success: false, error: "User account not found." };
    }

    const allowedInstIds = getTenantInstitutionIds(institutionId);
    if (
      targetUser.institutionId &&
      !allowedInstIds.includes(targetUser.institutionId) &&
      !(institutionId === "INST-001" && !targetUser.institutionId)
    ) {
      return {
        success: false,
        error: "Forbidden: Target user belongs to a different institution.",
      };
    }

    if (targetUser.terminationStatus !== "pending_termination") {
      return {
        success: false,
        error: "This account is not currently pending termination.",
      };
    }

    const roleType = isMentorRole(targetUser.role) ? "mentor" : "student";
    const roleLabel = roleType === "mentor" ? "Mentor" : "Mentee";
    const targetName = targetUser.name || roleLabel;
    const institutionName = instDoc?.name || DEFAULT_INSTITUTION_NAME;

    const now = new Date();
    targetUser.terminationStatus = "none";
    targetUser.terminationReason = null;
    targetUser.terminationRequestedAt = null;
    targetUser.terminationScheduledFor = null;
    targetUser.terminationRequestedBy = null;
    targetUser.terminationAppealSubmitted = false;
    targetUser.terminationAppealText = null;
    targetUser.terminationAppealAt = null;
    await targetUser.save();

    await Grievance.updateMany(
      {
        reporterId: targetUser._id,
        category: "account_termination",
        status: { $ne: "resolved" },
      },
      {
        $set: {
          status: "resolved",
          resolvedBy: new mongoose.Types.ObjectId(officerId),
          resolvedByName: officerName,
          resolvedAt: now,
          resolutionNote: "Account termination notice revoked by officer.",
        },
      }
    );

    let emailSent = false;
    try {
      if (targetUser.email) {
        const portalLoginUrl = buildEmailUrl("/login");
        const subject = `Good News: Your ${institutionName} Alma Account Termination Has Been Revoked`;
        const bodyText =
          `Hello ${targetName},\n\n` +
          `An Alumni Relations Officer (${officerName}) has revoked the scheduled termination notice on your ${institutionName} Alma (${roleLabel}) account.\n\n` +
          `Your account access has been fully restored and you may continue using Alma normally.\n\n` +
          `Sign in to Alma: ${portalLoginUrl}\n\n` +
          `Warm regards,\nAlumni Relations Office\n${institutionName}`;

        const sendResult = await sendAlmaEmail({
          to: targetUser.email,
          subject,
          text: bodyText,
          html: buildAlmaEmailHtml({
            previewText: `Your ${institutionName} Alma account has been restored.`,
            institutionName,
            ctaLabel: "Open Alma Portal",
            ctaPath: "/login",
            ctaVariant: "emerald",
            bodyHtml: `
              <p style="font-size: 16px; margin: 0 0 14px 0;">Hello ${escapeHtml(targetName)},</p>
              <p style="font-size: 15px; margin: 0 0 16px 0;">
                Good news! An Alumni Relations Officer (<strong>${escapeHtml(officerName)}</strong>) has revoked the scheduled termination notice on your <strong>${escapeHtml(institutionName)}</strong> Alma (${roleLabel}) account.
              </p>
              <div style="background-color: #ecfdf5; border-left: 4px solid #10b981; padding: 14px 16px; margin: 18px 0; border-radius: 6px;">
                <p style="margin: 0; font-size: 14px; color: #065f46;">
                  Your profile, mentorship data, and portal access are completely restored.
                </p>
              </div>
            `,
          }),
        });
        emailSent = sendResult.sent;
      }
    } catch (mailErr) {
      console.warn("[ALMA EMAIL] Account restoration email failed (non-fatal):", mailErr);
    }

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "ACCOUNT_TERMINATION_REVOKED",
      resource: "User",
      resourceId: String(targetUser._id),
      details: {
        targetUserId: String(targetUser._id),
        targetName,
        targetRole: roleType,
        revokedBy: officerName,
        emailSent,
      },
      timestamp: new Date(),
    });

    await Promise.all([
      invalidateCache(`officer:dashboard:${institutionId}`),
      invalidateMentorDirectoryCache(institutionId),
    ]);

    revalidatePath("/officer/governance");
    revalidatePath("/officer");
    revalidatePath("/officer", "layout");

    return {
      success: true,
      message: `Account termination revoked for ${targetName}. Access restored.${emailSent ? " Restoration email sent." : ""}`,
    };
  } catch (error) {
    console.error("Failed to revoke account termination:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Error revoking account termination.",
    };
  }
}

/**
 * Allows a blocked mentor or mentee within their 7-day notice period to submit
 * a one-time formal appeal / grievance against scheduled account termination.
 */
export async function submitOneTimeTerminationAppeal(
  appealText: string
): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  submittedAt?: string;
}> {
  try {
    const session = await verifySessionUser({ allowPendingTermination: true });
    if (!session) {
      return { success: false, error: "Authentication required." };
    }

    if (session.terminationStatus !== "pending_termination") {
      return {
        success: false,
        error: "Your account does not have an active termination notice.",
      };
    }

    const trimmedAppeal =
      typeof appealText === "string" ? appealText.trim() : "";
    if (trimmedAppeal.length < 10) {
      return {
        success: false,
        error: "Please write at least 10 characters explaining your appeal.",
      };
    }
    if (trimmedAppeal.length > 1500) {
      return {
        success: false,
        error: "Appeal cannot exceed 1500 characters.",
      };
    }

    const now = new Date();
    const updatedUser = await User.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(session.userId),
        terminationStatus: "pending_termination",
        terminationAppealSubmitted: { $ne: true },
      },
      {
        $set: {
          terminationAppealSubmitted: true,
          terminationAppealText: trimmedAppeal,
          terminationAppealAt: now,
        },
      },
      { new: true }
    );

    if (!updatedUser) {
      return {
        success: false,
        error:
          "Your one-time appeal has already been submitted during this notice period.",
      };
    }

    const reporterRole = isMentorRole(session.role) ? "mentor" : "student";
    const existingOpenTerminationGrievance = await Grievance.findOne({
      reporterId: new mongoose.Types.ObjectId(session.userId),
      category: "account_termination",
      status: { $ne: "resolved" },
    }).lean();

    if (!existingOpenTerminationGrievance) {
      await Grievance.create({
        institutionId: session.institutionId || "INST-001",
        reporterId: new mongoose.Types.ObjectId(session.userId),
        reporterName: session.name,
        reporterRole,
        category: "account_termination",
        subject: "Account Termination Appeal (7-Day Notice)",
        status: "open",
        userMessagesCount: 1,
        messages: [
          {
            senderId: new mongoose.Types.ObjectId(session.userId),
            senderRole: reporterRole,
            senderName: session.name,
            body: trimmedAppeal,
            createdAt: now,
          },
        ],
      });
    }

    await AuditLog.create({
      institutionId: session.institutionId || "INST-001",
      actorId: new mongoose.Types.ObjectId(session.userId),
      actorRole: session.role,
      action: "TERMINATION_APPEAL_SUBMITTED",
      resource: "User",
      resourceId: session.userId,
      details: {
        targetUserId: session.userId,
        targetName: session.name,
        targetRole: reporterRole,
        appeal: trimmedAppeal,
      },
      timestamp: now,
    });

    revalidatePath("/account-notice");
    revalidatePath("/officer/governance");
    revalidatePath("/officer", "layout");

    return {
      success: true,
      submittedAt: now.toISOString(),
      message:
        "Your one-time grievance appeal has been submitted to the Alumni Relations Office.",
    };
  } catch (error) {
    console.error("Failed to submit termination appeal:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Unable to submit appeal. Please try again.",
    };
  }
}

// ============================================================================
// OFFICER IN-APP BROADCASTS (Alumni Only / Mentees Only / Both)
// ============================================================================

export interface OfficerBroadcastItem {
  id: string;
  title: string;
  content: string;
  targetAudience: OfficerBroadcastAudience;
  priority: OfficerBroadcastPriority;
  authorName: string;
  isRead?: boolean;
  createdAt: string;
}

function serializeOfficerBroadcast(
  doc: {
    _id: unknown;
    title: string;
    content: string;
    targetAudience: OfficerBroadcastAudience;
    priority?: OfficerBroadcastPriority;
    authorName: string;
    readBy?: string[];
    createdAt?: Date;
  },
  viewerUserId?: string
): OfficerBroadcastItem {
  return {
    id: String(doc._id),
    title: doc.title,
    content: doc.content,
    targetAudience: doc.targetAudience,
    priority: doc.priority || "normal",
    authorName: doc.authorName || "Alumni Relations Office",
    ...(viewerUserId
      ? { isRead: Array.isArray(doc.readBy) && doc.readBy.includes(viewerUserId) }
      : {}),
    createdAt: doc.createdAt
      ? new Date(doc.createdAt).toISOString()
      : new Date().toISOString(),
  };
}

/**
 * Lists institutional officer broadcasts for the Governance Hub manager.
 */
export async function getOfficerBroadcastsForOfficer(): Promise<{
  success: boolean;
  broadcasts?: OfficerBroadcastItem[];
  error?: string;
}> {
  try {
    const { institutionId } = await getOfficerContext();
    const tenantIds = getTenantInstitutionIds(institutionId);
    const docs = await OfficerBroadcast.find({
      institutionId: { $in: tenantIds },
      isDeleted: { $ne: true },
    })
      .sort({ createdAt: -1 })
      .limit(40)
      .lean();

    return {
      success: true,
      broadcasts: docs.map((doc) => serializeOfficerBroadcast(doc)),
    };
  } catch (error) {
    console.error("Failed to fetch officer broadcasts:", error);
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Error loading broadcasts.",
    };
  }
}

/**
 * Publishes an in-app institutional broadcast targeted to Alumni only,
 * Mentees only, or Both. Dispatched purely in-app (no bulk email).
 */
export async function createOfficerBroadcast(input: {
  targetAudience: OfficerBroadcastAudience;
  title: string;
  content: string;
  priority?: OfficerBroadcastPriority;
}): Promise<{
  success: boolean;
  broadcast?: OfficerBroadcastItem;
  error?: string;
}> {
  try {
    const { officerId, officerName, role, institutionId } =
      await getOfficerContext();

    if (!["alumni", "mentees", "both"].includes(input.targetAudience)) {
      return { success: false, error: "Invalid target audience selected." };
    }

    const title = typeof input.title === "string" ? input.title.trim() : "";
    const content =
      typeof input.content === "string" ? input.content.trim() : "";
    const priority: OfficerBroadcastPriority =
      input.priority === "important" ? "important" : "normal";

    if (title.length < 3 || title.length > 160) {
      return {
        success: false,
        error: "Broadcast title must be between 3 and 160 characters.",
      };
    }
    if (content.length < 5 || content.length > 4000) {
      return {
        success: false,
        error: "Broadcast message must be between 5 and 4000 characters.",
      };
    }

    const doc = await OfficerBroadcast.create({
      institutionId,
      authorId: new mongoose.Types.ObjectId(officerId),
      authorName: officerName,
      targetAudience: input.targetAudience,
      title,
      content,
      priority,
    });

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "OFFICER_BROADCAST_CREATED",
      resource: "OfficerBroadcast",
      resourceId: String(doc._id),
      details: {
        title,
        targetAudience: input.targetAudience,
        priority,
      },
      timestamp: new Date(),
    });

    revalidatePath("/officer/governance");
    revalidatePath("/student/dashboard");
    revalidatePath("/student/mentorship");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/mentor/chat");

    return {
      success: true,
      broadcast: serializeOfficerBroadcast(doc),
    };
  } catch (error) {
    console.error("Failed to create officer broadcast:", error);
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Error publishing broadcast.",
    };
  }
}

/**
 * Soft-deletes an officer institutional broadcast.
 */
export async function deleteOfficerBroadcast(
  broadcastId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { officerId, role, institutionId } = await getOfficerContext();
    if (!broadcastId || !mongoose.Types.ObjectId.isValid(broadcastId)) {
      return { success: false, error: "Invalid broadcast identifier." };
    }

    const tenantIds = getTenantInstitutionIds(institutionId);
    const updated = await OfficerBroadcast.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(broadcastId),
        institutionId: { $in: tenantIds },
        isDeleted: { $ne: true },
      },
      { $set: { isDeleted: true } },
      { new: true }
    );

    if (!updated) {
      return { success: false, error: "Broadcast not found." };
    }

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "OFFICER_BROADCAST_DELETED",
      resource: "OfficerBroadcast",
      resourceId: broadcastId,
      details: { title: updated.title },
      timestamp: new Date(),
    });

    revalidatePath("/officer/governance");
    revalidatePath("/student/dashboard");
    revalidatePath("/student/mentorship");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/mentor/chat");

    return { success: true };
  } catch (error) {
    console.error("Failed to delete officer broadcast:", error);
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Error removing broadcast.",
    };
  }
}

function buildRecipientBroadcastScopeFilter(session: {
  role: string;
  institutionId?: string;
}): Record<string, unknown> | null {
  const isMentor = isMentorRole(session.role);
  const isStudent = isStudentRole(session.role);
  if (!isMentor && !isStudent) {
    return null;
  }

  const allowedAudiences: OfficerBroadcastAudience[] = isMentor
    ? ["alumni", "both"]
    : ["mentees", "both"];
  const tenantIds = getTenantInstitutionIds(session.institutionId || "INST-001");

  return {
    institutionId: { $in: tenantIds },
    targetAudience: { $in: allowedAudiences },
    isDeleted: { $ne: true },
  };
}

/**
 * Returns institutional officer broadcasts targeted to the current mentor or mentee.
 */
export async function getOfficerBroadcastsForRecipient(options?: {
  unreadOnly?: boolean;
}): Promise<{
  success: boolean;
  broadcasts: OfficerBroadcastItem[];
}> {
  try {
    const session = await verifySessionUser();
    if (!session) {
      return { success: false, broadcasts: [] };
    }

    const baseFilter = buildRecipientBroadcastScopeFilter(session);
    if (!baseFilter) {
      return { success: true, broadcasts: [] };
    }

    await connectDB();

    const filter: Record<string, unknown> = {
      ...baseFilter,
      ...(options?.unreadOnly ? { readBy: { $ne: session.userId } } : {}),
    };

    // Query the underlying collection directly so stale HMR Mongoose schemas
    // in dev cannot ignore `readBy` filters or strip the field on writes.
    const docs = (await OfficerBroadcast.collection
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(10)
      .toArray()) as unknown as Array<{
      _id: unknown;
      title: string;
      content: string;
      targetAudience: OfficerBroadcastAudience;
      priority?: OfficerBroadcastPriority;
      authorName: string;
      readBy?: string[];
      createdAt?: Date;
    }>;

    const visibleDocs = options?.unreadOnly
      ? docs.filter(
          (doc) =>
            !Array.isArray(doc.readBy) || !doc.readBy.includes(session.userId)
        )
      : docs;

    return {
      success: true,
      broadcasts: visibleDocs.map((doc) =>
        serializeOfficerBroadcast(doc, session.userId)
      ),
    };
  } catch (error) {
    console.error("Failed to load institutional broadcasts:", error);
    return { success: false, broadcasts: [] };
  }
}

/**
 * Permanently marks the given officer broadcast announcements as read for the
 * authenticated student or mentor so they no longer pop up on dashboard visits.
 */
export async function markOfficerBroadcastsRead(
  broadcastIds: string[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await verifySessionUser();
    if (!session) {
      return { success: false, error: "Authentication required." };
    }

    const baseFilter = buildRecipientBroadcastScopeFilter(session);
    if (!baseFilter) {
      return { success: false, error: "Unauthorized role." };
    }

    const validIds = Array.from(
      new Set(
        (Array.isArray(broadcastIds) ? broadcastIds : []).filter((id) =>
          mongoose.Types.ObjectId.isValid(id)
        )
      )
    ).slice(0, 20);

    if (validIds.length === 0) {
      return { success: true };
    }

    await connectDB();

    const objectIds = validIds.map((id) => new mongoose.Types.ObjectId(id));

    await OfficerBroadcast.collection.updateMany(
      {
        ...baseFilter,
        _id: { $in: objectIds },
      },
      {
        $addToSet: { readBy: session.userId },
        $set: { updatedAt: new Date() },
      }
    );

    revalidatePath("/student/dashboard");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/mentor/chat");
    revalidatePath("/student/mentorship");
    revalidatePath("/student/mentorship/[mentorId]/chat", "page");

    return { success: true };
  } catch (error) {
    console.error("Failed to mark officer broadcasts as read:", error);
    return {
      success: false,
      error: "Unable to save announcement status. Please try again.",
    };
  }
}

// ============================================================================
// FORMAL GRIEVANCES (1 Active Ticket at a Time, 1 Initial + 2 Replies Limit)
// ============================================================================

const MAX_USER_MESSAGES_PER_GRIEVANCE = 3;

export type GrievanceCategory =
  | "account_termination"
  | "mentorship_conduct"
  | "technical"
  | "other";

export type GrievanceStatus = "open" | "under_review" | "resolved";

export interface GrievanceMessageItem {
  senderId: string;
  senderRole: "student" | "mentor" | "officer";
  senderName: string;
  body: string;
  createdAt: string;
}

export interface GrievanceTicketItem {
  id: string;
  reporterId: string;
  reporterName: string;
  reporterRole: "student" | "mentor";
  category: GrievanceCategory;
  subject: string;
  status: GrievanceStatus;
  userMessagesCount: number;
  remainingFollowUps: number;
  messages: GrievanceMessageItem[];
  resolvedByName?: string | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

function serializeGrievance(doc: {
  _id: unknown;
  reporterId: unknown;
  reporterName: string;
  reporterRole: "student" | "mentor";
  category: GrievanceCategory;
  subject: string;
  status: GrievanceStatus;
  userMessagesCount: number;
  messages: Array<{
    senderId: unknown;
    senderRole: "student" | "mentor" | "officer";
    senderName: string;
    body: string;
    createdAt: Date;
  }>;
  resolvedByName?: string | null;
  resolvedAt?: Date | null;
  resolutionNote?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}): GrievanceTicketItem {
  const used = Math.max(1, doc.userMessagesCount || 1);
  return {
    id: String(doc._id),
    reporterId: String(doc.reporterId),
    reporterName: doc.reporterName,
    reporterRole: doc.reporterRole,
    category: doc.category,
    subject: doc.subject,
    status: doc.status,
    userMessagesCount: used,
    remainingFollowUps: Math.max(0, MAX_USER_MESSAGES_PER_GRIEVANCE - used),
    messages: (doc.messages || []).map((m) => ({
      senderId: String(m.senderId),
      senderRole: m.senderRole,
      senderName: m.senderName,
      body: m.body,
      createdAt: m.createdAt
        ? new Date(m.createdAt).toISOString()
        : new Date().toISOString(),
    })),
    resolvedByName: doc.resolvedByName || null,
    resolvedAt: doc.resolvedAt ? new Date(doc.resolvedAt).toISOString() : null,
    resolutionNote: doc.resolutionNote || null,
    createdAt: doc.createdAt
      ? new Date(doc.createdAt).toISOString()
      : new Date().toISOString(),
    updatedAt: doc.updatedAt
      ? new Date(doc.updatedAt).toISOString()
      : new Date().toISOString(),
  };
}

/**
 * Loads formal grievances for the authenticated student or alumni mentor.
 */
export async function getMyGrievances(): Promise<{
  success: boolean;
  activeGrievance: GrievanceTicketItem | null;
  history: GrievanceTicketItem[];
  canOpenNewGrievance: boolean;
  error?: string;
}> {
  try {
    const session = await verifySessionUser();
    if (!session) {
      return {
        success: false,
        activeGrievance: null,
        history: [],
        canOpenNewGrievance: false,
        error: "Authentication required.",
      };
    }

    if (!isStudentRole(session.role) && !isMentorRole(session.role)) {
      return {
        success: false,
        activeGrievance: null,
        history: [],
        canOpenNewGrievance: false,
        error: "Formal grievance channel is reserved for mentees and mentors.",
      };
    }

    if (!mongoose.Types.ObjectId.isValid(session.userId)) {
      return {
        success: false,
        activeGrievance: null,
        history: [],
        canOpenNewGrievance: false,
        error: "Invalid user account identifier.",
      };
    }

    const docs = await Grievance.find({
      reporterId: new mongoose.Types.ObjectId(session.userId),
    })
      .sort({ updatedAt: -1 })
      .limit(20)
      .lean();

    const serialized = docs.map(serializeGrievance);
    const activeGrievance =
      serialized.find((g) => g.status !== "resolved") || null;
    const history = serialized.filter((g) => g.status === "resolved");

    return {
      success: true,
      activeGrievance,
      history,
      canOpenNewGrievance: !activeGrievance,
    };
  } catch (error) {
    console.error("Failed to fetch grievances:", error);
    return {
      success: false,
      activeGrievance: null,
      history: [],
      canOpenNewGrievance: false,
      error: "Unable to load your formal grievances.",
    };
  }
}

/**
 * Opens a new formal grievance with the Alumni Relations Office.
 * Blocked strictly if an unresolved ticket already exists.
 */
export async function createFormalGrievance(input: {
  category: Exclude<GrievanceCategory, "account_termination">;
  subject: string;
  body: string;
}): Promise<{
  success: boolean;
  grievance?: GrievanceTicketItem;
  error?: string;
}> {
  try {
    const session = await verifySessionUser();
    if (!session) {
      return { success: false, error: "Authentication required." };
    }

    const isMentor = isMentorRole(session.role);
    const isStudent = isStudentRole(session.role);
    if (!isMentor && !isStudent) {
      return {
        success: false,
        error: "Only mentees and mentors may submit formal grievances.",
      };
    }

    if (!mongoose.Types.ObjectId.isValid(session.userId)) {
      return { success: false, error: "Invalid user account identifier." };
    }

    if (!["mentorship_conduct", "technical", "other"].includes(input.category)) {
      return { success: false, error: "Invalid grievance category selected." };
    }

    const subject =
      typeof input.subject === "string" ? input.subject.trim() : "";
    const body = typeof input.body === "string" ? input.body.trim() : "";

    if (subject.length < 5 || subject.length > 180) {
      return {
        success: false,
        error: "Subject must be between 5 and 180 characters.",
      };
    }
    if (body.length < 10 || body.length > 2000) {
      return {
        success: false,
        error: "Description must be between 10 and 2000 characters.",
      };
    }

    const reporterObjectId = new mongoose.Types.ObjectId(session.userId);
    const existingOpen = await Grievance.findOne({
      reporterId: reporterObjectId,
      status: { $ne: "resolved" },
    }).lean();

    if (existingOpen) {
      return {
        success: false,
        error:
          "You already have an unresolved grievance. Wait until an officer resolves it before opening a new one.",
      };
    }

    const reporterRole = isMentor ? "mentor" : "student";
    const now = new Date();
    const doc = await Grievance.create({
      institutionId: session.institutionId || "INST-001",
      reporterId: reporterObjectId,
      reporterName: session.name,
      reporterRole,
      category: input.category,
      subject,
      status: "open",
      userMessagesCount: 1,
      messages: [
        {
          senderId: reporterObjectId,
          senderRole: reporterRole,
          senderName: session.name,
          body,
          createdAt: now,
        },
      ],
    });

    await AuditLog.create({
      institutionId: session.institutionId || "INST-001",
      actorId: reporterObjectId,
      actorRole: session.role,
      action: "FORMAL_GRIEVANCE_SUBMITTED",
      resource: "Grievance",
      resourceId: String(doc._id),
      details: {
        reporterName: session.name,
        reporterRole,
        category: input.category,
        subject,
      },
      timestamp: now,
    });

    revalidatePath("/officer/governance");
    revalidatePath("/officer", "layout");
    revalidatePath("/account-notice");
    revalidatePath("/mentor/chat");
    revalidatePath("/student/mentorship");

    return {
      success: true,
      grievance: serializeGrievance(doc),
    };
  } catch (error) {
    console.error("Failed to create formal grievance:", error);
    return {
      success: false,
      error: "Unable to submit grievance right now.",
    };
  }
}

/**
 * Adds a limited follow-up reply (up to 2 follow-ups after initial submission)
 * from the reporting student or mentor onto their unresolved grievance.
 */
export async function replyToMyGrievance(input: {
  grievanceId: string;
  body: string;
}): Promise<{
  success: boolean;
  grievance?: GrievanceTicketItem;
  error?: string;
}> {
  try {
    const session = await verifySessionUser();
    if (!session) {
      return { success: false, error: "Authentication required." };
    }

    const isMentor = isMentorRole(session.role);
    const isStudent = isStudentRole(session.role);
    if (!isMentor && !isStudent) {
      return {
        success: false,
        error: "Only mentees and mentors may reply to formal grievances.",
      };
    }

    if (!mongoose.Types.ObjectId.isValid(session.userId)) {
      return { success: false, error: "Invalid user account identifier." };
    }

    if (!input.grievanceId || !mongoose.Types.ObjectId.isValid(input.grievanceId)) {
      return { success: false, error: "Invalid grievance identifier." };
    }

    const body = typeof input.body === "string" ? input.body.trim() : "";
    if (body.length < 3 || body.length > 2000) {
      return {
        success: false,
        error: "Follow-up reply must be between 3 and 2000 characters.",
      };
    }

    const reporterRole = isMentorRole(session.role) ? "mentor" : "student";
    const now = new Date();

    const updated = await Grievance.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(input.grievanceId),
        reporterId: new mongoose.Types.ObjectId(session.userId),
        status: { $ne: "resolved" },
        userMessagesCount: { $lt: MAX_USER_MESSAGES_PER_GRIEVANCE },
      },
      {
        $inc: { userMessagesCount: 1 },
        $push: {
          messages: {
            senderId: new mongoose.Types.ObjectId(session.userId),
            senderRole: reporterRole,
            senderName: session.name,
            body,
            createdAt: now,
          },
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      const existing = await Grievance.findOne({
        _id: new mongoose.Types.ObjectId(input.grievanceId),
        reporterId: new mongoose.Types.ObjectId(session.userId),
      }).lean();
      if (!existing) {
        return { success: false, error: "Grievance not found." };
      }
      if (existing.status === "resolved") {
        return {
          success: false,
          error: "This grievance has already been marked as resolved.",
        };
      }
      return {
        success: false,
        error:
          "You have reached the maximum limit of 2 follow-up replies on this active grievance.",
      };
    }

    revalidatePath("/officer/governance");
    revalidatePath("/officer", "layout");
    revalidatePath("/account-notice");
    revalidatePath("/mentor/chat");
    revalidatePath("/student/mentorship");

    return {
      success: true,
      grievance: serializeGrievance(updated),
    };
  } catch (error) {
    console.error("Failed to reply to grievance:", error);
    return { success: false, error: "Unable to send follow-up reply." };
  }
}

/**
 * Loads all institutional formal grievances for Officer Governance Hub review.
 */
export async function getOfficerGrievances(): Promise<{
  success: boolean;
  grievances?: GrievanceTicketItem[];
  error?: string;
}> {
  try {
    const { institutionId } = await getOfficerContext();
    const tenantIds = getTenantInstitutionIds(institutionId);
    const docs = await Grievance.find({
      institutionId: { $in: tenantIds },
    })
      .sort({ updatedAt: -1 })
      .limit(80)
      .lean();

    const serialized = docs.map(serializeGrievance);
    serialized.sort((a, b) => {
      const aResolved = a.status === "resolved" ? 1 : 0;
      const bResolved = b.status === "resolved" ? 1 : 0;
      if (aResolved !== bResolved) return aResolved - bResolved;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

    return {
      success: true,
      grievances: serialized,
    };
  } catch (error) {
    console.error("Failed to fetch officer grievances:", error);
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Error loading grievances.",
    };
  }
}

/**
 * Appends an official officer response onto an unresolved grievance thread.
 */
export async function replyToGrievanceAsOfficer(input: {
  grievanceId: string;
  body: string;
}): Promise<{
  success: boolean;
  grievance?: GrievanceTicketItem;
  error?: string;
}> {
  try {
    const { officerId, officerName, role, institutionId } =
      await getOfficerContext();
    if (!input.grievanceId || !mongoose.Types.ObjectId.isValid(input.grievanceId)) {
      return { success: false, error: "Invalid grievance identifier." };
    }

    const body = typeof input.body === "string" ? input.body.trim() : "";
    if (body.length < 3 || body.length > 2000) {
      return {
        success: false,
        error: "Officer response must be between 3 and 2000 characters.",
      };
    }

    const tenantIds = getTenantInstitutionIds(institutionId);
    const now = new Date();
    const updated = await Grievance.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(input.grievanceId),
        institutionId: { $in: tenantIds },
        status: { $ne: "resolved" },
      },
      {
        $set: { status: "under_review" },
        $push: {
          messages: {
            senderId: new mongoose.Types.ObjectId(officerId),
            senderRole: "officer",
            senderName: officerName,
            body,
            createdAt: now,
          },
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      return {
        success: false,
        error: "Grievance not found or already marked resolved.",
      };
    }

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "OFFICER_GRIEVANCE_REPLIED",
      resource: "Grievance",
      resourceId: String(updated._id),
      details: {
        reporterName: updated.reporterName,
        subject: updated.subject,
      },
      timestamp: now,
    });

    revalidatePath("/officer/governance");
    revalidatePath("/officer", "layout");
    revalidatePath("/account-notice");
    revalidatePath("/mentor/chat");
    revalidatePath("/student/mentorship");

    return {
      success: true,
      grievance: serializeGrievance(updated),
    };
  } catch (error) {
    console.error("Failed to reply to grievance as officer:", error);
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Error sending officer reply.",
    };
  }
}

/**
 * Marks an institutional grievance as resolved, unlocking the user's quota
 * to submit a future formal grievance if needed.
 */
export async function resolveGrievanceAsOfficer(input: {
  grievanceId: string;
  resolutionNote?: string;
}): Promise<{
  success: boolean;
  grievance?: GrievanceTicketItem;
  error?: string;
}> {
  try {
    const { officerId, officerName, role, institutionId } =
      await getOfficerContext();
    if (!input.grievanceId || !mongoose.Types.ObjectId.isValid(input.grievanceId)) {
      return { success: false, error: "Invalid grievance identifier." };
    }

    const note =
      typeof input.resolutionNote === "string"
        ? input.resolutionNote.trim()
        : "";
    if (note.length > 1000) {
      return {
        success: false,
        error: "Resolution note cannot exceed 1000 characters.",
      };
    }

    const tenantIds = getTenantInstitutionIds(institutionId);
    const now = new Date();
    const updated = await Grievance.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(input.grievanceId),
        institutionId: { $in: tenantIds },
        status: { $ne: "resolved" },
      },
      {
        $set: {
          status: "resolved",
          resolvedBy: new mongoose.Types.ObjectId(officerId),
          resolvedByName: officerName,
          resolvedAt: now,
          ...(note ? { resolutionNote: note } : {}),
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      return {
        success: false,
        error: "Grievance not found or already resolved.",
      };
    }

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "OFFICER_GRIEVANCE_RESOLVED",
      resource: "Grievance",
      resourceId: String(updated._id),
      details: {
        reporterName: updated.reporterName,
        subject: updated.subject,
        ...(note ? { resolutionNote: note } : {}),
      },
      timestamp: now,
    });

    revalidatePath("/officer/governance");
    revalidatePath("/officer", "layout");
    revalidatePath("/account-notice");
    revalidatePath("/mentor/chat");
    revalidatePath("/student/mentorship");

    return {
      success: true,
      grievance: serializeGrievance(updated),
    };
  } catch (error) {
    console.error("Failed to resolve grievance:", error);
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Error resolving grievance.",
    };
  }
}
