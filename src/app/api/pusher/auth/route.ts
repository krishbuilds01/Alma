import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import mongoose from "mongoose";
import { verifyAccess, getUserById } from "@/lib/app-tokens";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { Mentorship } from "@/lib/models/Mentorship";
import { SupportTicket } from "@/lib/models/AdminOps";
import { getPusherServer } from "@/lib/pusher-server";
import { checkOriginIfPresent, rateLimit } from "@/lib/auth-security";
import { isAdminRole, isMentorRole, isOfficerRole, isStudentRole } from "@/lib/token-verify";
import { logApiRequestException } from "@/lib/api-error-logging";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    if (!checkOriginIfPresent(request)) {
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }
    const allowed = await rateLimit(request, 60, 60);
    if (!allowed) {
      return NextResponse.json({ error: "Too many authorization requests" }, { status: 429 });
    }

    let token: string | undefined;
    try {
      const cookieStore = await cookies();
      token = cookieStore.get("access_token")?.value;
    } catch {
      token = request.cookies.get("access_token")?.value;
    }
    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized: Missing access token." },
        { status: 401 }
      );
    }

    const payload = await verifyAccess(token);
    if (!payload?.sub) {
      return NextResponse.json(
        { error: "Unauthorized: Invalid or expired session." },
        { status: 401 }
      );
    }
    await connectDB();
    const dbUser = await getUserById(String(payload.sub));
    if (
      !dbUser ||
      (dbUser as { isDeleted?: boolean }).isDeleted === true ||
      (dbUser as { isSuspended?: boolean }).isSuspended === true ||
      (dbUser as { terminationStatus?: string }).terminationStatus === "pending_termination"
    ) {
      return NextResponse.json(
        { error: "Unauthorized: Account not found or restricted." },
        { status: 401 }
      );
    }
    const authenticatedUserId = String(dbUser._id);
    const dbRole = String((dbUser as { role?: string }).role || "");

    let socketId = "";
    let channelName = "";

    const contentType = request.headers.get("content-type") || "";
    try {
      if (contentType.includes("application/json")) {
        const json = await request.json();
        socketId = typeof json?.socket_id === "string" ? json.socket_id : "";
        channelName = typeof json?.channel_name === "string" ? json.channel_name : "";
      } else {
        const formData = await request.formData();
        const rawSocket = formData.get("socket_id");
        const rawChannel = formData.get("channel_name");
        socketId = typeof rawSocket === "string" ? rawSocket : "";
        channelName = typeof rawChannel === "string" ? rawChannel : "";
      }
    } catch {
      return NextResponse.json(
        { error: "Bad Request: Malformed request body." },
        { status: 400 }
      );
    }

    if (!socketId || !channelName) {
      return NextResponse.json(
        { error: "Bad Request: Missing socket_id or channel_name." },
        { status: 400 }
      );
    }

    if (channelName === "private-admin-ops") {
      if (!isAdminRole(dbRole)) {
        return NextResponse.json(
          { error: "Forbidden: System Administrator role required." },
          { status: 403 }
        );
      }

      const pusher = getPusherServer();
      if (!pusher) {
        if (process.env.NODE_ENV === "production") {
          return NextResponse.json({ error: "Real-time service unavailable" }, { status: 503 });
        }
        return NextResponse.json({
          auth: `mock-pusher-key:mock-auth-signature-${Date.now()}`,
        });
      }
      return NextResponse.json(pusher.authorizeChannel(socketId, channelName));
    }

    const broadcastMatch = channelName.match(/^private-mentor-broadcast-([0-9a-fA-F]{24})$/);
    if (broadcastMatch) {
      const mentorId = broadcastMatch[1];
      const isMentor = mentorId === authenticatedUserId && isMentorRole(dbRole);
      const isActiveMentee =
        !isMentor &&
        isStudentRole(dbRole) &&
        Boolean(
          await Mentorship.findOne({
            mentorId,
            studentId: authenticatedUserId,
            status: "active",
            isDeleted: { $ne: true },
          })
            .select("_id")
            .lean()
        );
      if (!isMentor && !isActiveMentee) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const pusher = getPusherServer();
      if (!pusher) {
        if (process.env.NODE_ENV === "production") {
          return NextResponse.json({ error: "Real-time service unavailable" }, { status: 503 });
        }
        return NextResponse.json({ auth: `mock-pusher-key:mock-auth-signature-${Date.now()}` });
      }
      return NextResponse.json(pusher.authorizeChannel(socketId, channelName));
    }

    const supportMatch = channelName.match(/^private-support-([0-9a-fA-F]{24})$/);
    if (supportMatch) {
      const ticketId = supportMatch[1];
      await connectDB();

      const ticket = await SupportTicket.findById(ticketId).select("officerId").lean();
      if (!ticket) {
        return NextResponse.json(
          { error: "Forbidden: Support thread does not exist." },
          { status: 403 }
        );
      }

      const allowedAsAdmin = isAdminRole(dbRole);
      const allowedAsOwnerOfficer =
        isOfficerRole(dbRole) && String(ticket.officerId) === authenticatedUserId;

      if (!allowedAsAdmin && !allowedAsOwnerOfficer) {
        return NextResponse.json(
          { error: "Forbidden: You are not authorized for this support thread." },
          { status: 403 }
        );
      }

      const pusher = getPusherServer();
      if (!pusher) {
        if (process.env.NODE_ENV === "production") {
          return NextResponse.json({ error: "Real-time service unavailable" }, { status: 503 });
        }
        return NextResponse.json({
          auth: `mock-pusher-key:mock-auth-signature-${Date.now()}`,
        });
      }
      return NextResponse.json(pusher.authorizeChannel(socketId, channelName));
    }

    const match = channelName.match(/^private-chat-([0-9a-fA-F]{24})$/);
    if (!match) {
      return NextResponse.json(
        { error: "Forbidden: Invalid channel naming pattern." },
        { status: 403 }
      );
    }
    const mentorshipId = match[1];

    await connectDB();

    if (!mongoose.Types.ObjectId.isValid(mentorshipId)) {
      return NextResponse.json(
        { error: "Forbidden: Malformed mentorship identifier." },
        { status: 403 }
      );
    }

    const mentorship = await Mentorship.findById(mentorshipId).lean();
    if (!mentorship) {
      return NextResponse.json(
        { error: "Forbidden: Mentorship contract does not exist." },
        { status: 403 }
      );
    }

    if (mentorship.status !== "active" || mentorship.isDeleted) {
      return NextResponse.json(
        { error: "Forbidden: Mentorship relationship is not active." },
        { status: 403 }
      );
    }

    const isStudent = String(mentorship.studentId) === authenticatedUserId && isStudentRole(dbRole);
    const isMentor = String(mentorship.mentorId) === authenticatedUserId && isMentorRole(dbRole);

    if (!isStudent && !isMentor) {
      return NextResponse.json(
        { error: "Forbidden: You are not an active participant in this mentorship." },
        { status: 403 }
      );
    }

    const pusher = getPusherServer();
    if (!pusher) {
      if (process.env.NODE_ENV === "production") {
        return NextResponse.json(
          { error: "Real-time service unavailable" },
          { status: 503 }
        );
      }
      return NextResponse.json({
        auth: `mock-pusher-key:mock-auth-signature-${Date.now()}`,
      });
    }

    const authResponse = pusher.authorizeChannel(socketId, channelName);
    return NextResponse.json(authResponse);
  } catch (error) {
    await logApiRequestException(error, request, "/api/pusher/auth", "POST", isDatabaseUnavailableError(error) ? 503 : 500);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Database service temporarily unavailable" },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal Server Error during channel authorization." },
      { status: 500 }
    );
  }
}
