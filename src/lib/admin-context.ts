import { randomInt } from "node:crypto";
import { cookies } from "next/headers";
import mongoose from "mongoose";
import { connectDB, isDatabaseUnavailableError } from "@/lib/db";
import { User } from "@/lib/models/User";
import { verifyAccess } from "@/lib/app-tokens";
import { isAdminRole } from "@/lib/token-verify";

export type AdminActionErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "DB_UNAVAILABLE"
  | "INTERNAL";

export function classifyAdminError(error: unknown): AdminActionErrorCode {
  if (isDatabaseUnavailableError(error)) {
    return "DB_UNAVAILABLE";
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.startsWith("Unauthorized:") || msg.includes("User record not found")) {
    return "UNAUTHORIZED";
  }
  if (msg.startsWith("Forbidden:")) {
    return "FORBIDDEN";
  }
  return "INTERNAL";
}

/**
 * Authenticates the current caller strictly as a Platform System Administrator.
 * Alumni officers, mentors, and students are never permitted here.
 */
export async function getAdminContext() {
  const cookieStore = await cookies();
  const token = cookieStore.get("access_token")?.value;
  if (!token) {
    throw new Error("Unauthorized: No session token found.");
  }

  const payload = await verifyAccess(token);
  if (!payload || !payload.sub || !mongoose.Types.ObjectId.isValid(payload.sub)) {
    throw new Error("Unauthorized: Invalid session.");
  }

  await connectDB();
  const user = await User.findById(payload.sub).lean();
  if (!user || user.isDeleted === true) {
    throw new Error("User record not found.");
  }

  if (user.isSuspended === true) {
    throw new Error("Forbidden: This administrator account is suspended.");
  }

  if (!isAdminRole(user.role)) {
    throw new Error("Forbidden: Access restricted to System Administrators.");
  }

  return {
    adminId: String(user._id),
    adminName: user.name || "Platform Administrator",
    adminEmail: user.email,
    role: user.role,
    institutionId: user.institutionId || "INST-001",
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
  };
}

const UPPER_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER_CHARS = "abcdefghijkmnopqrstuvwxyz";
const DIGIT_CHARS = "23456789";
const SYMBOL_CHARS = "!@#$%&*?";
const ALL_CHARS = UPPER_CHARS + LOWER_CHARS + DIGIT_CHARS + SYMBOL_CHARS;

/**
 * Generates a cryptographically random 14-character temporary password
 * containing uppercase, lowercase, digits, and safe special symbols.
 */
export function generateStrongTemporaryPassword(length = 14): string {
  const safeLength = Math.max(12, length);
  const chars: string[] = [
    UPPER_CHARS[randomInt(UPPER_CHARS.length)],
    LOWER_CHARS[randomInt(LOWER_CHARS.length)],
    DIGIT_CHARS[randomInt(DIGIT_CHARS.length)],
    SYMBOL_CHARS[randomInt(SYMBOL_CHARS.length)],
  ];

  while (chars.length < safeLength) {
    chars.push(ALL_CHARS[randomInt(ALL_CHARS.length)]);
  }

  // Fisher-Yates unbiased shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join("");
}

/**
 * Enforces baseline password complexity for admin and forced-rotation officer passwords.
 */
export function validatePasswordStrength(password: string): string | null {
  if (!password || password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (!/[A-Z]/.test(password)) {
    return "Password must contain at least one uppercase letter.";
  }
  if (!/[a-z]/.test(password)) {
    return "Password must contain at least one lowercase letter.";
  }
  if (!/[0-9]/.test(password)) {
    return "Password must contain at least one number.";
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return "Password must contain at least one special character (e.g. !@#$%).";
  }
  return null;
}
