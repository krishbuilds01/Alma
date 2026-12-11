"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { toPlainDatabaseError } from "@/lib/db";
import {
  User,
  AlumniProfile,
  MentorProfile,
  StudentProfile,
} from "@/lib/models/User";
import {
  VerificationRequest,
} from "@/lib/models/Verification";
import {
  Mentorship,
  MentorCapacity,
  Session,
} from "@/lib/models/Mentorship";
import {
  EngagementSnapshot,
  AuditLog,
} from "@/lib/models/Analytics";
import { Feedback } from "@/lib/models/Feedback";
import { Institution } from "@/lib/models/Institution";
import { isMentorRole, isStudentRole } from "@/lib/token-verify";
import {
  classifyOfficerError,
  getOfficerContext,
  getTenantInstitutionIds,
  getTenantUserFilter,
  type OfficerActionErrorCode,
} from "@/lib/officer-context";
import {
  generateStrongTemporaryPassword,
  validatePasswordStrength,
} from "@/lib/admin-context";
import { writeSystemLog } from "@/lib/models/SystemLog";
import { getMentorImpactStats } from "@/lib/utils/mentor-stats";
import {
  mapMentorProfileViewData,
  mapStudentProfileViewData,
  type MentorPublicProfileViewData,
  type StudentCareerProfileViewData,
} from "@/lib/utils/profile-view";
import { getCached, setCached, invalidateCache } from "@/lib/redis";
import {
  DEFAULT_INSTITUTION_DOMAIN,
  DEFAULT_INSTITUTION_NAME,
  REDIS_OFFICER_DASHBOARD_CACHE_TTL_SECONDS,
} from "@/lib/config";
import {
  buildAlmaEmailHtml,
  buildEmailUrl,
  escapeHtml,
  sendAlmaEmail,
} from "@/lib/email";
import { invalidateMentorDirectoryCache } from "@/lib/dal";
import { syncMentorProfileToMlService } from "@/lib/recommendation/sync";

// ----------------------------------------------------------------------------
// 1. DASHBOARD OVERVIEW DATA
// ----------------------------------------------------------------------------
export type OfficerDashboardSuccess = {
  success: true;
  officer: {
    id: string;
    name: string;
    role: "administrator" | "alumni_relations_officer";
    institutionId: string;
    institutionName: string;
  };
  metrics: {
    pendingVerifications: number;
    verifiedAlumni: number;
    activeMentorships: number;
    stalledMentorships: number;
    mentorSaturationRate: number;
    totalMentors: number;
    satisfactionScore: number | null;
    satisfactionCount: number;
  };
  momentumDistribution: Array<{ name: string; count: number; fill: string }>;
  capacityDistribution: Array<{ status: string; count: number; fill: string }>;
  saturatedMentors: Array<{
    id: string;
    mentorId: string;
    name: string;
    activeMentees: number;
    maxMentees: number;
  }>;
  recentVerifications: Array<{
    id: string;
    alumnusName: string;
    alumnusId: string;
    degree: string;
    graduationYear: number;
    institutionalIdentifier: string;
    status: string;
    submittedAt: string;
    documentCount: number;
  }>;
  recentPairings: Array<{
    id: string;
    studentId: string;
    studentName: string;
    mentorId: string;
    mentorName: string;
    daysInactive: number;
    health: "healthy" | "at_risk" | "stalled";
    canNudge: boolean;
    cooldownRemainingDays: number;
    startDate: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    resource: string;
    timestamp: string;
    actorRole: string;
    details: Record<string, unknown>;
  }>;
};

export type OfficerDashboardError = {
  success: false;
  error: string;
  errorCode?: OfficerActionErrorCode;
};

export type OfficerDashboardResult = OfficerDashboardSuccess | OfficerDashboardError;

