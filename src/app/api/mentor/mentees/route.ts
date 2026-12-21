import { NextRequest, NextResponse } from "next/server";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { Mentorship } from "@/lib/models/Mentorship";
import { requireAuthenticatedDbUser } from "@/lib/app-tokens";
import { isMentorRole } from "@/lib/token-verify";
import { logApiRequestException } from "@/lib/api-error-logging";

export const dynamic = "force-dynamic";

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * GET /api/mentor/mentees?q=...
 * Returns the authenticated mentor's current active mentees.
 * Supports partial search query 'q' matching student name.
 */
export async function GET(request: NextRequest) {
  try {
    await connectDB();

    const dbAuth = await requireAuthenticatedDbUser(request);
    if (!dbAuth) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    if (!isMentorRole(dbAuth.role)) {
      return NextResponse.json({ error: "Forbidden: Only mentors can access active mentees" }, { status: 403 });
    }
    if (!dbAuth.isVerified || dbAuth.verificationStatus !== "verified") {
      return NextResponse.json({ error: "Forbidden: Mentor account must be verified" }, { status: 403 });
    }

    const searchParams = request.nextUrl.searchParams;
    const query = (searchParams.get("q") || "").trim();

    // Query active, non-deleted mentorships for this mentor
    const activeMentorships = await Mentorship.find({
      mentorId: dbAuth.userId,
      status: "active",
      isDeleted: { $ne: true },
    })
      .populate("studentId", "name studentProfile avatarUrl")
      .lean();

    const menteesMap = new Map<string, { id: string; name: string; avatarUrl?: string; headline?: string }>();

    for (const m of activeMentorships) {
      const student = m.studentId as unknown as {
        _id: unknown;
        name?: string;
        studentProfile?: { avatarUrl?: string; headline?: string };
        avatarUrl?: string;
      } | null;

      if (!student || !student._id) continue;

      const studentId = String(student._id);
      const studentName = student.name?.trim() || "Student Mentee";
      const avatarUrl = student.studentProfile?.avatarUrl || student.avatarUrl || undefined;
      const headline = student.studentProfile?.headline || "Active Mentee";

      // If query is provided, filter by case-insensitive name match
      if (query) {
        const regex = new RegExp(escapeRegex(query), "i");
        if (!regex.test(studentName)) {
          continue;
        }
      }

      if (!menteesMap.has(studentId)) {
        menteesMap.set(studentId, {
          id: studentId,
          name: studentName,
          avatarUrl,
          headline,
        });
      }
    }

    const mentees = Array.from(menteesMap.values());
    return NextResponse.json({ mentees });
  } catch (err: unknown) {
    await logApiRequestException(err, request, "/api/mentor/mentees", "GET", isDatabaseUnavailableError(err) ? 503 : 500);
    if (isDatabaseUnavailableError(err)) {
      return NextResponse.json(
        { error: "Database temporarily unavailable. Please retry in a moment." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Failed to retrieve mentees" }, { status: 500 });
  }
}
