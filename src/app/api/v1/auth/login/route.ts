import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { User } from "@/lib/models";
import { signAccessToken, generateRefreshToken } from "@/lib/app-tokens";
import { isAdminRole, shouldUseSecureCookies } from "@/lib/token-verify";
import { issueAdmin2faChallengeResponse } from "@/lib/admin-auth";
import { checkOriginIfPresent, checkRateLimit, rateLimit, resetRateLimit } from "@/lib/auth-security";
import { evaluateUserTerminationOnLogin } from "@/lib/utils/account-termination";
import { withRouteLatency } from "@/lib/latency";
import { recordAuthEvent } from "@/lib/auth-event-logger";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

const loginSchema = z
  .object({
    email: z.string().trim().email("Invalid email address"),
    password: z.string().min(1, "Password is required"),
  })
  .strict();

export const POST = withRouteLatency("/api/v1/auth/login", "POST", async (request: Request) => {
  const requestId = getSafeRequestId(request.headers);
  try {
    if (!checkOriginIfPresent(request)) {
      await recordAuthEvent({ kind: "login_access_denied", requestId, method: "password", reason: "origin_rejected" });
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }
    const ipAllowed = await rateLimit(request, 20, 60);
    if (!ipAllowed) {
      await recordAuthEvent({ kind: "login_rate_limited", requestId, method: "password", reason: "network_limit" });
      return NextResponse.json(
        { error: "Too many login attempts from this network. Please try again shortly." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || "Invalid login credentials";
      return NextResponse.json({ error: firstError }, { status: 400 });
    }

    const { email, password } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    // Enforce 2-minute / 5-attempt rate limit prior to password verification
    const allowed = await checkRateLimit(normalizedEmail);
    if (!allowed) {
      await recordAuthEvent({ kind: "login_rate_limited", requestId, method: "password", reason: "account_limit" });
      return NextResponse.json(
        { error: "Too many login attempts. Please try again after 2 minutes." },
        { status: 429 }
      );
    }

    await connectDB();

    const user = await User.findOne({ email: normalizedEmail }).select(
      "+password +twoFactorSecret"
    );
    if (!user || !user.password) {
      await recordAuthEvent({ kind: "login_invalid_credentials", requestId, method: "password" });
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    if (user.isSuspended) {
      await recordAuthEvent({
        kind: "login_access_denied",
        requestId,
        method: "password",
        reason: "account_suspended",
        actor: { userId: String(user._id), role: user.role, institutionId: user.institutionId },
      });
      return NextResponse.json(
        {
          error:
            "This account has been suspended by System Administration. Please contact your administrator.",
        },
        { status: 403 }
      );
    }

    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      await recordAuthEvent({ kind: "login_invalid_credentials", requestId, method: "password" });
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    // Reset rate limit after valid primary credentials
    await resetRateLimit(normalizedEmail);

    const terminationCheck = await evaluateUserTerminationOnLogin(user);
    if (terminationCheck.expiredAndPurged) {
      await recordAuthEvent({
        kind: "login_access_denied",
        requestId,
        method: "password",
        reason: "account_termination",
        actor: { userId: String(user._id), role: user.role, institutionId: user.institutionId },
      });
      return NextResponse.json(
        {
          error:
            "This account has been permanently deleted after its 7-day termination notice period.",
        },
        { status: 403 }
      );
    }

    if (isAdminRole(user.role)) {
      return await issueAdmin2faChallengeResponse(user, request);
    }

    const userId = String(user._id);
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });

    const accessToken = await signAccessToken({
      id: userId,
      email: user.email,
      role: user.role,
      institutionId: user.institutionId,
    });
    const refreshToken = await generateRefreshToken(userId);

    await recordAuthEvent({
      kind: "login_succeeded",
      requestId,
      method: "password",
      actor: { userId, role: user.role, institutionId: user.institutionId },
    });

    const response = NextResponse.json({
      user: {
        id: userId,
        email: user.email,
        role: user.role,
        mustChangePassword: Boolean(user.mustChangePassword),
        terminationPending: terminationCheck.terminationPending,
      },
    });

    const secureCookie = shouldUseSecureCookies(request);
    const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days (604,800 seconds)

    response.cookies.set("access_token", accessToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      maxAge: SESSION_MAX_AGE,
      path: "/",
    });

    response.cookies.set("refresh_token", refreshToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60,
      path: "/",
    });

    return response;
  } catch (error) {
    await logApiException(error, { route: "/api/v1/auth/login", method: "POST", requestId, statusCode: isDatabaseUnavailableError(error) ? 503 : 500 });
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Service temporarily unavailable due to a database connection issue. Please try again shortly." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error during login" },
      { status: 500 }
    );
  }
});