export async function getOfficerDashboardData(): Promise<OfficerDashboardResult> {
  try {
    const { officerId, officerName, role, institutionId } = await getOfficerContext();

    // 0. Upstash Redis Cache Check
    const cacheKey = `officer:dashboard:${institutionId}`;
    const cachedData = await getCached<OfficerDashboardSuccess>(cacheKey);
    if (
      cachedData &&
      cachedData.metrics &&
      Array.isArray(cachedData.recentPairings) &&
      cachedData.recentPairings.every((p) => Boolean(p.studentId && p.mentorId))
    ) {
      return {
        ...cachedData,
        success: true,
        officer: {
          id: officerId,
          name: officerName,
          role: role as "administrator" | "alumni_relations_officer",
          institutionId,
          institutionName: cachedData.officer?.institutionName || DEFAULT_INSTITUTION_NAME,
        },
      };
    }

    // 1. Fetch institution metadata & scoped user IDs
    const tenantIds = getTenantInstitutionIds(institutionId);
    const [institution, scopedUsers] = await Promise.all([
      Institution.findOne({ code: institutionId }).lean(),
      User.find(getTenantUserFilter(institutionId))
        .select("_id")
        .lean(),
    ]);
    const institutionName = institution?.name || DEFAULT_INSTITUTION_NAME;
    const scopedUserIds = scopedUsers.map((u) => u._id);

    // 2. Metrics aggregation
    const [
      pendingVerificationsCount,
      verifiedAlumniCount,
      activeMentorshipsCount,
      capacities,
      recentVerificationsRaw,
      recentMentorshipsRaw,
      recentAuditLogs,
      feedbackAgg,
    ] = await Promise.all([
      // Count pending verifications
      VerificationRequest.countDocuments({
        institutionId: { $in: tenantIds },
        status: "pending",
      }),
      // Count verified alumni
      VerificationRequest.countDocuments({
        institutionId: { $in: tenantIds },
        status: "verified",
      }),
      // Count active mentorship pairings
      Mentorship.countDocuments({
        mentorId: { $in: scopedUserIds },
        status: "active",
      }),
      // Get all mentor capacities scoped to institution
      MentorCapacity.find({ mentorId: { $in: scopedUserIds } }).lean(),
      // Get 5 most recent pending verification requests
      VerificationRequest.find({
        institutionId: { $in: tenantIds },
        status: "pending",
      })
        .sort({ submittedAt: -1 })
        .limit(5)
        .populate("userId", "name role createdAt")
        .populate("documents")
        .lean(),
      // Get recent active mentorships
      Mentorship.find({ mentorId: { $in: scopedUserIds }, status: "active" })
        .sort({ createdAt: -1 })
        .limit(5)
        .populate("studentId", "name")
        .populate("mentorId", "name")
        .lean(),
      // Get recent audit logs
      AuditLog.find({ institutionId })
        .sort({ timestamp: -1 })
        .limit(10)
        .lean(),
      // Aggregate real student post-session ratings
      Feedback.aggregate<{ _id: null; avgRating: number; count: number }>([
        {
          $match: {
            institutionId: { $in: tenantIds },
            submittedByRole: "student",
          },
        },
        {
          $group: {
            _id: null,
            avgRating: { $avg: "$rating" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    // 3. Compute overall mentor capacity saturation
    let totalCapacity = 0;
    let totalActiveMentees = 0;
    for (const cap of capacities) {
      totalCapacity += cap.maxMentees || 0;
      totalActiveMentees += cap.activeMentees || 0;
    }
    const saturationRate = totalCapacity > 0 ? Math.round((totalActiveMentees / totalCapacity) * 100) : 0;

    // 4. Transform verifications (Strict Invariant 2: Contact Details Shielded)
    const recentVerifications = recentVerificationsRaw.map((v) => {
      const u = v.userId as unknown as { name?: string; _id: mongoose.Types.ObjectId } | null;
      return {
        id: String(v._id),
        alumnusName: u?.name || "Alumnus",
        alumnusId: String(v.userId?._id || v.alumnusId),
        degree: v.degree || "Degree Unspecified",
        graduationYear: v.graduationYear || new Date().getFullYear(),
        institutionalIdentifier: v.institutionalIdentifier || "N/A",
        status: v.status,
        submittedAt: v.submittedAt ? v.submittedAt.toISOString() : new Date().toISOString(),
        documentCount: Array.isArray(v.documents) ? v.documents.length : 0,
      };
    });

    // 5. Transform mentorships with momentum calculation
    const now = Date.now();

    const recentPairings = await Promise.all(
      recentMentorshipsRaw.map(async (m) => {
        const student = m.studentId as unknown as { name?: string; _id: mongoose.Types.ObjectId } | null;
        const mentor = m.mentorId as unknown as { name?: string; _id: mongoose.Types.ObjectId } | null;

        // Find last session or activity
        const lastSession = await Session.findOne({
          mentorId: m.mentorId,
          menteeId: m.studentId,
        })
          .sort({ date: -1 })
          .lean();

        // Check for engagement snapshot
        const snapshot = await EngagementSnapshot.findOne({
          mentorshipId: m._id,
        }).lean();

        const lastActivityDate =
          lastSession?.date ? new Date(lastSession.date).getTime() : new Date(m.createdAt).getTime();

        const daysInactive = Math.max(0, Math.floor((now - lastActivityDate) / (1000 * 60 * 60 * 24)));

        let health: "healthy" | "at_risk" | "stalled" = "healthy";
        if (daysInactive >= 14) {
          health = "stalled";
        } else if (daysInactive >= 8) {
          health = "at_risk";
        }

        const lastNudgeDate = snapshot?.nudgeIssuedAt ? new Date(snapshot.nudgeIssuedAt) : null;
        const daysSinceNudge = lastNudgeDate
          ? Math.floor((now - lastNudgeDate.getTime()) / (1000 * 60 * 60 * 24))
          : 999;
        const canNudge = health === "stalled" && daysSinceNudge >= 7;

        return {
          id: String(m._id),
          studentId: String(student?._id || m.studentId),
          studentName: student?.name || "Student",
          mentorId: String(mentor?._id || m.mentorId),
          mentorName: mentor?.name || "Mentor",
          daysInactive,
          health,
          canNudge,
          cooldownRemainingDays: daysSinceNudge < 7 ? 7 - daysSinceNudge : 0,
          startDate: m.startDate ? m.startDate.toISOString() : new Date().toISOString(),
        };
      })
    );

    // 6. Compute Diagrammatic Distributions for Visual Reports (Parallelized Batch)
    const allActiveMentorships = await Mentorship.find({
      mentorId: { $in: scopedUserIds },
      status: "active",
    })
      .select("_id mentorId studentId createdAt")
      .lean();

    let totalHealthy = 0;
    let totalAtRisk = 0;
    let totalStalled = 0;

    const allSessions = await Promise.all(
      allActiveMentorships.map((m) =>
        Session.findOne({
          mentorId: m.mentorId,
          menteeId: m.studentId,
        })
          .sort({ date: -1 })
          .select("date")
          .lean()
      )
    );

    allSessions.forEach((lastSession, idx) => {
      const m = allActiveMentorships[idx];
      const lastActivityDate = lastSession?.date ? new Date(lastSession.date).getTime() : new Date(m.createdAt).getTime();
      const daysInactive = Math.max(0, Math.floor((now - lastActivityDate) / (1000 * 60 * 60 * 24)));
      if (daysInactive >= 14) totalStalled++;
      else if (daysInactive >= 8) totalAtRisk++;
      else totalHealthy++;
    });

    let capAvailable = 0;
    let capNearCapacity = 0;
    let capAtCapacity = 0;
    let capPaused = 0;

    const saturatedCaps = capacities.filter((cap) => {
      const active = cap.activeMentees || 0;
      const max = cap.maxMentees || 1;
      return active >= max;
    });

    const saturatedMentorIds = saturatedCaps.map((c) => c.mentorId);
    const saturatedUserDocs = await User.find({ _id: { $in: saturatedMentorIds } })
      .select("name")
      .lean();
    const saturatedUserMap = new Map(saturatedUserDocs.map((u) => [String(u._id), u.name]));

    const saturatedMentors: Array<{ id: string; mentorId: string; name: string; activeMentees: number; maxMentees: number }> = [];

    for (const cap of capacities) {
      const active = cap.activeMentees || 0;
      const max = cap.maxMentees || 1;
      const isPaused = cap.acceptingRequests === false || cap.status === "paused";
      const isAtLimit = active >= max;

      if (isPaused) {
        capPaused++;
      } else if (isAtLimit) {
        capAtCapacity++;
      } else if (active / max >= 0.75) {
        capNearCapacity++;
      } else {
        capAvailable++;
      }

      if (isAtLimit) {
        const mentorName = saturatedUserMap.get(String(cap.mentorId)) || "Alumni Mentor";
        saturatedMentors.push({
          id: String(cap._id),
          mentorId: String(cap.mentorId),
          name: mentorName,
          activeMentees: active,
          maxMentees: max,
        });
      }
    }

    // Resolve alumnus names for recent audit logs
    const alumnusIdsToLookup = [
      ...new Set(
        recentAuditLogs
          .map((l) => (l.details as Record<string, unknown> | undefined)?.alumnusId)
          .filter((id): id is string => typeof id === "string" && Boolean(id))
      ),
    ];
    const alumnusNameMap: Record<string, string> = {};
    if (alumnusIdsToLookup.length > 0) {
      const validObjectIds = alumnusIdsToLookup.filter((id) => mongoose.Types.ObjectId.isValid(id));
      if (validObjectIds.length > 0) {
        const foundUsers = await User.find({ _id: { $in: validObjectIds } }).select("_id name email").lean();
        foundUsers.forEach((u) => {
          alumnusNameMap[String(u._id)] = u.name || (u.email ? u.email.split("@")[0] : "Alumnus");
        });
      }
    }

    const result: OfficerDashboardSuccess = {
      success: true,
      officer: {
        id: officerId,
        name: officerName,
        role: role as "administrator" | "alumni_relations_officer",
        institutionId,
        institutionName,
      },
      metrics: {
        pendingVerifications: pendingVerificationsCount,
        verifiedAlumni: verifiedAlumniCount,
        activeMentorships: activeMentorshipsCount,
        stalledMentorships: totalStalled,
        mentorSaturationRate: saturationRate,
        totalMentors: capacities.length,
        satisfactionScore:
          feedbackAgg.length > 0 && feedbackAgg[0].count > 0
            ? Math.round(feedbackAgg[0].avgRating * 10) / 10
            : null,
        satisfactionCount: feedbackAgg[0]?.count ?? 0,
      },
      momentumDistribution: [
        { name: "Healthy (≤7d)", count: totalHealthy, fill: "#10b981" },
        { name: "At Risk (8-13d)", count: totalAtRisk, fill: "#f59e0b" },
        { name: "Stalled (≥14d)", count: totalStalled, fill: "#f43f5e" },
      ],
      capacityDistribution: [
        { status: "Available (<75%)", count: capAvailable, fill: "#10b981" },
        { status: "Near Limit (75-99%)", count: capNearCapacity, fill: "#f59e0b" },
        { status: "At Capacity (100%)", count: capAtCapacity, fill: "#f43f5e" },
        { status: "Intake Paused", count: capPaused, fill: "#78716c" },
      ],
      saturatedMentors: saturatedMentors.slice(0, 5),
      recentVerifications,
      recentPairings,
      auditLogs: recentAuditLogs.map((log) => {
        const details = { ...((log.details as Record<string, unknown>) || {}) };
        if (details.alumnusId && !details.alumnusName && alumnusNameMap[String(details.alumnusId)]) {
          details.alumnusName = alumnusNameMap[String(details.alumnusId)];
        }
        return {
          id: String(log._id),
          action: log.action,
          resource: log.resource,
          timestamp: log.timestamp ? log.timestamp.toISOString() : new Date().toISOString(),
          actorRole: log.actorRole || "alumni_relations_officer",
          details,
        };
      }),
    };

    // Cache computed snapshot in Upstash Redis
    await setCached(cacheKey, result, REDIS_OFFICER_DASHBOARD_CACHE_TTL_SECONDS);

    return result;
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) {
      throw error;
    }
    const plainError = toPlainDatabaseError(error);
    console.error("Failed to load officer dashboard data:", plainError);
    return {
      success: false,
      errorCode: classifyOfficerError(plainError),
      error: plainError.message || "Internal error loading dashboard",
    };
  }
}

// ----------------------------------------------------------------------------
// 2. VERIFICATION QUEUE & DECISIONS (Module M1)
// ----------------------------------------------------------------------------
export async function getVerificationRequests(
  filter: "all" | "pending" | "verified" | "rejected" = "pending"
) {
  try {
    const { institutionId } = await getOfficerContext();

    const query: Record<string, unknown> = {
      institutionId: { $in: getTenantInstitutionIds(institutionId) },
    };
    if (filter !== "all") {
      query.status = filter;
    }

    const requests = await VerificationRequest.find(query)
      .sort({ submittedAt: -1 })
      .populate("userId", "name role createdAt avatarUrl mentorProfile")
      .populate("documents")
      .lean();

    const alumnusIds = requests
      .map((req) => String(req.userId?._id || req.alumnusId || ""))
      .filter(Boolean);
    const standaloneProfiles = alumnusIds.length
      ? await AlumniProfile.find({ userId: { $in: alumnusIds } })
          .select("userId avatarUrl")
          .lean()
      : [];
    const standaloneAvatarByUserId = new Map<string, string>();
    for (const profile of standaloneProfiles) {
      const p = profile as unknown as { userId?: unknown; avatarUrl?: string };
      if (p.userId && typeof p.avatarUrl === "string" && p.avatarUrl) {
        standaloneAvatarByUserId.set(String(p.userId), p.avatarUrl);
      }
    }

    // Map safely with zero personal email or phone leakage (Invariant 2)
    const items = requests.map((req) => {
      const u = req.userId as unknown as {
        name?: string;
        _id: mongoose.Types.ObjectId;
        createdAt?: Date;
        avatarUrl?: string;
        mentorProfile?: { avatarUrl?: string };
      } | null;
      const docs = Array.isArray(req.documents) ? req.documents : [];
      const alumnusId = String(req.userId?._id || req.alumnusId);

      return {
        id: String(req._id),
        alumnusId,
        alumnusName: u?.name || "Alumnus",
        avatarUrl:
          standaloneAvatarByUserId.get(alumnusId) ||
          (typeof u?.mentorProfile?.avatarUrl === "string" && u.mentorProfile.avatarUrl) ||
          (typeof u?.avatarUrl === "string" && u.avatarUrl) ||
          undefined,
        institutionalIdentifier: req.institutionalIdentifier,
        degree: req.degree || "Degree Unspecified",
        graduationYear: req.graduationYear || new Date().getFullYear(),
        status: req.status,
        submittedAt: req.submittedAt ? req.submittedAt.toISOString() : new Date().toISOString(),
        decidedAt: req.decidedAt ? req.decidedAt.toISOString() : undefined,
        rejectionReason: req.rejectionReason,
        documents: docs.map((doc: unknown) => {
          const d = doc as {
            _id: mongoose.Types.ObjectId;
            fileName?: string;
            fileUrl?: string;
            declaredContentType?: string;
            documentType?: string;
            sizeBytes?: number;
          };
          return {
            id: String(d._id),
            fileName: d.fileName || "Credential_Document.pdf",
            fileUrl: d.fileUrl || "#",
            contentType: d.declaredContentType || "application/pdf",
            documentType: d.documentType || "institutional_id_proof",
            sizeBytes: d.sizeBytes || 0,
          };
        }),
      };
    });

    return { success: true, requests: items };
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) {
      throw error;
    }
    const plainError = toPlainDatabaseError(error);
    console.error("Failed to fetch verification requests:", plainError);
    return {
      success: false,
      errorCode: classifyOfficerError(plainError),
      error: plainError.message || "Error fetching verifications",
    };
  }
}

export async function decideVerification(
  requestId: string,
  decision: "verified" | "rejected",
  rejectionReason?: string
) {
  try {
    const { officerId, officerName, role, institutionId } = await getOfficerContext();

    if (!requestId || !mongoose.Types.ObjectId.isValid(requestId) || !["verified", "rejected"].includes(decision)) {
      return { success: false, error: "Invalid verification decision parameters." };
    }

    if (decision === "rejected" && (!rejectionReason || rejectionReason.trim().length === 0)) {
      return { success: false, error: "A rejection reason is mandatory when declining a verification request." };
    }

    const updateFields: Record<string, unknown> = {
      status: decision,
      decidedAt: new Date(),
      decidedBy: new mongoose.Types.ObjectId(officerId),
    };
    if (decision === "rejected") {
      updateFields.rejectionReason = rejectionReason?.trim();
    }

    const verificationReq = await VerificationRequest.findOneAndUpdate(
      {
        _id: requestId,
        institutionId: { $in: getTenantInstitutionIds(institutionId) },
        status: "pending",
      },
      { $set: updateFields },
      { new: true }
    );

    if (!verificationReq) {
      const existingReq = await VerificationRequest.findOne({
        _id: requestId,
        institutionId: { $in: getTenantInstitutionIds(institutionId) },
      })
        .select("status")
        .lean();
      if (!existingReq) {
        return { success: false, error: "Verification request not found." };
      }
      return { success: false, error: `This request has already been ${existingReq.status}.` };
    }

    // If verified, ensure User, AlumniProfile, and MentorProfile reflect verified status
    if (decision === "verified") {
      await User.findByIdAndUpdate(verificationReq.userId, {
        $set: {
          verificationStatus: "verified",
          isVerified: true,
        },
      });

      await AlumniProfile.findOneAndUpdate(
        { userId: verificationReq.userId },
        {
          $set: {
            isVerified: true,
            verifiedAt: new Date(),
          },
        },
        { upsert: false }
      );

      await MentorProfile.findOneAndUpdate(
        { userId: verificationReq.userId },
        {
          $set: {
            isVerified: true,
            verifiedAt: new Date(),
          },
        },
        { upsert: false }
      );

      await MentorCapacity.findOneAndUpdate(
        { mentorId: verificationReq.userId },
        {
          $set: { acceptingRequests: true },
          $setOnInsert: { maxMentees: 2, activeMentees: 0 },
        },
        { upsert: true }
      );
    } else if (decision === "rejected") {
      await User.findByIdAndUpdate(verificationReq.userId, {
        $set: {
          verificationStatus: "rejected",
          isVerified: false,
        },
      });
    }

    // Sync verification status and persistent embedding state
    void syncMentorProfileToMlService(String(verificationReq.userId));

    // Send email notification to Alumnus via Resend
    let alumnusName = "Alumnus";
    try {
      const [alumnus, instDoc] = await Promise.all([
        User.findById(verificationReq.userId).lean(),
        Institution.findOne({ code: institutionId }).lean(),
      ]);
      const institutionName = instDoc?.name || DEFAULT_INSTITUTION_NAME;
      const contactEmail = `alumni@${instDoc?.domain || DEFAULT_INSTITUTION_DOMAIN}`;

      if (alumnus?.name) {
        alumnusName = alumnus.name;
      }

      if (alumnus?.email) {
        const dashboardUrl = buildEmailUrl("/mentor/dashboard");
        const safeAlumnusName = escapeHtml(alumnusName);
        const safeInstitutionName = escapeHtml(institutionName);

        if (decision === "verified") {
          const subject = `Congratulations! Your ${institutionName} Alumni Verification is Approved 🎉`;
          const bodyText = `Hello ${alumnusName},\n\nGreat news! Your alumni verification request for ${institutionName} has been reviewed and approved by the Alumni Relations Office.\n\nYour Mentor Workspace is now unlocked, and students can now discover you in the mentor directory.\n\nSign in to your account: ${dashboardUrl}\n\nWarm regards,\nAlumni Relations Office\n${institutionName}`;
          const bodyHtml = buildAlmaEmailHtml({
            previewText: `Your ${institutionName} alumni verification has been approved.`,
            institutionName,
            ctaLabel: "Sign in to your account",
            ctaPath: "/mentor/dashboard",
            ctaVariant: "primary",
            bodyHtml: `
              <p style="font-size: 16px; margin: 0 0 16px 0;">Hello ${safeAlumnusName},</p>
              <p style="font-size: 15px; margin: 0 0 16px 0;">Great news! Your alumni verification request for <strong>${safeInstitutionName}</strong> has been reviewed and approved by the Alumni Relations Office.</p>
              <p style="font-size: 15px; margin: 0 0 8px 0;">Your Mentor Workspace is now unlocked, and students can now discover you in the mentor directory.</p>
            `,
          });

          const sendResult = await sendAlmaEmail({
            to: alumnus.email,
            subject,
            text: bodyText,
            html: bodyHtml,
          });
          if (sendResult.error) {
            console.warn(`[ALMA EMAIL] Verification approval email error for ${alumnus.email}:`, sendResult.error);
          } else if (sendResult.sent) {
            console.log(`[ALMA EMAIL] Verification approval email dispatched to ${alumnus.email}`);
          }
        } else {
          const subject = `Update regarding your ${institutionName} Alumni Verification Request`;
          const reasonText = rejectionReason || "Credential mismatch with institutional records";
          const safeReasonHtml = escapeHtml(reasonText);
          const safeContactEmail = escapeHtml(contactEmail);
          const bodyText = `Hello ${alumnusName},\n\nYour alumni verification request for ${institutionName} could not be verified at this time.\n\nReason: ${reasonText}\n\nPlease sign in to review your submission or contact the Alumni Relations Office at ${contactEmail} for assistance.\n\nSign in to your account: ${dashboardUrl}\n\nWarm regards,\nAlumni Relations Office\n${institutionName}`;
          const bodyHtml = buildAlmaEmailHtml({
            previewText: `Update regarding your ${institutionName} alumni verification request.`,
            institutionName,
            ctaLabel: "Sign in to your account",
            ctaPath: "/mentor/dashboard",
            ctaVariant: "slate",
            bodyHtml: `
              <p style="font-size: 16px; margin: 0 0 16px 0;">Hello ${safeAlumnusName},</p>
              <p style="font-size: 15px; margin: 0 0 16px 0;">Your alumni verification request for <strong>${safeInstitutionName}</strong> could not be verified at this time.</p>
              <div style="background-color: #fef2f2; border-left: 4px solid #ef4444; padding: 12px 16px; margin: 20px 0; border-radius: 4px;">
                <p style="margin: 0; font-size: 14px; color: #991b1b;"><strong>Reason:</strong> ${safeReasonHtml}</p>
              </div>
              <p style="font-size: 15px; margin: 0 0 8px 0;">Please sign in to review your submission or contact the Alumni Relations Office at <strong>${safeContactEmail}</strong> for assistance.</p>
            `,
          });

          const sendResult = await sendAlmaEmail({
            to: alumnus.email,
            subject,
            text: bodyText,
            html: bodyHtml,
          });
          if (sendResult.error) {
            console.warn(`[ALMA EMAIL] Verification rejection email error for ${alumnus.email}:`, sendResult.error);
          } else if (sendResult.sent) {
            console.log(`[ALMA EMAIL] Verification rejection notice dispatched to ${alumnus.email}`);
          }
        }
      }
    } catch (mailErr) {
      console.error("[Email Notification Error]:", mailErr);
    }

    // Write audit log entry
    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: decision === "verified" ? "ALUMNI_VERIFIED" : "ALUMNI_REJECTED",
      resource: "VerificationRequest",
      resourceId: requestId,
      details: {
        alumnusId: String(verificationReq.userId),
        alumnusName,
        decision,
        rejectionReason: rejectionReason || null,
        decidedBy: officerName,
      },
      timestamp: new Date(),
    });

    // Invalidate officer dashboard and mentor directory caches
    await invalidateCache(`officer:dashboard:${institutionId}`);
    await invalidateMentorDirectoryCache(institutionId);

    revalidatePath("/officer");
    revalidatePath("/officer/verifications");

    return {
      success: true,
      message: `Alumni verification request ${decision === "verified" ? "approved" : "rejected"} successfully.`,
    };
  } catch (error) {
    console.error("Failed to decide verification:", error);
    return { success: false, error: error instanceof Error ? error.message : "Internal error updating verification." };
  }
}

// ----------------------------------------------------------------------------
// 3. MOMENTUM & INACTIVITY WATCHDOG (Module M8)
// ----------------------------------------------------------------------------
export async function getMomentumPairings() {
  try {
    const { institutionId } = await getOfficerContext();

    const scopedUsers = await User.find(getTenantUserFilter(institutionId))
      .select("_id")
      .lean();
    const scopedUserIds = scopedUsers.map((u) => u._id);

    const activePairings = await Mentorship.find({
      mentorId: { $in: scopedUserIds },
      status: "active",
    })
      .populate("studentId", "name createdAt")
      .populate("mentorId", "name createdAt")
      .lean();

    const now = Date.now();

    const pairings = await Promise.all(
      activePairings.map(async (p) => {
        const student = p.studentId as unknown as { name?: string; _id: mongoose.Types.ObjectId } | null;
        const mentor = p.mentorId as unknown as { name?: string; _id: mongoose.Types.ObjectId } | null;

        // Check last session (covered by compound index { mentorId, menteeId, date: -1 })
        const lastSession = await Session.findOne({
          mentorId: p.mentorId,
          menteeId: p.studentId,
        })
          .sort({ date: -1 })
          .select("date")
          .lean();

        // Check engagement snapshot
        const snapshot = await EngagementSnapshot.findOne({
          mentorshipId: p._id,
        }).lean();

        const lastActivityDate = lastSession?.date
          ? new Date(lastSession.date).getTime()
          : new Date(p.createdAt).getTime();

        const daysInactive = Math.max(0, Math.floor((now - lastActivityDate) / (1000 * 60 * 60 * 24)));

        let health: "healthy" | "at_risk" | "stalled" = "healthy";
        if (daysInactive >= 14) {
          health = "stalled";
        } else if (daysInactive >= 8) {
          health = "at_risk";
        }

        const lastNudgeDate = snapshot?.nudgeIssuedAt ? new Date(snapshot.nudgeIssuedAt) : null;
        const daysSinceNudge = lastNudgeDate
          ? Math.floor((now - lastNudgeDate.getTime()) / (1000 * 60 * 60 * 24))
          : 999;

        const canNudge = daysSinceNudge >= 7;
        const cooldownRemainingDays = daysSinceNudge < 7 ? 7 - daysSinceNudge : 0;

        return {
          id: String(p._id),
          studentId: String(student?._id || p.studentId),
          studentName: student?.name || "Student",
          mentorId: String(mentor?._id || p.mentorId),
          mentorName: mentor?.name || "Mentor",
          startDate: p.startDate ? p.startDate.toISOString() : new Date().toISOString(),
          daysInactive,
          health,
          lastSessionDate: lastSession?.date ? new Date(lastSession.date).toISOString() : null,
          canNudge,
          cooldownRemainingDays,
          lastNudgeIssuedAt: lastNudgeDate ? lastNudgeDate.toISOString() : null,
        };
      })
    );

    return { success: true, pairings };
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) {
      throw error;
    }
    const plainError = toPlainDatabaseError(error);
    console.error("Failed to fetch momentum pairings:", plainError);
    return {
      success: false,
      errorCode: classifyOfficerError(plainError),
      error: plainError.message || "Error loading momentum data.",
    };
  }
}

export async function nudgeMentorship(mentorshipId: string) {
  try {
    const { officerId, officerName, role, institutionId } = await getOfficerContext();

    if (!mentorshipId || !mongoose.Types.ObjectId.isValid(mentorshipId)) {
      return { success: false, error: "Valid Mentorship ID is required." };
    }

    const mentorship = await Mentorship.findById(mentorshipId)
      .populate("studentId", "name email institutionId")
      .populate("mentorId", "name email institutionId")
      .lean();

    if (!mentorship) {
      return { success: false, error: "Mentorship relationship not found." };
    }

    const allowedInstIds = getTenantInstitutionIds(institutionId);
    const mentorInst = (mentorship.mentorId as unknown as { institutionId?: string } | null)?.institutionId;
    if (
      mentorInst &&
      !allowedInstIds.includes(mentorInst) &&
      !(institutionId === "INST-001" && !mentorInst)
    ) {
      return { success: false, error: "Forbidden: Mentorship belongs to a different institution." };
    }

    // Check 7-day cooldown guard
    const existingSnapshot = await EngagementSnapshot.findOne({
      mentorshipId: new mongoose.Types.ObjectId(mentorshipId),
    }).lean();

    const now = new Date();
    if (existingSnapshot?.nudgeIssuedAt) {
      const msSinceNudge = now.getTime() - new Date(existingSnapshot.nudgeIssuedAt).getTime();
      const daysSinceNudge = msSinceNudge / (1000 * 60 * 60 * 24);
      if (daysSinceNudge < 7) {
        const remainingDays = Math.ceil(7 - daysSinceNudge);
        return {
          success: false,
          error: `Cooldown active: A nudge was issued recently. Please wait ${remainingDays} more day(s) before nudging again.`,
        };
      }
    }

    // Upsert EngagementSnapshot with new nudgeIssuedAt timestamp
    await EngagementSnapshot.findOneAndUpdate(
      { mentorshipId: new mongoose.Types.ObjectId(mentorshipId) },
      {
        $set: {
          institutionId,
          status: "stalled",
          nudgeIssuedAt: now,
          assessedAt: now,
        },
      },
      { upsert: true, new: true }
    );

    // Option B: Dispatch automated email notification via Resend to both parties
    const student = mentorship.studentId as unknown as { name?: string; email?: string } | null;
    const mentor = mentorship.mentorId as unknown as { name?: string; email?: string } | null;

    let studentEmailSent = false;
    let mentorEmailSent = false;

    if (student?.email || mentor?.email) {
      try {
        const instDoc = await Institution.findOne({ code: institutionId }).select("name").lean();
        const institutionName = instDoc?.name || DEFAULT_INSTITUTION_NAME;

        if (student?.email) {
          const studentWorkspaceUrl = buildEmailUrl("/student/mentorship");
          const studentRes = await sendAlmaEmail({
            to: student.email,
            subject: "Keep the momentum going! Check in with your Alma mentor",
            text: `Hi ${student.name || "Student"},\n\nIt has been a little while since your last activity with your mentor ${mentor?.name || "Alumni Mentor"}. Log in to Alma to review your goals, share updates, or schedule your next check-in session:\n\n${studentWorkspaceUrl}\n\nBest regards,\nAlumni Relations Office\n${institutionName}`,
            html: buildAlmaEmailHtml({
              previewText: "Check in with your Alma mentor to keep your mentorship active.",
              institutionName,
              footerSignOff: "Best regards,",
              ctaLabel: "Open Mentorship Workspace",
              ctaPath: "/student/mentorship",
              ctaVariant: "primary",
              bodyHtml: `
                <p style="font-size: 16px; margin: 0 0 16px 0;">Hi ${escapeHtml(student.name || "Student")},</p>
                <p style="font-size: 15px; margin: 0 0 8px 0;">It has been a little while since your last activity with your mentor <strong>${escapeHtml(mentor?.name || "Alumni Mentor")}</strong>. Log in to Alma to review your goals, share updates, or schedule your next check-in session.</p>
              `,
            }),
          });
          studentEmailSent = studentRes.sent;
        }

        if (mentor?.email) {
          const mentorDashboardUrl = buildEmailUrl("/mentor/dashboard");
          const mentorRes = await sendAlmaEmail({
            to: mentor.email,
            subject: "Mentorship Check-in: Reconnect with your mentee",
            text: `Hi ${mentor.name || "Mentor"},\n\nWe noticed your mentorship pairing with ${student?.name || "Student"} hasn't had recent activity. A quick message or 15-minute sync can make a world of difference in their career journey!\n\n${mentorDashboardUrl}\n\nThank you for your dedication,\nAlumni Relations Office\n${institutionName}`,
            html: buildAlmaEmailHtml({
              previewText: "Reconnect with your mentee on Alma.",
              institutionName,
              footerSignOff: "Thank you for your dedication,",
              ctaLabel: "Open Mentor Dashboard",
              ctaPath: "/mentor/dashboard",
              ctaVariant: "primary",
              bodyHtml: `
                <p style="font-size: 16px; margin: 0 0 16px 0;">Hi ${escapeHtml(mentor.name || "Mentor")},</p>
                <p style="font-size: 15px; margin: 0 0 8px 0;">We noticed your mentorship pairing with <strong>${escapeHtml(student?.name || "Student")}</strong> hasn't had recent activity. A quick message or 15-minute sync can make a world of difference in their career journey!</p>
              `,
            }),
          });
          mentorEmailSent = mentorRes.sent;
        }
      } catch (emailErr) {
        console.warn("Resend email dispatch notice (non-fatal):", emailErr);
      }
    }

    // Log the action in AuditLog
    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "ENGAGEMENT_NUDGE_TRIGGERED",
      resource: "Mentorship",
      resourceId: mentorshipId,
      details: {
        studentId: String(mentorship.studentId?._id || mentorship.studentId),
        studentName: student?.name || "Student",
        mentorId: String(mentorship.mentorId?._id || mentorship.mentorId),
        mentorName: mentor?.name || "Mentor",
        dispatchedBy: officerName,
        emailNotified: studentEmailSent || mentorEmailSent,
      },
      timestamp: now,
    });

    // Invalidate officer dashboard cache
    await invalidateCache(`officer:dashboard:${institutionId}`);

    revalidatePath("/officer");
    revalidatePath("/officer/momentum");

    return {
      success: true,
      message: "Engagement nudge successfully dispatched to both student and mentor.",
    };
  } catch (error) {
    console.error("Failed to nudge mentorship:", error);
    return { success: false, error: error instanceof Error ? error.message : "Error triggering nudge." };
  }
}

