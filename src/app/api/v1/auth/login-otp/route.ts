import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { User, AuthEmailOtp } from "@/lib/models";
import { signAccessToken, generateRefreshToken } from "@/lib/app-tokens";
import { isAdminRole, shouldUseSecureCookies } from "@/lib/token-verify";
import { checkOriginIfPresent, checkRateLimit, rateLimit, resetRateLimit } from "@/lib/auth-security";
import { verifyRedisOtp } from "@/lib/redis";
import { evaluateUserTerminationOnLogin } from "@/lib/utils/account-termination";
import { recordAuthEvent } from "@/lib/auth-event-logger";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

const loginOtpSchema = z
  .object({
    email: z.string().trim().email("Invalid email address"),
    otp: z.string().trim().length(6, "Verification code must be exactly 6 digits"),
  })
  .strict();

export async function POST(request: Request) {
  const requestId = getSafeRequestId(request.headers);
  try {
    if (!checkOriginIfPresent(request)) {
      await recordAuthEvent({ kind: "login_access_denied", requestId, method: "email_otp", reason: "origin_rejected" });
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }
    const ipAllowed = await rateLimit(request, 20, 60);
    if (!ipAllowed) {
      await recordAuthEvent({ kind: "login_rate_limited", requestId, method: "email_otp", reason: "network_limit" });
      return NextResponse.json(
        { error: "Too many sign-in attempts. Please try again shortly." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = loginOtpSchema.safeParse(body);

    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || "Invalid credentials provided";
      return NextResponse.json({ error: firstError }, { status: 400 });
    }

    const { email, otp } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    // Rate limit login attempts
    const allowed = await checkRateLimit(`login-otp:${normalizedEmail}`);
    if (!allowed) {
      await recordAuthEvent({ kind: "login_rate_limited", requestId, method: "email_otp", reason: "account_limit" });
      return NextResponse.json(
        { error: "Too many sign-in attempts. Please try again after 2 minutes." },
        { status: 429 }
      );
    }

    await connectDB();

    // Verify user account exists
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      await recordAuthEvent({ kind: "login_invalid_credentials", requestId, method: "email_otp" });
      return NextResponse.json(
        { error: "Invalid verification code or account." },
        { status: 401 }
      );
    }

    if (user.isSuspended) {
      await recordAuthEvent({
        kind: "login_access_denied",
        requestId,
        method: "email_otp",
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

    if (isAdminRole(user.role)) {
      await recordAuthEvent({
        kind: "login_access_denied",
        requestId,
        method: "email_otp",
        reason: "administrator_passwordless_login_disabled",
        actor: { userId: String(user._id), role: user.role, institutionId: user.institutionId },
      });
      return NextResponse.json(
        {
          error:
            "Passwordless OTP sign-in is disabled for System Administrators. Please sign in with your password and complete two-factor verification.",
        },
        { status: 403 }
      );
    }

    // 1. Verify against Upstash Redis
    const redisCheck = await verifyRedisOtp(normalizedEmail, otp, "login");

    if (!redisCheck.valid) {
      if (redisCheck.reason === "too_many_attempts") {
        await recordAuthEvent({ kind: "login_rate_limited", requestId, method: "email_otp", reason: "otp_attempt_limit" });
        return NextResponse.json(
          { error: "Too many failed attempts. Please request a new code." },
          { status: 400 }
        );
      }

      if (redisCheck.reason === "invalid") {
        await recordAuthEvent({ kind: "login_invalid_credentials", requestId, method: "email_otp", reason: "invalid_otp" });
        return NextResponse.json(
          { error: "Invalid verification code. Please check and try again." },
          { status: 400 }
        );
      }

      // 2. Fall back to MongoDB scoped to login purpose if not in Redis
      const otpRecord = await AuthEmailOtp.findOne({ email: normalizedEmail, purpose: "login" });
      if (!otpRecord) {
        await recordAuthEvent({ kind: "login_invalid_credentials", requestId, method: "email_otp", reason: "otp_missing" });
        return NextResponse.json(
          { error: "No active verification code found. Please request a new code." },
          { status: 400 }
        );
      }

      if (new Date() > otpRecord.expiresAt) {
        await AuthEmailOtp.deleteOne({ _id: otpRecord._id });
        await recordAuthEvent({ kind: "login_invalid_credentials", requestId, method: "email_otp", reason: "otp_expired" });
        return NextResponse.json(
          { error: "Verification code has expired. Please request a new code." },
          { status: 400 }
        );
      }

      if (otpRecord.attempts >= 5) {
        await AuthEmailOtp.deleteOne({ _id: otpRecord._id });
        await recordAuthEvent({ kind: "login_rate_limited", requestId, method: "email_otp", reason: "otp_attempt_limit" });
        return NextResponse.json(
          { error: "Too many failed attempts. Please request a new code." },
          { status: 400 }
        );
      }

      if (otpRecord.otp !== otp) {
        otpRecord.attempts += 1;
        await otpRecord.save();
        await recordAuthEvent({ kind: "login_invalid_credentials", requestId, method: "email_otp", reason: "invalid_otp" });
        return NextResponse.json(
          { error: "Invalid verification code. Please check and try again." },
          { status: 400 }
        );
      }

      // Consumed from MongoDB
      await AuthEmailOtp.deleteMany({ email: normalizedEmail, purpose: "login" });
    }

    // OTP is valid - clear rate limit
    await resetRateLimit(`login-otp:${normalizedEmail}`);

    const terminationCheck = await evaluateUserTerminationOnLogin(user);
    if (terminationCheck.expiredAndPurged) {
      await recordAuthEvent({
        kind: "login_access_denied",
        requestId,
        method: "email_otp",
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
      method: "email_otp",
      actor: { userId, role: user.role, institutionId: user.institutionId },
    });

    const response = NextResponse.json({
      success: true,
      message: "Signed in successfully",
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
    const REFRESH_MAX_AGE = 30 * 24 * 60 * 60; // 30 days

    response.cookies.set("access_token", accessToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE,
    });

    response.cookies.set("refresh_token", refreshToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      path: "/",
      maxAge: REFRESH_MAX_AGE,
    });

    return response;
  } catch (error) {
    await logApiException(error, { route: "/api/v1/auth/login-otp", method: "POST", requestId, statusCode: isDatabaseUnavailableError(error) ? 503 : 500 });
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Service temporarily unavailable due to a database connection issue. Please try again shortly." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error during OTP verification" },
      { status: 500 }
    );
  }
}
