import mongoose from "mongoose";
import { getAuth } from "@/lib/auth";
import { authCookies, issueTokens } from "@/lib/app-tokens";
import { checkRequest, rateLimit } from "@/lib/auth-security";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { User } from "@/lib/models";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const requestId = getSafeRequestId(request.headers);
  try {
    if (!await rateLimit(request, 10)) return Response.json({ error: "Too many requests" }, { status: 429 });
    if (!checkRequest(request)) return Response.json({ error: "CSRF or origin validation failed" }, { status: 403 });
    const identity = await getAuth().api.getSession({ headers: request.headers });
    if (!identity) return Response.json({ error: "Authentication required" }, { status: 401 });
    const user = identity.user as typeof identity.user & { role?: string; institutionId?: string; twoFactorEnabled?: boolean };
    await connectDB();
    const dbUser = await User.findOne({
      $or: [
        ...(mongoose.Types.ObjectId.isValid(user.id) ? [{ _id: user.id }] : []),
        { email: user.email?.toLowerCase() },
      ],
    }).lean();
    if (!dbUser || dbUser.isDeleted || dbUser.isSuspended) {
      return Response.json({ error: "Authentication required" }, { status: 401 });
    }
    if (dbUser.mustChangePassword) {
      return Response.json({ error: "Password change required" }, { status: 403 });
    }
    if (["administrator", "admin"].includes(dbUser.role || "") && !user.twoFactorEnabled) {
      return Response.json({ error: "Administrator TOTP enrollment required" }, { status: 403 });
    }
    const tokens = await issueTokens({
      id: String(dbUser._id),
      email: dbUser.email,
      role: dbUser.role,
      institutionId: dbUser.institutionId,
    });
    const response = new Response(null, { status: 204 });
    for (const cookie of authCookies(tokens.access, tokens.refresh, request)) response.headers.append("set-cookie", cookie);
    return response;
  } catch (err) {
    await logApiException(err, { route: "/api/v1/auth/session", method: "POST", requestId, statusCode: isDatabaseUnavailableError(err) ? 503 : 500 });
    if (isDatabaseUnavailableError(err)) {
      return Response.json(
        { error: "Service temporarily unavailable due to a database connection issue." },
        { status: 503 }
      );
    }
    return Response.json({ error: "Authentication session unavailable" }, { status: 500 });
  }
}