// ----------------------------------------------------------------------------
// 4. MENTOR CAPACITY WATCHDOG (Module M2)
// ----------------------------------------------------------------------------
export async function getMentorCapacitiesData() {
  try {
    const { institutionId } = await getOfficerContext();

    const scopedUsers = await User.find(getTenantUserFilter(institutionId))
      .select("_id")
      .lean();
    const scopedUserIds = scopedUsers.map((u) => u._id);

    // Query mentor capacities
    const capacities = await MentorCapacity.find({ mentorId: { $in: scopedUserIds } })
      .populate("mentorId", "name role createdAt avatarUrl mentorProfile")
      .lean();

    // Invariant 2: Contact Details Shielded (strictly no email or phone returned)
    const mentors = await Promise.all(
      capacities.map(async (c) => {
        const u = c.mentorId as unknown as {
          name?: string;
          _id: mongoose.Types.ObjectId;
          avatarUrl?: string;
          mentorProfile?: { avatarUrl?: string };
        } | null;
        const profile = await AlumniProfile.findOne({ userId: c.mentorId }).lean();

        const active = c.activeMentees || 0;
        const max = c.maxMentees || 0;
        const saturation = max > 0 ? Math.round((active / max) * 100) : 0;
        const isAtCapacity = active >= max;
        const isProfileStopped =
          profile?.availability === "stopped" || profile?.availability === "waitlist";
        const isCapacityPaused = c.acceptingRequests === false || c.status === "paused";
        const acceptingRequests = !isCapacityPaused && !isProfileStopped;
        const pauseSource: "officer" | "mentor" | null = acceptingRequests
          ? null
          : c.pauseSource === "officer"
          ? "officer"
          : "mentor";

        return {
          id: String(c._id),
          mentorId: String(u?._id || c.mentorId),
          name: u?.name || "Mentor",
          avatarUrl:
            (typeof profile?.avatarUrl === "string" && profile.avatarUrl) ||
            (typeof u?.mentorProfile?.avatarUrl === "string" && u.mentorProfile.avatarUrl) ||
            (typeof u?.avatarUrl === "string" && u.avatarUrl) ||
            undefined,
          company: profile?.company || "Tech Company",
          jobTitle: profile?.jobTitle || "Mentor",
          industry: profile?.industry || "Software",
          maxMentees: max,
          activeMentees: active,
          saturationPercentage: saturation,
          isAtCapacity,
          acceptingRequests,
          status: acceptingRequests ? (isAtCapacity ? "at_capacity" : c.status || "available") : "paused",
          pauseSource,
          pauseReason: pauseSource === "officer" ? c.pauseReason || undefined : undefined,
          pausedAt:
            pauseSource === "officer" && c.pausedAt ? c.pausedAt.toISOString() : undefined,
          pausedByName: pauseSource === "officer" ? c.pausedByName || undefined : undefined,
        };
      })
    );

    return { success: true, mentors };
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) {
      throw error;
    }
    const plainError = toPlainDatabaseError(error);
    console.error("Failed to fetch mentor capacities:", plainError);
    return {
      success: false,
      errorCode: classifyOfficerError(plainError),
      error: plainError.message || "Error loading capacity data.",
    };
  }
}

