import mongoose from "mongoose";
import { db } from "@/lib/auth";
import {
  User,
  StudentProfile,
  MentorProfile,
} from "@/lib/models/User";
import {
  Mentorship,
  MentorshipRequest,
  MentorCapacity,
  AvailabilityWindow,
  Session,
} from "@/lib/models/Mentorship";
import { MentorSession } from "@/lib/models/MentorSession";
import {
  VerificationRequest,
  VerificationDocument,
} from "@/lib/models/Verification";
import { AuthRefreshToken, AuthEmailOtp } from "@/lib/models/Auth";
import { MatchScore, AuditLog } from "@/lib/models/Analytics";
import { RecommendationSnapshot } from "@/lib/models/RecommendationSnapshot";
import { Grievance } from "@/lib/models/Grievance";
import { OfficerBroadcast } from "@/lib/models/OfficerBroadcast";
import { isMentorRole } from "@/lib/token-verify";
import { invalidateMentorDirectoryCache } from "@/lib/dal";
import { invalidateCache } from "@/lib/redis";
import {
  ACCOUNT_TERMINATION_NOTICE_DAYS,
  ACCOUNT_TERMINATION_NOTICE_MS,
  computeScheduledTerminationDate,
  getRemainingTerminationDuration,
} from "@/lib/utils/account-termination-time";

export {
  ACCOUNT_TERMINATION_NOTICE_DAYS,
  ACCOUNT_TERMINATION_NOTICE_MS,
  computeScheduledTerminationDate,
  getRemainingTerminationDuration,
};

/**
 * Permanently deletes an account whose 7-day notice period has elapsed:
 * - Terminates active mentorships cleanly & reconciles partner mentor capacities
 * - Cancels scheduled upcoming sessions
 * - Deletes user login, password, profiles, verification records, sessions & tokens
 * - Anonymizes existing audit entries while recording an anonymized purge log
 */
export async function purgeExpiredUserAccount(userDoc: {
  _id: mongoose.Types.ObjectId | string;
  email?: string;
  role?: string;
  institutionId?: string;
  terminationReason?: string | null;
}): Promise<boolean> {
  const rawId = String(userDoc._id);
  if (!mongoose.Types.ObjectId.isValid(rawId)) return false;

  const userObjectId = new mongoose.Types.ObjectId(rawId);
  const roleType = isMentorRole(userDoc.role || "") ? "mentor" : "student";
  const institutionId = userDoc.institutionId || "INST-001";
  const anonymizedLabel =
    roleType === "mentor" ? "Former Alumni Mentor" : "Former Student Mentee";
  const now = new Date();

  // 1. Close shared active/pending mentorships cleanly and preserve partner data integrity
  const sharedMentorships = await Mentorship.find({
    $or: [{ studentId: userObjectId }, { mentorId: userObjectId }],
    status: { $nin: ["completed", "terminated"] },
  })
    .select("_id mentorId studentId status")
    .lean();

  if (sharedMentorships.length > 0) {
    await Mentorship.updateMany(
      { _id: { $in: sharedMentorships.map((m) => m._id) } },
      {
        $set: {
          status: "terminated",
          terminatedAt: now,
          terminationReason:
            "Partner account permanently deleted after 7-day governance notice period.",
        },
      }
    );

    if (roleType === "student") {
      const mentorIds = Array.from(
        new Set(sharedMentorships.map((m) => String(m.mentorId)))
      ).filter((id) => mongoose.Types.ObjectId.isValid(id));

      for (const mId of mentorIds) {
        const remainingActive = await Mentorship.countDocuments({
          mentorId: new mongoose.Types.ObjectId(mId),
          status: "active",
          isDeleted: { $ne: true },
        });
        const cap = await MentorCapacity.findOne({ mentorId: mId });
        if (cap) {
          cap.activeMentees = remainingActive;
          if (cap.pauseSource !== "officer" && cap.status !== "paused") {
            cap.status =
              remainingActive >= cap.maxMentees
                ? "at_capacity"
                : remainingActive >= Math.max(1, cap.maxMentees - 1)
                ? "near_capacity"
                : "available";
          }
          await cap.save();
        }
      }
    }
  }

  // 2. Cancel scheduled sessions involving the user
  await Promise.all([
    Session.updateMany(
      {
        $or: [{ mentorId: userObjectId }, { menteeId: userObjectId }],
        status: "scheduled",
      },
      { $set: { status: "cancelled" } }
    ),
    MentorSession.updateMany(
      {
        $or: [{ mentorId: userObjectId }, { menteeIds: userObjectId }],
        status: "scheduled",
      },
      { $set: { status: "cancelled" } }
    ),
  ]);

  // 3. Hard-delete profiles, capacity, verification docs, requests, tokens, and Better Auth records
  const normalizedEmail = (userDoc.email || "").toLowerCase().trim();
  const deleteTasks: Array<Promise<unknown>> = [
    StudentProfile.deleteMany({ userId: userObjectId }),
    MentorProfile.deleteMany({ userId: userObjectId }),
    MentorCapacity.deleteMany({ mentorId: userObjectId }),
    AvailabilityWindow.deleteMany({ mentorId: userObjectId }),
    VerificationRequest.deleteMany({
      $or: [{ userId: userObjectId }, { alumnusId: userObjectId }],
    }),
    VerificationDocument.deleteMany({ userId: userObjectId }),
    MentorshipRequest.deleteMany({
      $or: [{ studentId: userObjectId }, { mentorId: userObjectId }],
    }),
    RecommendationSnapshot.deleteMany({ studentId: userObjectId }),
    MatchScore.deleteMany({
      $or: [
        { studentId: userObjectId },
        { mentorId: userObjectId },
        { alumnusId: userObjectId },
      ],
    }),
    AuthRefreshToken.deleteMany({ userId: userObjectId }),
    Grievance.deleteMany({ reporterId: userObjectId }),
    OfficerBroadcast.updateMany({ readBy: rawId }, { $pull: { readBy: rawId } }),
    db.collection("session").deleteMany({ userId: rawId }),
    db.collection("account").deleteMany({ userId: rawId }),
    db
      .collection("user")
      .deleteMany(
        normalizedEmail
          ? { $or: [{ _id: rawId as never }, { email: normalizedEmail }] }
          : { _id: rawId as never }
      ),
  ];

  if (normalizedEmail) {
    deleteTasks.push(AuthEmailOtp.deleteMany({ email: normalizedEmail }));
  }

  await Promise.all(deleteTasks);

  // 4. Anonymize existing institutional audit entries referencing this deleted user
  await Promise.all([
    AuditLog.updateMany(
      { "details.targetUserId": rawId },
      {
        $set: { resourceId: "anonymized", "details.targetName": anonymizedLabel },
        $unset: { "details.email": "", "details.appeal": "" },
      }
    ),
    roleType === "mentor"
      ? AuditLog.updateMany(
          { $or: [{ "details.mentorId": rawId }, { "details.alumnusId": rawId }] },
          {
            $set: {
              resourceId: "anonymized",
              "details.mentorName": anonymizedLabel,
              "details.alumnusName": anonymizedLabel,
            },
            $unset: { "details.email": "" },
          }
        )
      : AuditLog.updateMany(
          { "details.studentId": rawId },
          {
            $set: { resourceId: "anonymized", "details.studentName": anonymizedLabel },
            $unset: { "details.email": "" },
          }
        ),
    AuditLog.updateMany(
      { resourceId: rawId },
      {
        $set: { resourceId: "anonymized" },
        $unset: { "details.email": "" },
      }
    ),
  ]);

  // Clean undefined placeholders if AuditLog entries didn't have the other role key
  await AuditLog.create({
    institutionId,
    actorId: userObjectId,
    actorRole: "system",
    action: "ACCOUNT_PURGED_AFTER_NOTICE",
    resource: "User",
    resourceId: "anonymized",
    details: {
      roleType,
      anonymizedLabel,
      reason: userDoc.terminationReason || "7-day termination notice elapsed",
    },
    timestamp: now,
  });

  // 5. Hard-delete primary User record (removes email, password hash, profile data)
  await User.deleteOne({ _id: userObjectId });

  await Promise.all([
    invalidateCache(`officer:dashboard:${institutionId}`),
    invalidateMentorDirectoryCache(institutionId),
  ]);

  return true;
}

