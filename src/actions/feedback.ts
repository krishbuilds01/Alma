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

/**
 * Post-Session Student Rating Server Action.
 *
 * Enforces:
 * 1. Authenticated student is an active/past mentee of the referenced mentorship.
 * 2. Referenced session (Session or MentorSession) belongs to that mentor and includes the student.
 * 3. Session is NOT cancelled and has ended.
 * 4. Strict 24-hour window: ratings are permitted only within 24h after session end time.
 *    Expired sessions are rejected cleanly with zero writes and never affect mentor ratings.
 * 5. One rating per student per session (duplicate prevention).
 * 6. Mentor overall rating = average of all submitted student session ratings.
 */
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

    // 1. Verify mentorship belongs to this student
    const mentorship = await Mentorship.findById(mentorshipObjectId).lean();
    if (!mentorship || String(mentorship.studentId) !== studentId) {
      return {
        success: false,
        error: "Forbidden: You can only rate sessions from your own mentorships.",
      };
    }

    const mentorId = String(mentorship.mentorId);
    const mentorObjectId = new mongoose.Types.ObjectId(mentorId);

    // 2. Look up session in Session or MentorSession collections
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
      isStudentParticipant =
        mentorSession.menteeIds.some((id) => String(id) === studentId) ||
        mentorSession.menteeIds.length === 0;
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
        Boolean(ls.isAllMentees) ||
        ls.menteeId === null ||
        ls.menteeId === undefined ||
        String(ls.menteeId) === studentId;
    }

    if (!isStudentParticipant) {
      return {
        success: false,
        error: "Forbidden: You were not a participant in this session.",
      };
    }

    // 3. Duplicate guard
    const existingRating = await Feedback.findOne({
      sessionId: sessionObjectId,
      submittedBy: studentObjectId,
    }).lean();

    if (existingRating) {
      return {
        success: false,
        error: "You have already rated this session.",
      };
    }

    // 4. Enforce 24-hour post-session window authoritatively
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

    // 5. Persist Feedback document
    await Feedback.create({
      institutionId,
      mentorId: mentorObjectId,
      mentorshipId: mentorshipObjectId,
      sessionId: sessionObjectId,
      submittedBy: studentObjectId,
      submittedByRole: "student",
      rating,
      comments: cleanComments,
      submittedAt,
    });

    // 6. Recompute mentor's exact average from all student session ratings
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

    // 7. Invalidate distributed caches and revalidate affected pages (non-fatal post-commit)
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