export async function toggleMentorAcceptance(
  mentorId: string,
  accepting: boolean,
  reason?: string
) {
  try {
    const { officerId, officerName, role, institutionId } = await getOfficerContext();

    if (!mentorId || !mongoose.Types.ObjectId.isValid(mentorId)) {
      return { success: false, error: "Valid Mentor ID is required." };
    }

    const [mentorUser, instDoc, capacity] = await Promise.all([
      User.findById(mentorId).select("institutionId name email mentorProfile.availability").lean(),
      Institution.findOne({ code: institutionId }).select("name").lean(),
      MentorCapacity.findOne({ mentorId }),
    ]);

    if (!mentorUser) {
      return { success: false, error: "Mentor user not found." };
    }
    const allowedInstIds = getTenantInstitutionIds(institutionId);
    if (
      mentorUser.institutionId &&
      !allowedInstIds.includes(mentorUser.institutionId) &&
      !(institutionId === "INST-001" && !mentorUser.institutionId)
    ) {
      return { success: false, error: "Forbidden: Mentor belongs to a different institution." };
    }

    if (!capacity) {
      return { success: false, error: "Mentor capacity record not found." };
    }

    const mentorName = mentorUser.name || "Alumni Mentor";
    const institutionName = instDoc?.name || DEFAULT_INSTITUTION_NAME;
    const now = new Date();
    let trimmedReason: string | undefined;

    if (!accepting) {
      trimmedReason = typeof reason === "string" ? reason.trim() : "";
      if (trimmedReason.length < 5) {
        return {
          success: false,
          error: "Please provide a clear reason (at least 5 characters) before pausing mentor intake.",
        };
      }
      if (trimmedReason.length > 1000) {
        return {
          success: false,
          error: "Pause reason cannot exceed 1,000 characters.",
        };
      }

      capacity.acceptingRequests = false;
      capacity.status = "paused";
      capacity.pauseSource = "officer";
      capacity.pauseReason = trimmedReason;
      capacity.pausedAt = now;
      capacity.pausedBy = new mongoose.Types.ObjectId(officerId);
      capacity.pausedByName = officerName;
      await capacity.save();

      await Promise.all([
        User.findByIdAndUpdate(mentorId, {
          $set: { "mentorProfile.availability": "stopped" },
        }),
        MentorProfile.findOneAndUpdate(
          { userId: mentorId },
          { $set: { availability: "stopped" } },
          { upsert: false }
        ),
      ]);
    } else {
      const isCurrentlyPaused =
        capacity.acceptingRequests === false ||
        capacity.status === "paused" ||
        mentorUser.mentorProfile?.availability === "stopped" ||
        mentorUser.mentorProfile?.availability === "waitlist";

      if (isCurrentlyPaused && capacity.pauseSource !== "officer") {
        return {
          success: false,
          error:
            "This mentor paused their own availability. Only officer-stopped intakes can be revoked by an officer.",
        };
      }

      if (!isCurrentlyPaused) {
        return {
          success: false,
          error: "Mentor intake is already active.",
        };
      }

      const nextStatus =
        capacity.activeMentees >= capacity.maxMentees ? "at_capacity" : "available";

      await MentorCapacity.updateOne(
        { _id: capacity._id },
        {
          $set: {
            acceptingRequests: true,
            status: nextStatus,
          },
          $unset: {
            pauseSource: 1,
            pauseReason: 1,
            pausedAt: 1,
            pausedBy: 1,
            pausedByName: 1,
          },
        }
      );

      await Promise.all([
        User.findByIdAndUpdate(mentorId, {
          $set: { "mentorProfile.availability": "open" },
        }),
        MentorProfile.findOneAndUpdate(
          { userId: mentorId },
          { $set: { availability: "open" } },
          { upsert: false }
        ),
      ]);
    }

    // Send email notification to the alumni mentor via Resend
    let emailSent = false;
    try {
      if (mentorUser.email) {
        const mentorProfileUrl = buildEmailUrl("/mentor/profile");
        const safeMentorName = escapeHtml(mentorName);
        const safeOfficerName = escapeHtml(officerName);
        const safeInstitutionName = escapeHtml(institutionName);

        if (!accepting && trimmedReason) {
          const safeReasonHtml = escapeHtml(trimmedReason).replace(/\n/g, "<br />");
          const subject = `Important Notice: Your ${institutionName} Mentorship Intake Has Been Stopped`;
          const bodyText =
            `Hello ${mentorName},\n\n` +
            `Your mentorship intake on Alma (${institutionName}) has been stopped by an Alumni Relations Officer (${officerName}).\n\n` +
            `Reason given by the officer:\n"${trimmedReason}"\n\n` +
            `What this means:\n` +
            `- Your profile availability on Alma is currently set to Stopped and hidden from new student requests.\n` +
            `- Your availability toggle on your Mentor Profile is locked and can only be reopened by an Alumni Relations Officer.\n` +
            `- Any existing active mentorships and scheduled sessions remain unaffected.\n\n` +
            `You can view this notice on your profile: ${mentorProfileUrl}\n\n` +
            `Warm regards,\nAlumni Relations Office\n${institutionName}`;
          const bodyHtml = buildAlmaEmailHtml({
            previewText: `Your ${institutionName} mentorship intake has been stopped by an Alumni Relations Officer.`,
            institutionName,
            ctaLabel: "View Your Mentor Profile",
            ctaPath: "/mentor/profile",
            ctaVariant: "dark",
            bodyHtml: `
              <p style="font-size: 16px; margin: 0 0 16px 0;">Hello ${safeMentorName},</p>
              <p style="font-size: 15px; margin: 0 0 16px 0;">
                Your mentorship intake on <strong>Alma</strong> (${safeInstitutionName}) has been stopped by an Alumni Relations Officer (<strong>${safeOfficerName}</strong>).
              </p>
              <div style="background-color: #fff1f2; border-left: 4px solid #e11d48; padding: 14px 16px; margin: 20px 0; border-radius: 6px;">
                <p style="margin: 0 0 6px 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #9f1239;">
                  Reason Given by Officer
                </p>
                <p style="margin: 0; font-size: 14px; color: #881337;">${safeReasonHtml}</p>
              </div>
              <p style="font-size: 14px; color: #475569; margin: 0 0 10px 0;">
                <strong>What this means:</strong>
              </p>
              <ul style="font-size: 14px; color: #475569; padding-left: 20px; margin: 0 0 12px 0;">
                <li>Your profile availability is set to <strong>Stopped</strong> and hidden from new student mentor discovery.</li>
                <li>Your availability toggle on your Mentor Profile is locked until an Alumni Relations Officer revokes this hold.</li>
                <li>Your existing active mentorships and scheduled sessions continue uninterrupted.</li>
              </ul>
            `,
          });

          const sendResult = await sendAlmaEmail({
            to: mentorUser.email,
            subject,
            text: bodyText,
            html: bodyHtml,
          });
          if (sendResult.skipped) {
            console.warn("[ALMA EMAIL] RESEND_API_KEY not configured; mentor intake notification email skipped.");
          } else if (sendResult.error) {
            console.warn(`[ALMA EMAIL] Mentor intake pause email error for ${mentorUser.email}:`, sendResult.error);
          } else {
            emailSent = true;
          }
        } else if (accepting) {
          const subject = `Good News: Your ${institutionName} Mentorship Intake Is Open Again`;
          const bodyText =
            `Hello ${mentorName},\n\n` +
            `Your mentorship intake hold on Alma (${institutionName}) has been revoked by an Alumni Relations Officer (${officerName}).\n\n` +
            `Your availability status has been restored to Accepting Mentees, and your profile toggle is now unlocked. ` +
            `(Note: Students can send new requests as long as you are below your declared maximum mentee limit.)\n\n` +
            `Manage your Mentor Profile: ${mentorProfileUrl}\n\n` +
            `Thank you for mentoring with us!\nAlumni Relations Office\n${institutionName}`;
          const bodyHtml = buildAlmaEmailHtml({
            previewText: `Your ${institutionName} mentorship intake has been reopened.`,
            institutionName,
            ctaLabel: "Open Mentor Profile",
            ctaPath: "/mentor/profile",
            ctaVariant: "emerald",
            bodyHtml: `
              <p style="font-size: 16px; margin: 0 0 16px 0;">Hello ${safeMentorName},</p>
              <p style="font-size: 15px; margin: 0 0 16px 0;">
                Good news! An Alumni Relations Officer (<strong>${safeOfficerName}</strong>) has lifted the hold on your mentorship intake at <strong>${safeInstitutionName}</strong>.
              </p>
              <div style="background-color: #ecfdf5; border-left: 4px solid #10b981; padding: 14px 16px; margin: 20px 0; border-radius: 6px;">
                <p style="margin: 0; font-size: 14px; color: #065f46;">
                  Your mentorship availability is now restored and your profile toggle is unlocked.
                </p>
              </div>
            `,
          });

          const sendResult = await sendAlmaEmail({
            to: mentorUser.email,
            subject,
            text: bodyText,
            html: bodyHtml,
          });
          if (sendResult.skipped) {
            console.warn("[ALMA EMAIL] RESEND_API_KEY not configured; mentor intake notification email skipped.");
          } else if (sendResult.error) {
            console.warn(`[ALMA EMAIL] Mentor intake resume email error for ${mentorUser.email}:`, sendResult.error);
          } else {
            emailSent = true;
          }
        }
      }
    } catch (mailErr) {
      console.warn("[ALMA EMAIL] Mentor intake notification dispatch error (non-fatal):", mailErr);
    }

    // Audit log entry
    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: accepting ? "MENTOR_INTAKE_RESUMED" : "MENTOR_INTAKE_PAUSED",
      resource: "MentorCapacity",
      resourceId: String(capacity._id),
      details: {
        mentorId,
        mentorName,
        acceptingRequests: accepting,
        pauseSource: accepting ? null : "officer",
        ...(trimmedReason ? { reason: trimmedReason } : {}),
        toggledBy: officerName,
        emailSent,
      },
      timestamp: now,
    });

    // Invalidate officer dashboard and mentor directory caches & sync ML store
    await Promise.all([
      invalidateCache(`officer:dashboard:${institutionId}`, "officer:dashboard:INST-001"),
      invalidateMentorDirectoryCache(institutionId),
    ]).catch(() => {});
    void syncMentorProfileToMlService(mentorId).catch(() => {});

    revalidatePath("/officer");
    revalidatePath("/officer/capacity");
    revalidatePath("/officer/reports");
    revalidatePath("/mentor/profile");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/mentor/requests");
    revalidatePath("/student/mentors");
    revalidatePath(`/profile/${mentorId}`);

    return {
      success: true,
      emailSent,
      message: accepting
        ? `Mentor intake for ${mentorName} has been resumed.${emailSent ? " Confirmation email sent." : ""}`
        : `Mentor intake for ${mentorName} has been stopped.${emailSent ? " Notification email sent." : ""}`,
      pauseState: accepting
        ? {
            acceptingRequests: true,
            status: capacity.activeMentees >= capacity.maxMentees ? "at_capacity" : "available",
            pauseSource: null as null,
            pauseReason: undefined,
            pausedAt: undefined,
            pausedByName: undefined,
          }
        : {
            acceptingRequests: false,
            status: "paused",
            pauseSource: "officer" as const,
            pauseReason: trimmedReason,
            pausedAt: now.toISOString(),
            pausedByName: officerName,
          },
    };
  } catch (error) {
    console.error("Failed to toggle mentor acceptance:", error);
    return { success: false, error: error instanceof Error ? error.message : "Error toggling intake state." };
  }
}