/**
 * Finds and purges all accounts whose 7-day termination notice has expired.
 */
export async function purgeExpiredTerminatedAccounts(
  institutionId?: string
): Promise<number> {
  const now = new Date();
  const filter: Record<string, unknown> = {
    terminationStatus: "pending_termination",
    terminationScheduledFor: { $lte: now },
  };

  if (institutionId) {
    filter.$or =
      institutionId === "INST-001"
        ? [
            { institutionId: { $in: ["INST-001", "Lovely Professional University"] } },
            { institutionId: { $exists: false } },
            { institutionId: null },
          ]
        : [{ institutionId }];
  }

  const expiredUsers = await User.find(filter)
    .select("_id email role institutionId terminationReason")
    .lean();

  let purgedCount = 0;
  for (const expired of expiredUsers) {
    const ok = await purgeExpiredUserAccount(expired);
    if (ok) purgedCount++;
  }

  return purgedCount;
}

/**
 * Checks whether a user attempting login has a pending or expired 7-day
 * termination notice. Automatically purges expired accounts on sight.
 */
export async function evaluateUserTerminationOnLogin(user: {
  _id: mongoose.Types.ObjectId | string;
  email?: string;
  role?: string;
  institutionId?: string;
  terminationStatus?: string | null;
  terminationScheduledFor?: Date | string | null;
  terminationReason?: string | null;
}): Promise<{
  expiredAndPurged: boolean;
  terminationPending: boolean;
}> {
  if (user.terminationStatus !== "pending_termination") {
    return { expiredAndPurged: false, terminationPending: false };
  }

  const scheduledDate = user.terminationScheduledFor
    ? new Date(user.terminationScheduledFor)
    : null;

  if (
    scheduledDate &&
    !Number.isNaN(scheduledDate.getTime()) &&
    scheduledDate.getTime() <= Date.now()
  ) {
    await purgeExpiredUserAccount(user);
    return { expiredAndPurged: true, terminationPending: false };
  }

  return { expiredAndPurged: false, terminationPending: true };
}
