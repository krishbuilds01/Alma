import { z } from "zod";
import mongoose from "mongoose";
import { getAuth } from "@/lib/auth";
import { authCookies, issueTokens } from "@/lib/app-tokens";
import { checkOrigin, rateLimit } from "@/lib/auth-security";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { User } from "@/lib/models";
import { recordAuthEvent } from "@/lib/auth-event-logger";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";
const input = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();

export async function POST(request: Request) {
  const requestId = getSafeRequestId(request.headers);
  try {
    if (!await rateLimit(request, 5)) return Response.json({ error: "Too many requests" }, { status: 429 });
    if (!checkOrigin(request)) return Response.json({ error: "Origin validation failed" }, { status: 403 });
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Invalid TOTP code" }, { status: 400 });
    const result = await getAuth().api.verifyTOTP({ body: parsed.data, headers: request.headers, asResponse: true });
    if (!result.ok) {
      await recordAuthEvent({ kind: "login_invalid_credentials", requestId, method: "totp", reason: "invalid_second_factor" });
      return Response.json({ error: "Invalid or expired TOTP challenge" }, { status: 401 });
    }
    const data = await result.json();
    const user = data.user as { id: string; role?: string; institutionId?: string; email?: string };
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
    const tokens = await issueTokens({
      id: String(dbUser._id),
      email: dbUser.email,
      role: dbUser.role,
      institutionId: dbUser.institutionId,
    });
    await recordAuthEvent({
      kind: "login_succeeded",
      requestId,
      method: "totp",
      actor: { userId: String(dbUser._id), role: dbUser.role, institutionId: dbUser.institutionId },
    });
    const response = Response.json({ message: "Signed in." });
    for (const cookie of result.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
    for (const cookie of authCookies(tokens.access, tokens.refresh, request)) response.headers.append("set-cookie", cookie);
    return response;
  } catch (err) {
    await logApiException(err, { route: "/api/v1/auth/verify-totp", method: "POST", requestId, statusCode: isDatabaseUnavailableError(err) ? 503 : 401 });
    if (isDatabaseUnavailableError(err)) {
      return Response.json(
        { error: "Service temporarily unavailable due to a database connection issue." },
        { status: 503 }
      );
    }
    return Response.json({ error: "Invalid or expired TOTP challenge" }, { status: 401 });
  }
}