// ----------------------------------------------------------------------------
// 5. REPORTS & AUDIT TRAIL (Module M10)
// ----------------------------------------------------------------------------
export async function getAuditReportsData() {
  try {
    const { institutionId } = await getOfficerContext();

    const tenantIds = getTenantInstitutionIds(institutionId);
    const scopedUsers = await User.find(getTenantUserFilter(institutionId))
      .select("_id")
      .lean();
    const scopedUserIds = scopedUsers.map((u) => u._id);

    const [logs, totalActive, totalCompleted, totalVerified, feedbackAgg] = await Promise.all([
      AuditLog.find({ institutionId })
        .sort({ timestamp: -1 })
        .limit(100)
        .lean(),
      Mentorship.countDocuments({ mentorId: { $in: scopedUserIds }, status: "active" }),
      Mentorship.countDocuments({ mentorId: { $in: scopedUserIds }, status: "completed" }),
      VerificationRequest.countDocuments({
        institutionId: { $in: tenantIds },
        status: "verified",
      }),
      Feedback.aggregate<{ _id: null; avgRating: number; count: number }>([
        {
          $match: {
            institutionId: { $in: tenantIds },
            submittedByRole: "student",
          },
        },
        {
          $group: {
            _id: null,
            avgRating: { $avg: "$rating" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const totalPairings = totalActive + totalCompleted;
    const completionRate = totalPairings > 0 ? Math.round((totalCompleted / totalPairings) * 100) : 0;
    const satisfactionCount = feedbackAgg[0]?.count ?? 0;
    const satisfactionScore =
      satisfactionCount > 0 ? Math.round(feedbackAgg[0].avgRating * 10) / 10 : null;

    // Resolve alumnus names for audit logs
    const alumnusIdsToLookup = [
      ...new Set(
        logs
          .map((l) => (l.details as Record<string, unknown> | undefined)?.alumnusId)
          .filter((id): id is string => typeof id === "string" && Boolean(id))
      ),
    ];
    const alumnusNameMap: Record<string, string> = {};
    if (alumnusIdsToLookup.length > 0) {
      const validObjectIds = alumnusIdsToLookup.filter((id) => mongoose.Types.ObjectId.isValid(id));
      if (validObjectIds.length > 0) {
        const foundUsers = await User.find({ _id: { $in: validObjectIds } }).select("_id name email").lean();
        foundUsers.forEach((u) => {
          alumnusNameMap[String(u._id)] = u.name || (u.email ? u.email.split("@")[0] : "Alumnus");
        });
      }
    }

    return {
      success: true,
      stats: {
        activePairings: totalActive,
        completedPairings: totalCompleted,
        totalVerifiedAlumni: totalVerified,
        completionRate,
        satisfactionScore,
        satisfactionCount,
      },
      auditLogs: logs.map((log) => {
        const details = { ...((log.details as Record<string, unknown>) || {}) };
        if (details.alumnusId && !details.alumnusName && alumnusNameMap[String(details.alumnusId)]) {
          details.alumnusName = alumnusNameMap[String(details.alumnusId)];
        }
        return {
          id: String(log._id),
          action: log.action,
          resource: log.resource,
          resourceId: log.resourceId,
          actorRole: log.actorRole || "alumni_relations_officer",
          timestamp: log.timestamp ? log.timestamp.toISOString() : new Date().toISOString(),
          details,
        };
      }),
    };
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) {
      throw error;
    }
    const plainError = toPlainDatabaseError(error);
    console.error("Failed to load audit reports:", plainError);
    return {
      success: false,
      errorCode: classifyOfficerError(plainError),
      error: plainError.message || "Error loading reports.",
    };
  }
}

// ----------------------------------------------------------------------------
// 6. OFFICER PROFILE & PASSWORD MANAGEMENT
// ----------------------------------------------------------------------------
export async function updateOfficerPassword(newPassword: string) {
  try {
    const { officerId, institutionId, role } = await getOfficerContext();

    if (!newPassword || newPassword.length < 8) {
      return { success: false, error: "Password must be at least 8 characters long." };
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await User.findByIdAndUpdate(officerId, {
      $set: { password: hashedPassword },
    });

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "OFFICER_PASSWORD_UPDATED",
      resource: "User",
      resourceId: officerId,
      details: { timestamp: new Date() },
      timestamp: new Date(),
    });

    return { success: true, message: "Password updated successfully." };
  } catch (error) {
    console.error("Failed to update officer password:", error);
    return { success: false, error: error instanceof Error ? error.message : "Failed to update password." };
  }
}

export async function completeForcedOfficerPasswordChange(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { officerId, institutionId, role } = await getOfficerContext({
      allowPendingPasswordChange: true,
    });

    if (!input.currentPassword) {
      return { success: false, error: "Please enter your temporary password." };
    }

    const strengthError = validatePasswordStrength(input.newPassword);
    if (strengthError) {
      return { success: false, error: strengthError };
    }

    if (input.currentPassword === input.newPassword) {
      return {
        success: false,
        error: "Your new password must be different from the temporary password.",
      };
    }

    const officer = await User.findById(officerId).select("+password");
    if (!officer || !officer.password) {
      return { success: false, error: "Officer account unavailable." };
    }

    const matchesTemp = await bcrypt.compare(input.currentPassword, officer.password);
    if (!matchesTemp) {
      return { success: false, error: "Temporary password is incorrect." };
    }

    officer.password = await bcrypt.hash(input.newPassword, 12);
    officer.mustChangePassword = false;
    await officer.save();

    await Promise.all([
      AuditLog.create({
        institutionId,
        actorId: new mongoose.Types.ObjectId(officerId),
        actorRole: role,
        action: "OFFICER_FIRST_LOGIN_PASSWORD_SET",
        resource: "User",
        resourceId: officerId,
        details: { completedAt: new Date().toISOString() },
        timestamp: new Date(),
      }),
      writeSystemLog({
        level: "info",
        category: "officer",
        action: "OFFICER_FIRST_LOGIN_PASSWORD_SET",
        message: `Officer ${officer.email} completed mandatory first-login password rotation.`,
        actorId: officerId,
        actorRole: role,
        actorEmail: officer.email,
        institutionId,
      }),
    ]);

    revalidatePath("/officer");
    return { success: true };
  } catch (error) {
    console.error("Failed to complete forced password update:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update password.",
    };
  }
}

// Legacy admin-assisted officer provisioning helper (kept aligned with strong password & mustChangePassword)
export async function createOfficerAccount(input: {
  email: string;
  name: string;
  password?: string;
  institutionId?: string;
}) {
  try {
    const { role, institutionId: currentInstId } = await getOfficerContext();

    // Legacy fallback guard: officer provisioning now lives strictly in System Admin (/admin/officers)
    const normalizedRole = role.toLowerCase();
    if (normalizedRole !== "administrator" && normalizedRole !== "admin") {
      return { success: false, error: "Only platform administrators can create new officer accounts." };
    }

    const email = input.email.trim().toLowerCase();
    const rawPassword = input.password || generateStrongTemporaryPassword(14);
    const targetInst = input.institutionId || currentInstId;

    const existing = await User.findOne({ email });
    if (existing) {
      return { success: false, error: "An account with this email address already exists." };
    }

    const hashedPassword = await bcrypt.hash(rawPassword, 12);
    const newOfficer = await User.create({
      email,
      name: input.name.trim(),
      password: hashedPassword,
      role: "alumni_relations_officer",
      institutionId: targetInst,
      mustChangePassword: true,
      twoFactorEnabled: false,
    });

    return {
      success: true,
      message: `Officer account created for ${email}.`,
      officerId: String(newOfficer._id),
    };
  } catch (error) {
    console.error("Failed to create officer account:", error);
    return { success: false, error: error instanceof Error ? error.message : "Error creating officer account." };
  }
}


// ----------------------------------------------------------------------------
// 7. OFFICER PROFILE & INSTITUTION SETTINGS
// ----------------------------------------------------------------------------
export async function getOfficerProfileData() {
  try {
    const { officerId, institutionId, role } = await getOfficerContext();

    const scopedUsers = await User.find(getTenantUserFilter(institutionId)).select("_id").lean();
    const scopedUserIds = scopedUsers.map((u) => u._id);

    const [user, institution, logs, verifiedCount, nudgesCount, activePairingsCount] = await Promise.all([
      User.findById(officerId).lean(),
      Institution.findOne({ code: institutionId }).lean(),
      AuditLog.find({ actorId: new mongoose.Types.ObjectId(officerId) })
        .sort({ timestamp: -1 })
        .limit(10)
        .lean(),
      VerificationRequest.countDocuments({ institutionId, status: "verified" }),
      AuditLog.countDocuments({ institutionId, action: "ENGAGEMENT_NUDGE_TRIGGERED" }),
      Mentorship.countDocuments({ mentorId: { $in: scopedUserIds }, status: "active" }),
    ]);

    if (!user) {
      return {
        success: false as const,
        errorCode: "UNAUTHORIZED" as const,
        error: "Officer record not found.",
      };
    }

    // Enrich historical audit entries that only stored ObjectIds with user display names
    const missingUserIds = new Set<string>();
    for (const log of logs) {
      const details = (log.details || {}) as Record<string, unknown>;
      for (const [idKey, nameKey] of [
        ["mentorId", "mentorName"],
        ["studentId", "studentName"],
        ["alumnusId", "alumnusName"],
      ] as const) {
        const rawId = typeof details[idKey] === "string" ? details[idKey] : "";
        const hasName = typeof details[nameKey] === "string" && details[nameKey].trim().length > 0;
        if (rawId && !hasName && mongoose.Types.ObjectId.isValid(rawId)) {
          missingUserIds.add(rawId);
        }
      }
    }

    const userNameMap = new Map<string, string>();
    if (missingUserIds.size > 0) {
      const resolvedUsers = await User.find({
        _id: { $in: Array.from(missingUserIds).map((id) => new mongoose.Types.ObjectId(id)) },
      })
        .select("name")
        .lean();
      for (const u of resolvedUsers) {
        if (u.name) userNameMap.set(String(u._id), u.name);
      }
    }

    return {
      success: true,
      officer: {
        id: officerId,
        name: user.name || "Alumni Relations Officer",
        email: user.email,
        role: user.role || role,
        designation: user.designation || "Director of Alumni Relations & Mentorship Governance",
        avatarUrl: user.avatarUrl,
        bannerUrl: user.bannerUrl,
        institutionId,
        createdAt: user.createdAt ? user.createdAt.toISOString() : new Date().toISOString(),
        twoFactorEnabled: Boolean(user.twoFactorEnabled),
        stats: {
          degreesVerified: verifiedCount,
          nudgesIssued: nudgesCount,
          pairingsOverseen: activePairingsCount,
        },
      },
      institution: {
        code: institution?.code || institutionId,
        name: institution?.name || DEFAULT_INSTITUTION_NAME,
        domain: institution?.domain || DEFAULT_INSTITUTION_DOMAIN,
        status: institution?.status || "active",
        officeLocation: institution?.officeLocation || "Administration Hall, Suite 402",
        officeHours: institution?.officeHours || "Mon–Fri, 9:00 AM – 5:00 PM",
      },
      recentActions: logs.map((log) => {
        const rawDetails = { ...((log.details || {}) as Record<string, unknown>) };
        for (const [idKey, nameKey] of [
          ["mentorId", "mentorName"],
          ["studentId", "studentName"],
          ["alumnusId", "alumnusName"],
        ] as const) {
          const rawId = typeof rawDetails[idKey] === "string" ? rawDetails[idKey] : "";
          const hasName = typeof rawDetails[nameKey] === "string" && rawDetails[nameKey].trim().length > 0;
          if (rawId && !hasName && userNameMap.has(rawId)) {
            rawDetails[nameKey] = userNameMap.get(rawId);
          }
        }
        return {
          id: String(log._id),
          action: log.action,
          resource: log.resource,
          resourceId: log.resourceId,
          timestamp: log.timestamp ? log.timestamp.toISOString() : new Date().toISOString(),
          details: rawDetails,
        };
      }),
    };
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) {
      throw error;
    }
    const plainError = toPlainDatabaseError(error);
    console.error("Failed to load officer profile data:", plainError);
    return {
      success: false as const,
      errorCode: classifyOfficerError(plainError),
      error: plainError.message || "Error loading profile.",
    };
  }
}

export async function updateOfficerProfileDetails(name: string, designation?: string) {
  try {
    const { officerId, institutionId, role } = await getOfficerContext();

    if (!name || !name.trim()) {
      return { success: false, error: "Officer name cannot be empty." };
    }

    const trimmedName = name.trim();
    const trimmedDesignation = (designation && designation.trim()) || "Director of Alumni Relations & Mentorship Governance";

    await User.findByIdAndUpdate(officerId, {
      $set: {
        name: trimmedName,
        designation: trimmedDesignation,
      },
    });

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "OFFICER_PROFILE_UPDATED",
      resource: "User",
      resourceId: officerId,
      details: { name: trimmedName, designation: trimmedDesignation, timestamp: new Date() },
      timestamp: new Date(),
    });

    revalidatePath("/officer");
    revalidatePath("/officer/profile");

    return { success: true, message: "Officer profile details updated successfully." };
  } catch (error) {
    console.error("Failed to update officer profile:", error);
    return { success: false, error: error instanceof Error ? error.message : "Error updating profile." };
  }
}

export async function updateOfficerName(name: string, designation?: string) {
  return updateOfficerProfileDetails(name, designation);
}


export async function updateOfficerAvatar(avatarUrl: string) {
  try {
    const { officerId, institutionId, role } = await getOfficerContext();

    await User.findByIdAndUpdate(officerId, {
      $set: { avatarUrl: avatarUrl.trim() },
    });

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "OFFICER_AVATAR_UPDATED",
      resource: "User",
      resourceId: officerId,
      details: { timestamp: new Date() },
      timestamp: new Date(),
    });

    revalidatePath("/officer");
    revalidatePath("/officer/profile");

    return { success: true, message: "Profile picture updated successfully." };
  } catch (error) {
    console.error("Failed to update officer avatar:", error);
    return { success: false, error: error instanceof Error ? error.message : "Error updating photo." };
  }
}

