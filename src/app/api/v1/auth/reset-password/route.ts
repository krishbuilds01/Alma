import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { User, AuthEmailOtp, AuthRefreshToken } from "@/lib/models";
import { checkOriginIfPresent, checkRateLimit, rateLimit, resetRateLimit } from "@/lib/auth-security";
import { verifyRedisOtp } from "@/lib/redis";

export const runtime = "nodejs";

const resetPasswordSchema = z
  .object({
    email: z.string().trim().email("Invalid email address"),
    otp: z.string().trim().length(6, "Verification code must be exactly 6 digits"),
    newPassword: z.string().min(8, "New password must be at least 8 characters long"),
  })
  .strict();

export async function POST(request: Request) {
  try {
    if (!checkOriginIfPresent(request)) {
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }
    const ipAllowed = await rateLimit(request, 15, 60);
    if (!ipAllowed) {
      return NextResponse.json(
        { error: "Too many reset attempts. Please try again shortly." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = resetPasswordSchema.safeParse(body);

    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || "Invalid payload provided";
      return NextResponse.json({ error: firstError }, { status: 400 });
    }

    const { email, otp, newPassword } = parsed.data;
    const normalizedEmail = email.toLowerCase().trim();

    // Rate limit reset attempts
    const allowed = await checkRateLimit(`reset-pass:${normalizedEmail}`);
    if (!allowed) {
      return NextResponse.json(
        { error: "Too many reset attempts. Please try again after 2 minutes." },
        { status: 429 }
      );
    }

    await connectDB();

    // Verify user exists without exposing email existence selectively
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return NextResponse.json(
        { error: "Invalid email or verification code." },
        { status: 400 }
      );
    }

    if (user.isSuspended) {
      return NextResponse.json(
        { error: "This account is suspended. Please contact System Administration." },
        { status: 403 }
      );
    }

    // 1. Verify against Upstash Redis
    const redisCheck = await verifyRedisOtp(normalizedEmail, otp, "reset-password");

    if (!redisCheck.valid) {
      if (redisCheck.reason === "too_many_attempts") {
        return NextResponse.json(
          { error: "Too many failed attempts. Please request a new code." },
          { status: 400 }
        );
      }

      if (redisCheck.reason === "invalid") {
        return NextResponse.json(
          { error: "Invalid verification code. Please check and try again." },
          { status: 400 }
        );
      }

      // 2. Fall back to MongoDB scoped to reset-password purpose if not in Redis
      const otpRecord = await AuthEmailOtp.findOne({ email: normalizedEmail, purpose: "reset-password" });
      if (!otpRecord) {
        return NextResponse.json(
          { error: "No active verification code found. Please request a new code." },
          { status: 400 }
        );
      }

      if (new Date() > otpRecord.expiresAt) {
        await AuthEmailOtp.deleteOne({ _id: otpRecord._id });
        return NextResponse.json(
          { error: "Verification code has expired. Please request a new code." },
          { status: 400 }
        );
      }

      if (otpRecord.attempts >= 5) {
        await AuthEmailOtp.deleteOne({ _id: otpRecord._id });
        return NextResponse.json(
          { error: "Too many failed attempts. Please request a new code." },
          { status: 400 }
        );
      }

      if (otpRecord.otp !== otp) {
        otpRecord.attempts += 1;
        await otpRecord.save();
        return NextResponse.json(
          { error: "Invalid verification code. Please check and try again." },
          { status: 400 }
        );
      }

      // Consumed from MongoDB
      await AuthEmailOtp.deleteMany({ email: normalizedEmail, purpose: "reset-password" });
    }

    // Hash new password securely and revoke all active refresh token families
    const hashedPassword = await bcrypt.hash(newPassword, 12);
    user.password = hashedPassword;
    user.mustChangePassword = false;
    await user.save();

    await AuthRefreshToken.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    // Reset rate limits
    await resetRateLimit(`reset-pass:${normalizedEmail}`);

    return NextResponse.json({
      success: true,
      message: "Your password has been successfully reset. You can now sign in with your new password.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Service temporarily unavailable due to a database connection issue. Please try again shortly." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error while resetting password" },
      { status: 500 }
    );
  }
}
