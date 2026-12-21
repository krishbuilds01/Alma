import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { User } from "@/lib/models";
import { writeSystemLog } from "@/lib/models/SystemLog";
import {
  generateRefreshToken,
  signAccessToken,
  verifyAdmin2faChallengeToken,
} from "@/lib/app-tokens";
import {
  issueAdmin2faChallengeResponse,
  verifyAdmin2faCode,
} from "@/lib/admin-auth";
import {
  ADMIN_2FA_COOKIE_NAME,
  isAdminRole,
  shouldUseSecureCookies,
} from "@/lib/token-verify";
import {
  checkOriginIfPresent,
  checkRateLimit,
  rateLimit,
  resetRateLimit,
} from "@/lib/auth-security";
import { recordAuthEvent } from "@/lib/auth-event-logger";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

const verify2faSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("verify").optional().default("verify"),
      code: z.string().trim().regex(/^\d{6}$/, "Verification code must be 6 digits."),
    })
    .strict(),
  z
    .object({
      action: z.literal("resend"),
    })
    .strict(),
]);

export async function POST(request: Request) {
  const requestId = getSafeRequestId(request.headers);
  try {
    if (!checkOriginIfPresent(request)) {
      await recordAuthEvent({ kind: "login_access_denied", requestId, method: "totp", reason: "origin_rejected" });
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }

    const ipAllowed = await rateLimit(request, 15, 60);
    if (!ipAllowed) {
      return NextResponse.json(
        { error: "Too many verification attempts. Please wait a minute." },
        { status: 429 }
      );
    }

    const cookieStore = await cookies();
    const challengeCookie = cookieStore.get(ADMIN_2FA_COOKIE_NAME)?.value;
    const challenge = await verifyAdmin2faChallengeToken(challengeCookie);

    if (!challenge) {
      await recordAuthEvent({ kind: "login_access_denied", requestId, method: "totp", reason: "challenge_expired" });
      return NextResponse.json(
        { error: "Your Admin 2FA session expired. Please sign in again." },
        { status: 401 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const normalizedBody =
      rawBody && typeof rawBody === "object" && !("action" in rawBody)
        ? { action: "verify", ...rawBody }
        : rawBody;
    const parsed = verify2faSchema.safeParse(normalizedBody);

    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message || "Invalid verification payload.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const allowed = await checkRateLimit(`admin-2fa:${challenge.email}`);
    if (!allowed) {
      await recordAuthEvent({ kind: "login_rate_limited", requestId, method: "totp", reason: "challenge_attempt_limit" });
      return NextResponse.json(
        { error: "Too many Admin 2FA attempts. Please try again in 2 minutes." },
        { status: 429 }
      );
    }

    await connectDB();

    const user = await User.findById(challenge.sub).select("+twoFactorSecret");
    if (!user || user.isDeleted || !isAdminRole(user.role)) {
      await recordAuthEvent({ kind: "login_access_denied", requestId, method: "totp", reason: "administrator_unavailable" });
      return NextResponse.json(
        { error: "Administrator account is unavailable." },
        { status: 403 }
      );
    }

    if (user.isSuspended) {
      await recordAuthEvent({
        kind: "login_access_denied",
        requestId,
        method: "totp",
        reason: "account_suspended",
        actor: { userId: String(user._id), role: user.role, institutionId: user.institutionId },
      });
      return NextResponse.json(
        { error: "This administrator account has been suspended." },
        { status: 403 }
      );
    }

    if (parsed.data.action === "resend") {
      if (challenge.method === "totp") {
        return NextResponse.json(
          { error: "Open your Authenticator app for the current 6-digit code." },
          { status: 400 }
        );
      }
      return await issueAdmin2faChallengeResponse(user, request);
    }

    const check = await verifyAdmin2faCode({
      user: {
        email: user.email,
        twoFactorEnabled: Boolean(user.twoFactorEnabled),
        twoFactorSecret: user.twoFactorSecret,
      },
      method: challenge.method,
      code: parsed.data.code,
    });

    if (!check.valid) {
      await recordAuthEvent({
        kind: "login_invalid_credentials",
        requestId,
        method: "totp",
        reason: "invalid_second_factor",
        actor: { userId: String(user._id), role: user.role, institutionId: user.institutionId },
      });
      return NextResponse.json(
        { error: check.error || "Invalid verification code." },
        { status: 401 }
      );
    }

    await resetRateLimit(`admin-2fa:${challenge.email}`);

    const userId = String(user._id);
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });

    const accessToken = await signAccessToken({
      id: userId,
      email: user.email,
      role: user.role,
      institutionId: user.institutionId,
    });
    const refreshToken = await generateRefreshToken(userId);

    await writeSystemLog({
      level: "info",
      category: "auth",
      action: "ADMIN_LOGIN_VERIFIED",
      message: `System Administrator ${user.email} signed in via ${challenge.method.toUpperCase()} 2FA.`,
      actorId: userId,
      actorRole: user.role,
      actorEmail: user.email,
      institutionId: user.institutionId || "INST-001",
      requestId,
      metadata: { method: challenge.method },
    });

    const response = NextResponse.json({
      user: {
        id: userId,
        email: user.email,
        role: user.role,
        mustChangePassword: Boolean(user.mustChangePassword),
      },
    });

    const secureCookie = shouldUseSecureCookies(request);
    response.cookies.set("access_token", accessToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60,
      path: "/",
    });
    response.cookies.set("refresh_token", refreshToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60,
      path: "/",
    });
    response.cookies.set(ADMIN_2FA_COOKIE_NAME, "", {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      maxAge: 0,
      expires: new Date(0),
      path: "/",
    });

    return response;
  } catch (error) {
    await logApiException(error, { route: "/api/v1/auth/admin-verify-2fa", method: "POST", requestId, statusCode: isDatabaseUnavailableError(error) ? 503 : 500 });
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Database service temporarily unavailable. Please try again shortly." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error during 2FA verification." },
      { status: 500 }
    );
  }
}
