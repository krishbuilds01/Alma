"use server";

import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { Feedback } from "@/lib/models/Feedback";
import { Mentorship, Session } from "@/lib/models/Mentorship";
import { MentorSession } from "@/lib/models/MentorSession";
import { User, MentorProfile } from "@/lib/models/User";
import { calculateSessionInterval } from "@/lib/utils/scheduling";
import { evaluateSessionRatingWindow } from "@/lib/utils/session-rating";
import { getMentorRatingSummary } from "@/lib/utils/mentor-stats";
import { invalidateMentorDirectoryCache, verifySessionUser } from "@/lib/dal";
import { invalidateCache } from "@/lib/redis";
import { isStudentRole } from "@/lib/token-verify";

const ratingInputSchema = z.object({
  mentorshipId: z.string().trim().min(1, "Mentorship ID is required"),
  sessionId: z.string().trim().min(1, "Session ID is required"),
  rating: z.number().int("Rating must be a whole star (1-5)").min(1).max(5),
  comments: z
    .string()
    .trim()
    .max(1000, "Feedback comments cannot exceed 1,000 characters")
    .optional(),
});

export interface SubmitSessionRatingResult {
  success: boolean;
  message?: string;
  error?: string;
  rating?: {
    rating: number;
    comments?: string;
    submittedAt: string;
  };
  mentorAverageRating?: number | null;
  mentorReviewCount?: number;
}

