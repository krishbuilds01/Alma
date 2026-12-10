import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { verifySync } from "otplib";
import { AuthEmailOtp } from "@/lib/models";
import { writeSystemLog } from "@/lib/models/SystemLog";
import { signAdmin2faChallengeToken } from "@/lib/app-tokens";
import {
  ADMIN_2FA_COOKIE_NAME,
  shouldUseSecureCookies,
} from "@/lib/token-verify";
import { storeRedisOtp, verifyRedisOtp } from "@/lib/redis";
import { buildAlmaEmailHtml, escapeHtml, sendAlmaEmail } from "@/lib/email";
import { DEFAULT_INSTITUTION_NAME } from "@/lib/config";

const ADMIN_2FA_TTL_SECONDS = 300; // 5 minutes
const ADMIN_2FA_OTP_PURPOSE = "admin-2fa";

/**
 * Initiates mandatory second-factor verification for an Administrator login.
 * Uses enrolled TOTP authenticator verification when enabled, or dispatches a
 * single-use 6-digit security code via Resend as fallback 2FA.
 */
export async function issueAdmin2faChallengeResponse(
  user: {
    _id: unknown;
    email: string;
    role: string;
    twoFactorEnabled?: boolean;
    twoFactorSecret?: string;
    institutionId?: string;
  },
  request: Request
): Promise<NextResponse> {
  const userId = String(user._id);
  const normalizedEmail = user.email.toLowerCase().trim();
  const hasTotp = Boolean(user.twoFactorEnabled && user.twoFactorSecret);
  const method: "totp" | "email_otp" = hasTotp ? "totp" : "email_otp";

  let devCodeNotice: string | undefined;

  if (method === "email_otp") {
    const otp = randomInt(100000, 1000000).toString();
    const storedInRedis = await storeRedisOtp(
      normalizedEmail,
      otp,
      ADMIN_2FA_OTP_PURPOSE,
      ADMIN_2FA_TTL_SECONDS
    );

    if (!storedInRedis) {
      const expiresAt = new Date(Date.now() + ADMIN_2FA_TTL_SECONDS * 1000);
      await AuthEmailOtp.deleteMany({
        email: normalizedEmail,
        purpose: ADMIN_2FA_OTP_PURPOSE,
      });
      await AuthEmailOtp.create({
        email: normalizedEmail,
        purpose: ADMIN_2FA_OTP_PURPOSE,
        otp,
        expiresAt,
        attempts: 0,
      });
    }

    const html = buildAlmaEmailHtml({
      previewText: `Your Alma System Admin verification code is ${otp}.`,
      institutionName: DEFAULT_INSTITUTION_NAME,
      ctaLabel: "Open Admin Sign-In",
      ctaPath: "/login",
      ctaVariant: "dark",
      bodyHtml: `
        <h2 style="margin:0 0 12px 0;font-size:20px;font-weight:700;color:#1c1917;">Administrator Security Verification</h2>
        <p style="font-size:15px;margin:0 0 18px 0;color:#334155;">Enter the 6-digit verification code below to finish signing in to the Alma System Administration Portal.</p>
        <div style="background-color:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:18px 20px;text-align:center;margin:20px 0;">
          <p style="margin:0 0 6px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.12em;color:#c2410c;">Admin 2FA Code</p>
          <p style="margin:0;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#1c1917;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">${escapeHtml(otp)}</p>
          <p style="margin:8px 0 0 0;font-size:12px;color:#64748b;">Expires in 5 minutes</p>
        </div>
        <p style="font-size:13px;color:#64748b;margin:0;">If you did not attempt to sign in as an Administrator, rotate your password immediately.</p>
      `,
    });

    const emailRes = await sendAlmaEmail({
      to: normalizedEmail,
      subject: "Your Alma Admin 2FA verification code",
      text: `Your Alma Administrator 2FA code is ${otp}. It expires in 5 minutes.`,
      html,
    });

    if (process.env.NODE_ENV !== "production") {
      console.log(`[ALMA ADMIN 2FA] Code for ${normalizedEmail}: ${otp}`);
      if (emailRes.skipped || emailRes.error) {
        devCodeNotice =
          "Resend email delivery was skipped or sandbox-restricted in local development; check server console for the 6-digit code.";
      }
    } else if (emailRes.error) {
      await writeSystemLog({
        level: "error",
        category: "integration",
        action: "ADMIN_2FA_EMAIL_FAILED",
        message: `Failed to deliver Admin 2FA code to ${normalizedEmail}.`,
        actorId: userId,
        actorRole: user.role,
        actorEmail: normalizedEmail,
        institutionId: user.institutionId || "INST-001",
      });
      return NextResponse.json(
        {
          error:
            "Unable to deliver Administrator 2FA email right now. Configure TOTP Authenticator or check Resend delivery.",
        },
        { status: 503 }
      );
    }
  }

  const challengeToken = await signAdmin2faChallengeToken({
    id: userId,
    email: normalizedEmail,
    role: user.role,
    method,
  });

  const response = NextResponse.json({
    requiresAdmin2fa: true,
    method,
    email: normalizedEmail,
    ...(devCodeNotice ? { devNotice: devCodeNotice } : {}),
  });

  response.cookies.set(ADMIN_2FA_COOKIE_NAME, challengeToken, {
    httpOnly: true,
    secure: shouldUseSecureCookies(request),
    sameSite: "lax",
    maxAge: ADMIN_2FA_TTL_SECONDS,
    path: "/",
  });

  return response;
}