export async function updateOfficerBanner(bannerUrl: string) {
  try {
    const { officerId, institutionId, role } = await getOfficerContext();

    await User.findByIdAndUpdate(officerId, {
      $set: { bannerUrl: bannerUrl.trim() },
    });

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "OFFICER_BANNER_UPDATED",
      resource: "User",
      resourceId: officerId,
      details: { timestamp: new Date() },
      timestamp: new Date(),
    });

    revalidatePath("/officer");
    revalidatePath("/officer/profile");

    return { success: true, message: "Profile banner updated successfully." };
  } catch (error) {
    console.error("Failed to update officer banner:", error);
    return { success: false, error: error instanceof Error ? error.message : "Error updating banner." };
  }
}

export async function updateInstitutionDetails(input: {
  name: string;
  officeLocation?: string;
  officeHours?: string;
}) {
  try {
    const { officerId, institutionId, role } = await getOfficerContext();

    if (!input.name || input.name.trim().length === 0) {
      return { success: false, error: "Institution name cannot be empty." };
    }

    const trimmedName = input.name.trim();
    const updatePayload: Record<string, unknown> = { name: trimmedName };
    if (input.officeLocation !== undefined) updatePayload.officeLocation = input.officeLocation.trim();
    if (input.officeHours !== undefined) updatePayload.officeHours = input.officeHours.trim();

    await Institution.findOneAndUpdate(
      { code: institutionId },
      { $set: updatePayload },
      { upsert: true, new: true }
    );
    await invalidateCache(`officer:dashboard:${institutionId}`);

    await AuditLog.create({
      institutionId,
      actorId: new mongoose.Types.ObjectId(officerId),
      actorRole: role,
      action: "INSTITUTION_DETAILS_UPDATED",
      resource: "Institution",
      resourceId: institutionId,
      details: updatePayload,
      timestamp: new Date(),
    });

    revalidatePath("/officer");
    revalidatePath("/officer/profile");

    return { success: true, message: "Institution details updated successfully." };
  } catch (error) {
    console.error("Failed to update institution details:", error);
    return { success: false, error: error instanceof Error ? error.message : "Error updating institution." };
  }
}

