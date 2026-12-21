import { NextResponse } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { MentorshipRequest, MentorCapacity, Mentorship, User, MentorProfile } from "@/lib/models";
import { requireAuthenticatedDbUser } from "@/lib/app-tokens";
import { isStudentRole } from "@/lib/token-verify";
import { logApiRequestException } from "@/lib/api-error-logging";
import { checkOriginIfPresent, rateLimit } from "@/lib/auth-security";
import { MAX_MENTEES_PER_MENTOR, MAX_MENTORS_PER_STUDENT, MAX_PENDING_REQUESTS_PER_STUDENT } from "@/lib/config";
import { acquireMentorLock, releaseMentorLock } from "@/lib/redis";

export const runtime = "nodejs";

const requestBodySchema = z
  .object({
    mentorId: z.string().trim().min(1, "mentorId is required"),
    message: z.string().trim().min(1, "message is required").max(1000, "message is too long"),
  })
  .strict();

export async function POST(request: Request) {
  try {
    if (!checkOriginIfPresent(request)) {
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }
    const allowed = await rateLimit(request, 20, 60);
    if (!allowed) {
      return NextResponse.json({ error: "Too many mentorship requests" }, { status: 429 });
    }

    await connectDB();

    const dbAuth = await requireAuthenticatedDbUser(request);
    if (!dbAuth) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    if (!isStudentRole(dbAuth.role)) {
      return NextResponse.json({ error: "Forbidden: Only students can submit mentorship requests" }, { status: 403 });
    }

    const studentId = dbAuth.userId;

    const body = await request.json().catch(() => null);
    const parsed = requestBodySchema.safeParse(body);

    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || "Invalid request payload";
      return NextResponse.json({ error: firstError }, { status: 400 });
    }

    const { mentorId, message } = parsed.data;

    if (!mongoose.Types.ObjectId.isValid(mentorId)) {
      return NextResponse.json({ error: "Invalid mentorId format" }, { status: 400 });
    }

    if (studentId === mentorId) {
      return NextResponse.json(
        { error: "Students cannot send a mentorship request to themselves" },
        { status: 400 }
      );
    }

    // -------------------------------------------------------------------------
    // REDIS CONCURRENCY GUARD (Ticket-Booking Distributed Mutex):
    // Acquires an exclusive short-lived lock for this mentor.
    // If two students request the same mentor simultaneously, Redis serializes
    // them sequentially. The second request backs off and retries, ensuring
    // mentor capacity is never exceeded and eliminating race conditions.
    // -------------------------------------------------------------------------
    const lockToken = await acquireMentorLock(mentorId, studentId);
    if (!lockToken) {
      return NextResponse.json(
        {
          error:
            "This mentor is currently processing another mentorship request. Please try again in a few moments.",
        },
        { status: 409 }
      );
    }

    try {
      // Verify mentor exists, belongs to same institution, is an alumni, and is verified
      const mentorUser = await User.findById(mentorId);
      if (!mentorUser) {
        return NextResponse.json({ error: "Mentor not found" }, { status: 404 });
      }

      const studentInst = dbAuth.institutionId || "INST-001";
      const mentorInst = mentorUser.institutionId || "INST-001";
      if (studentInst !== mentorInst) {
        return NextResponse.json(
          { error: "Cross-institution mentorship requests are not permitted" },
          { status: 403 }
        );
      }

      if (
        (mentorUser.role !== "alumni" && mentorUser.role !== "alumni_mentor") ||
        !mentorUser.isVerified ||
        mentorUser.verificationStatus !== "verified"
      ) {
        return NextResponse.json(
          { error: "This alumni mentor has not been verified by an alumni relations officer yet" },
          { status: 400 }
        );
      }

      // Verify mentor is not stopped and not at capacity
      const capacity = await MentorCapacity.findOne({ mentorId });
      const standaloneProfile = await MentorProfile.findOne({ userId: mentorId }).lean();

      const isStopped =
        capacity?.acceptingRequests === false ||
        capacity?.status === "paused" ||
        mentorUser.mentorProfile?.availability === "stopped" ||
        mentorUser.mentorProfile?.availability === "waitlist" ||
        (standaloneProfile as { availability?: string })?.availability === "stopped" ||
        (standaloneProfile as { availability?: string })?.availability === "waitlist";

      if (isStopped) {
        return NextResponse.json(
          { error: "This mentor has stopped accepting new mentorship requests" },
          { status: 400 }
        );
      }

      const effectiveMentorCap = Math.min(
        capacity?.maxMentees ?? MAX_MENTEES_PER_MENTOR,
        MAX_MENTEES_PER_MENTOR
      );
      const effectiveUsed = (capacity?.activeMentees ?? 0) + (capacity?.pendingReservations ?? 0);
      if (effectiveMentorCap <= 0 || effectiveUsed >= effectiveMentorCap) {
        return NextResponse.json(
          { error: "Mentor is currently at full capacity and cannot accept new requests" },
          { status: 400 }
        );
      }

      // Enforce student active & pending requests limit + prevent duplicate active mentorship
      const [pendingCount, activeMentorCount, existingActive] = await Promise.all([
        MentorshipRequest.countDocuments({ studentId, status: "pending" }),
        Mentorship.countDocuments({ studentId, status: "active" }),
        Mentorship.findOne({ studentId, mentorId, status: "active" }).lean(),
      ]);

      if (existingActive) {
        return NextResponse.json(
          { error: "You already have an active mentorship with this mentor" },
          { status: 400 }
        );
      }

      if (activeMentorCount >= MAX_MENTORS_PER_STUDENT) {
        return NextResponse.json(
          { error: `Maximum active mentors reached (${MAX_MENTORS_PER_STUDENT})` },
          { status: 400 }
        );
      }

      if (pendingCount >= MAX_PENDING_REQUESTS_PER_STUDENT) {
        return NextResponse.json(
          {
            error: `Maximum pending mentorship requests reached (${MAX_PENDING_REQUESTS_PER_STUDENT}). You cannot have more pending requests.`,
          },
          { status: 429 }
        );
      }

      // Prevent duplicate pending requests
      const existingRequest = await MentorshipRequest.findOne({
        studentId,
        mentorId,
        status: "pending",
      });

      if (existingRequest) {
        return NextResponse.json(
          { error: "You already have a pending mentorship request with this mentor" },
          { status: 400 }
        );
      }

      const newRequest = await MentorshipRequest.create({
        studentId,
        mentorId,
        status: "pending",
        message,
      });

      return NextResponse.json(
        {
          message: "Mentorship request submitted successfully",
          request: newRequest,
        },
        { status: 201 }
      );
    } finally {
      // Atomically release the distributed mentor lock
      await releaseMentorLock(mentorId, lockToken);
    }
  } catch (error) {
    await logApiRequestException(error, request, "/api/v1/mentorships/request", "POST", isDatabaseUnavailableError(error) ? 503 : 500);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Database service temporarily unavailable" },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error creating mentorship request" },
      { status: 500 }
    );
  }
}
