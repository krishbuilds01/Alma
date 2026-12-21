import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { MentorSession, MentorSessionSlot } from "@/lib/models/MentorSession";
import { Session } from "@/lib/models/Mentorship";
import { requireAuthenticatedDbUser } from "@/lib/app-tokens";
import { checkOriginIfPresent } from "@/lib/auth-security";
import { isMentorRole } from "@/lib/token-verify";
import { calculateSessionInterval } from "@/lib/utils/scheduling";
import { logApiRequestException } from "@/lib/api-error-logging";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/sessions/[id]/cancel
 * Cancels a scheduled session and frees up its time slots for rebooking.
 * Only the mentor who scheduled the session can cancel it.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!checkOriginIfPresent(request)) {
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }

    await connectDB();

    const dbAuth = await requireAuthenticatedDbUser(request);
    if (!dbAuth) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    if (!isMentorRole(dbAuth.role)) {
      return NextResponse.json(
        { error: "Forbidden: Only verified mentors can cancel sessions" },
        { status: 403 }
      );
    }
    if (!dbAuth.isVerified || dbAuth.verificationStatus !== "verified") {
      return NextResponse.json(
        { error: "Forbidden: Mentor verification is required to manage sessions" },
        { status: 403 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Invalid session ID" }, { status: 400 });
    }

    const session = await MentorSession.findById(id);
    if (!session) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    // Authorization: Only the creator mentor can cancel
    if (String(session.mentorId) !== dbAuth.userId) {
      return NextResponse.json(
        { error: "Forbidden: Only the mentor who scheduled this session can cancel it" },
        { status: 403 }
      );
    }

    if (session.status === "completed") {
      return NextResponse.json(
        { error: "Cannot cancel a session that has already been completed" },
        { status: 400 }
      );
    }

    if (session.status === "cancelled") {
      return NextResponse.json(
        { success: true, message: "Session is already cancelled" },
        { status: 200 }
      );
    }

    // 1. Mark session cancelled
    session.status = "cancelled";
    await session.save();

    // 2. Free up 5-minute slots so mentor can book another session during this time
    await MentorSessionSlot.deleteMany({ sessionId: session._id });

    // 3. Synchronize any mirrored legacy Session document matching the exact scheduled time window
    if (session.meetingLink) {
      const sessionStart =
        session.startTime instanceof Date
          ? session.startTime
          : new Date(session.startTime);

      if (!Number.isNaN(sessionStart.getTime())) {
        const dayStart = new Date(sessionStart);
        dayStart.setHours(0, 0, 0, 0);
        dayStart.setDate(dayStart.getDate() - 1);

        const dayEnd = new Date(sessionStart);
        dayEnd.setHours(23, 59, 59, 999);
        dayEnd.setDate(dayEnd.getDate() + 1);

        const candidates = await Session.find({
          mentorId: session.mentorId,
          location: session.meetingLink,
          status: "scheduled",
          date: { $gte: dayStart, $lte: dayEnd },
        })
          .select("_id date time durationMinutes")
          .lean();

        const matchedIds = candidates
          .filter((doc) => {
            const { start: docStart } = calculateSessionInterval(
              doc.date,
              doc.time,
              doc.durationMinutes || 45
            );
            return (
              !Number.isNaN(docStart.getTime()) &&
              Math.abs(docStart.getTime() - sessionStart.getTime()) <= 60_000
            );
          })
          .map((doc) => doc._id);

        if (matchedIds.length > 0) {
          await Session.updateMany(
            { _id: { $in: matchedIds } },
            { $set: { status: "cancelled" } }
          );
        }
      }
    }

    revalidatePath("/mentor/sessions");
    revalidatePath("/mentor/dashboard");
    revalidatePath("/student/dashboard");
    revalidatePath("/student/mentorship");

    return NextResponse.json({
      success: true,
      message: "Session cancelled successfully and time slot freed.",
    });
  } catch (err: unknown) {
    await logApiRequestException(err, request, "/api/sessions/[id]/cancel", "PATCH", isDatabaseUnavailableError(err) ? 503 : 500);
    if (isDatabaseUnavailableError(err)) {
      return NextResponse.json({ error: "Database service temporarily unavailable" }, { status: 503 });
    }
    return NextResponse.json({ error: "Failed to cancel session" }, { status: 500 });
  }
}