/**
 * Verifies either an enrolled TOTP authenticator token or an Email 2FA OTP code.
 */
export async function verifyAdmin2faCode(input: {
  user: {
    email: string;
    twoFactorEnabled?: boolean;
    twoFactorSecret?: string;
  };
  method: "totp" | "email_otp";
  code: string;
}): Promise<{ valid: boolean; error?: string }> {
  const cleanCode = input.code.trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, error: "Please enter a valid 6-digit verification code." };
  }

  if (input.method === "totp") {
    if (!input.user.twoFactorEnabled || !input.user.twoFactorSecret) {
      return {
        valid: false,
        error: "Authenticator TOTP is not configured on this account.",
      };
    }
    const result = verifySync({
      secret: input.user.twoFactorSecret,
      token: cleanCode,
      epochTolerance: 30,
    });
    if (!result.valid) {
      return { valid: false, error: "Invalid or expired authenticator code." };
    }
    return { valid: true };
  }

  const normalizedEmail = input.user.email.toLowerCase().trim();
  const redisCheck = await verifyRedisOtp(
    normalizedEmail,
    cleanCode,
    ADMIN_2FA_OTP_PURPOSE
  );

  if (redisCheck.valid) {
    return { valid: true };
  }

  if (redisCheck.reason === "too_many_attempts") {
    return {
      valid: false,
      error: "Too many failed verification attempts. Please request a fresh code.",
    };
  }

  if (redisCheck.reason === "invalid") {
    return { valid: false, error: "Invalid verification code. Please try again." };
  }

  // MongoDB fallback if Redis is not configured
  const otpRecord = await AuthEmailOtp.findOne({
    email: normalizedEmail,
    purpose: ADMIN_2FA_OTP_PURPOSE,
  });
  if (!otpRecord) {
    return {
      valid: false,
      error: "No active verification code found. Please resend a new code.",
    };
  }
  if (new Date() > otpRecord.expiresAt) {
    await AuthEmailOtp.deleteOne({ _id: otpRecord._id });
    return {
      valid: false,
      error: "Verification code expired. Please request a new code.",
    };
  }
  if (otpRecord.attempts >= 5) {
    await AuthEmailOtp.deleteOne({ _id: otpRecord._id });
    return {
      valid: false,
      error: "Too many failed attempts. Please request a fresh code.",
    };
  }
  if (otpRecord.otp !== cleanCode) {
    otpRecord.attempts += 1;
    await otpRecord.save();
    return { valid: false, error: "Invalid verification code. Please try again." };
  }

  await AuthEmailOtp.deleteMany({
    email: normalizedEmail,
    purpose: ADMIN_2FA_OTP_PURPOSE,
  });

  return { valid: true };
}