export async function submitSessionRatingAction(input: {
  mentorshipId: string;
  sessionId: string;
  rating: number;
  comments?: string;
}): Promise<SubmitSessionRatingResult> {
  try {
    const parsed = ratingInputSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid rating input.",
      };
    }

    const { mentorshipId, sessionId, rating, comments } = parsed.data;

    if (
      !mongoose.Types.ObjectId.isValid(mentorshipId) ||
      !mongoose.Types.ObjectId.isValid(sessionId)
    ) {
      return { success: false, error: "Invalid mentorship or session identifier." };
    }

    await connectDB();

    const session = await verifySessionUser();
    if (!session) {
      return { success: false, error: "Authentication required to rate a session." };
    }
    if (!isStudentRole(session.role)) {
      return { success: false, error: "Forbidden: Only students can submit session ratings." };
    }

    const studentId = session.userId;
    const studentObjectId = new mongoose.Types.ObjectId(studentId);
    const mentorshipObjectId = new mongoose.Types.ObjectId(mentorshipId);
    const sessionObjectId = new mongoose.Types.ObjectId(sessionId);

    const mentorship = await Mentorship.findById(mentorshipObjectId).lean();
    if (!mentorship || String(mentorship.studentId) !== studentId) {
      return {
        success: false,
        error: "Forbidden: You can only rate sessions from your own mentorships.",
      };
    }

    const mentorId = String(mentorship.mentorId);
    const mentorObjectId = new mongoose.Types.ObjectId(mentorId);

    const [legacySession, mentorSession] = await Promise.all([
      Session.findById(sessionObjectId).lean(),
      MentorSession.findById(sessionObjectId).lean(),
    ]);

    if (!legacySession && !mentorSession) {
      return { success: false, error: "Session not found." };
    }

    let sessionStatus: "scheduled" | "completed" | "cancelled";
    let sessionEndMs: number;
    let isStudentParticipant = false;

    if (mentorSession) {
      if (String(mentorSession.mentorId) !== mentorId) {
        return { success: false, error: "Forbidden: Session does not belong to this mentor." };
      }
      sessionStatus = mentorSession.status;
      sessionEndMs = new Date(mentorSession.endTime).getTime();
      isStudentParticipant = mentorSession.menteeIds.some(
        (id) => String(id) === studentId
      );
    } else {
      const ls = legacySession!;
      if (String(ls.mentorId) !== mentorId) {
        return { success: false, error: "Forbidden: Session does not belong to this mentor." };
      }
      sessionStatus = ls.status;
      sessionEndMs = calculateSessionInterval(
        ls.date,
        ls.time,
        ls.durationMinutes || 45
      ).end.getTime();
      isStudentParticipant =
        Boolean(ls.isAllMentees) || String(ls.menteeId) === studentId;
    }

    if (!isStudentParticipant) {
      return {
        success: false,
        error: "Forbidden: You were not a participant in this session.",
      };
    }

    let canonicalSessionId = sessionObjectId;
    const pairIds = [sessionObjectId];
    if (mentorSession) {
      const mirror = await Session.findOne({
        mentorId: mentorObjectId,
        location: mentorSession.meetingLink,
        date: {
          $gte: new Date(new Date(mentorSession.startTime).getTime() - 86400000),
          $lte: new Date(new Date(mentorSession.startTime).getTime() + 86400000),
        },
      })
        .select("_id")
        .lean();
      if (mirror) {
        canonicalSessionId = mirror._id;
        pairIds.push(mirror._id);
      }
    } else if (legacySession) {
      const interval = calculateSessionInterval(
        legacySession.date,
        legacySession.time,
        legacySession.durationMinutes || 45
      );
      const mirror = await MentorSession.findOne({
        mentorId: mentorObjectId,
        meetingLink: legacySession.location,
        startTime: {
          $gte: new Date(interval.start.getTime() - 60000),
          $lte: new Date(interval.start.getTime() + 60000),
        },
      })
        .select("_id")
        .lean();
      if (mirror) pairIds.push(mirror._id);
    }
    const existingRating = await Feedback.findOne({
      sessionId: { $in: pairIds },
      submittedBy: studentObjectId,
    }).lean();

    if (existingRating) {
      return {
        success: false,
        error: "You have already rated this session.",
      };
    }

    const windowCheck = evaluateSessionRatingWindow({
      sessionStatus,
      endTimeMs: sessionEndMs,
      hasUserRated: false,
      nowMs: Date.now(),
    });

    if (windowCheck.status === "cancelled") {
      return { success: false, error: "Cancelled sessions cannot be rated." };
    }
    if (windowCheck.status === "upcoming") {
      return {
        success: false,
        error: "You can submit a rating once this session has ended.",
      };
    }
    if (windowCheck.status === "expired") {
      return {
        success: false,
        error: "The 24-hour rating window for this session has closed.",
      };
    }

    const cleanComments = comments?.trim() || undefined;
    const institutionId = session.institutionId || "INST-001";
    const submittedAt = new Date();

    await Feedback.create({
      institutionId,
      mentorId: mentorObjectId,
      mentorshipId: mentorshipObjectId,
      sessionId: canonicalSessionId,
      submittedBy: studentObjectId,
      submittedByRole: "student",
      rating,
      comments: cleanComments,
      submittedAt,
    });

    const summary = await getMentorRatingSummary(mentorId);

    const updateFields: Record<string, unknown> = {
      averageRating: summary.averageRating ?? rating,
      reviewCount: summary.reviewCount || 1,
    };

    const userUpdateOp: Record<string, unknown> = {
      $set: {
        "mentorProfile.averageRating": updateFields.averageRating,
        "mentorProfile.reviewCount": updateFields.reviewCount,
      },
    };
    const profileUpdateOp: Record<string, unknown> = {
      $set: updateFields,
    };

    if (cleanComments) {
      const reviewEntry = {
        menteeId: studentObjectId,
        rating,
        quote: cleanComments,
        date: submittedAt,
      };
      userUpdateOp.$push = { "mentorProfile.reviews": reviewEntry };
      profileUpdateOp.$push = { reviews: reviewEntry };
    }

    await Promise.all([
      User.findByIdAndUpdate(mentorObjectId, userUpdateOp),
      MentorProfile.findOneAndUpdate({ userId: mentorObjectId }, profileUpdateOp, {
        upsert: true,
      }),
    ]);

    await Promise.all([
      invalidateMentorDirectoryCache(institutionId),
      invalidateCache(`officer:dashboard:${institutionId}`, "officer:dashboard:INST-001"),
    ]).catch(() => {});

    revalidatePath("/student/mentorship");
    revalidatePath("/mentor/profile");
    revalidatePath("/mentor/dashboard");
    revalidatePath(`/profile/${mentorId}`);
    revalidatePath("/officer");
    revalidatePath("/officer/reports");

    return {
      success: true,
      message: "Thank you! Your session rating has been recorded.",
      rating: {
        rating,
        comments: cleanComments,
        submittedAt: submittedAt.toISOString(),
      },
      mentorAverageRating: summary.averageRating,
      mentorReviewCount: summary.reviewCount,
    };
  } catch (error: unknown) {
    const isDuplicateKey =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: number }).code === 11000;

    if (isDuplicateKey) {
      return { success: false, error: "You have already rated this session." };
    }

    console.error("submitSessionRatingAction error:", error);
    return {
      success: false,
      error: "An unexpected error occurred while saving your rating.",
    };
  }
}
