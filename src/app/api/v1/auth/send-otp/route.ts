import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { AuthEmailOtp, User } from "@/lib/models";
import { checkOriginIfPresent, checkRateLimit, rateLimit } from "@/lib/auth-security";
import { storeRedisOtp } from "@/lib/redis";
import { DEFAULT_INSTITUTION_NAME, REDIS_OTP_TTL_SECONDS } from "@/lib/config";
import { buildAlmaEmailHtml, buildEmailUrl, escapeHtml, sendAlmaEmail } from "@/lib/email";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

const sendOtpSchema = z
  .object({
    email: z.string().trim().email("Invalid email address"),
    purpose: z.enum(["register", "login", "reset-password"]).optional().default("register"),
  })
  .strict();

export async function POST(request: Request) {
  const requestId = getSafeRequestId(request.headers);
  try {
    if (!checkOriginIfPresent(request)) {
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }
    const ipAllowed = await rateLimit(request, 15, 60);
    if (!ipAllowed) {
      return NextResponse.json(
        { error: "Too many OTP requests from this network. Please wait a moment." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = sendOtpSchema.safeParse(body);

    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || "Invalid email address";
      return NextResponse.json({ error: firstError }, { status: 400 });
    }

    const { email, purpose } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    // Rate limit OTP requests per email
    const allowed = await checkRateLimit(`otp:${normalizedEmail}`);
    if (!allowed) {
      return NextResponse.json(
        { error: "Too many OTP requests. Please wait a moment before trying again." },
        { status: 429 }
      );
    }

    await connectDB();

    // For login or reset-password, avoid sending emails to unregistered addresses without leaking account existence
    if (purpose === "login" || purpose === "reset-password") {
      const existingUser = await User.findOne({ email: normalizedEmail }).select("_id").lean();
      if (!existingUser) {
        return NextResponse.json({
          message: "If an account exists for this email, a verification code has been sent.",
        });
      }
    }

    // Generate cryptographically secure 6-digit OTP code
    const otp = randomInt(100000, 1000000).toString();

    // 1. Store in Upstash Redis with configured TTL
    const storedInRedis = await storeRedisOtp(
      normalizedEmail,
      otp,
      purpose,
      REDIS_OTP_TTL_SECONDS
    );

    // 2. Fall back to MongoDB AuthEmailOtp if Redis unavailable
    if (!storedInRedis) {
      const expiresAt = new Date(Date.now() + REDIS_OTP_TTL_SECONDS * 1000);
      await AuthEmailOtp.deleteMany({ email: normalizedEmail, purpose });
      await AuthEmailOtp.create({
        email: normalizedEmail,
        purpose,
        otp,
        expiresAt,
        attempts: 0,
      });
    }

    // Determine email messaging based on purpose
    const expiryMinutes = Math.round(REDIS_OTP_TTL_SECONDS / 60);
    let subject = "Your Alma verification code";
    let heading = "Verify your email address";
    let introCopy = `Use the one-time verification code below to complete your ${DEFAULT_INSTITUTION_NAME} Alma registration.`;
    let footnoteCopy = "If you did not request this code, you can safely ignore this email.";
    let ctaLabel = "Continue Registration";
    let ctaPath = "/register";

    if (purpose === "login") {
      subject = "Your Alma sign-in code";
      heading = "Your single-use sign-in code";
      introCopy = "Enter the code below to sign in to your Alma mentorship portal account.";
      footnoteCopy = "If you did not request this sign-in code, please secure your email account.";
      ctaLabel = "Open Alma Sign-In";
      ctaPath = "/login";
    } else if (purpose === "reset-password") {
      subject = "Your Alma password reset code";
      heading = "Reset your password";
      introCopy = "Use the verification code below to reset the password for your Alma account.";
      footnoteCopy = "If you did not request a password reset, you can safely ignore this message.";
      ctaLabel = "Continue to Alma";
      ctaPath = "/login";
    }

    const portalTargetUrl = buildEmailUrl(ctaPath);
    const bodyText = `${introCopy}\n\nYour code: ${otp}\nIt expires in ${expiryMinutes} minutes.\n\n${ctaLabel}: ${portalTargetUrl}\n\n${footnoteCopy}`;
    const bodyHtml = buildAlmaEmailHtml({
      previewText: `Your Alma code is ${otp}. Expires in ${expiryMinutes} minutes.`,
      institutionName: DEFAULT_INSTITUTION_NAME,
      ctaLabel,
      ctaPath,
      ctaVariant: "dark",
      bodyHtml: `
        <h2 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 700; color: #1c1917;">${escapeHtml(heading)}</h2>
        <p style="font-size: 15px; margin: 0 0 20px 0; color: #334155;">${escapeHtml(introCopy)}</p>
        <div style="background-color: #fff7ed; border: 1px solid #fed7aa; border-radius: 12px; padding: 18px 20px; text-align: center; margin: 20px 0;">
          <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.12em; color: #c2410c;">One-Time Verification Code</p>
          <p style="margin: 0; font-size: 32px; font-weight: 800; letter-spacing: 0.22em; color: #1c1917; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;">${escapeHtml(otp)}</p>
          <p style="margin: 8px 0 0 0; font-size: 12px; color: #64748b;">Expires in ${expiryMinutes} minutes</p>
        </div>
        <p style="font-size: 13px; color: #64748b; margin: 0 0 4px 0;">${escapeHtml(footnoteCopy)}</p>
      `,
    });

    // Send email using Resend
    const sendResult = await sendAlmaEmail({
      to: normalizedEmail,
      subject,
      text: bodyText,
      html: bodyHtml,
    });

    if (sendResult.skipped) {
      console.warn("RESEND_API_KEY is not defined. Email dispatch skipped.");
    } else if (sendResult.error) {
      await logApiException(
        new Error("Email provider rejected verification delivery."),
        { route: "/api/v1/auth/send-otp", method: "POST", requestId }
      );
      return NextResponse.json(
        { error: "Failed to dispatch verification email. Please try again." },
        { status: 500 }
      );
    }

    if (process.env.NODE_ENV !== "production") {
      console.log(`[ALMA AUTH] ${purpose.toUpperCase()} OTP dispatched in dev mode for ${normalizedEmail}: ${otp}`);
    }

    return NextResponse.json({
      message: "Verification code sent to your email",
    });
  } catch (error) {
    await logApiException(error, { route: "/api/v1/auth/send-otp", method: "POST", requestId, statusCode: isDatabaseUnavailableError(error) ? 503 : 500 });
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Service temporarily unavailable due to a database connection issue. Please try again shortly." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error while sending verification code" },
      { status: 500 }
    );
  }
}