export interface OfficerMentorGovernanceMeta {
  email?: string;
  verificationStatus: string;
  isVerified: boolean;
  pausedByOfficerReason?: string | null;
}

export type OfficerParticipantProfileResult =
  | {
      success: true;
      roleType: "student";
      profile: StudentCareerProfileViewData;
      email?: string;
    }
  | {
      success: true;
      roleType: "mentor";
      profile: MentorPublicProfileViewData;
      officerMeta: OfficerMentorGovernanceMeta;
    }
  | {
      success: false;
      error: string;
      errorCode?: OfficerActionErrorCode;
    };

/**
 * Fetches full profile dossier for either a student mentee or alumni mentor
 * for Alumni Relations Officer inspection (e.g. clicking names in Momentum).
 */
export async function getOfficerParticipantProfile(input: {
  userId: string;
  roleType: "student" | "mentor";
}): Promise<OfficerParticipantProfileResult> {
  try {
    const { institutionId } = await getOfficerContext();

    if (!input.userId || !mongoose.Types.ObjectId.isValid(input.userId)) {
      return { success: false, error: "Invalid participant identifier." };
    }

    const allowedInstIds = getTenantInstitutionIds(institutionId);

    if (input.roleType === "student") {
      const [studentUser, standalone] = await Promise.all([
        User.findById(input.userId)
          .select("name email role institutionId studentProfile")
          .lean(),
        StudentProfile.findOne({ userId: input.userId }).lean() as Promise<
          Record<string, unknown> | null
        >,
      ]);

      if (!studentUser || !isStudentRole(studentUser.role)) {
        return { success: false, error: "Mentee profile not found." };
      }

      if (
        studentUser.institutionId &&
        !allowedInstIds.includes(studentUser.institutionId) &&
        !(institutionId === "INST-001" && !studentUser.institutionId)
      ) {
        return {
          success: false,
          errorCode: "FORBIDDEN",
          error: "Forbidden: Cross-institution profile access is not allowed.",
        };
      }

      return {
        success: true,
        roleType: "student",
        profile: mapStudentProfileViewData({
          studentId: input.userId,
          name: studentUser.name,
          standalone,
          embedded: (studentUser.studentProfile || {}) as Record<string, unknown>,
        }),
        email: studentUser.email,
      };
    }

    const [mentorUser, standalone, capacityDoc] = await Promise.all([
      User.findById(input.userId)
        .select("name email role institutionId mentorProfile isVerified verificationStatus")
        .lean(),
      MentorProfile.findOne({ userId: input.userId }).lean() as Promise<
        Record<string, unknown> | null
      >,
      MentorCapacity.findOne({ mentorId: input.userId }).lean() as Promise<{
        maxMentees?: number;
        activeMentees?: number;
        status?: string;
        acceptingRequests?: boolean;
        pauseSource?: "officer" | "mentor" | null;
        pauseReason?: string | null;
      } | null>,
    ]);

    if (!mentorUser || !isMentorRole(mentorUser.role)) {
      return { success: false, error: "Mentor profile not found." };
    }

    if (
      mentorUser.institutionId &&
      !allowedInstIds.includes(mentorUser.institutionId) &&
      !(institutionId === "INST-001" && !mentorUser.institutionId)
    ) {
      return {
        success: false,
        errorCode: "FORBIDDEN",
        error: "Forbidden: Cross-institution profile access is not allowed.",
      };
    }

    const impactStats = await getMentorImpactStats(
      input.userId,
      capacityDoc?.activeMentees ?? 0
    );

    return {
      success: true,
      roleType: "mentor",
      profile: mapMentorProfileViewData({
        mentorId: input.userId,
        name: mentorUser.name,
        standalone,
        embedded: (mentorUser.mentorProfile || {}) as Record<string, unknown>,
        capacityDoc,
        impactStats,
      }),
      officerMeta: {
        email: mentorUser.email,
        verificationStatus: mentorUser.verificationStatus || "pending",
        isVerified: Boolean(mentorUser.isVerified),
        pausedByOfficerReason:
          capacityDoc?.pauseSource === "officer"
            ? capacityDoc.pauseReason ?? null
            : null,
      },
    };
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) {
      throw error;
    }
    const plainError = toPlainDatabaseError(error);
    console.error("Failed to fetch officer participant profile:", plainError);
    return {
      success: false,
      errorCode: classifyOfficerError(plainError),
      error: plainError.message || "Error loading participant profile.",
    };
  }
}
