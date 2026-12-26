import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { connectDB, db } from "@/lib/db";
import { User, AuthRefreshToken } from "@/lib/models";
import {
  verifyAccessToken,
  clearResponseAuthCookies,
  shouldUseSecureCookies,
  ADMIN_2FA_COOKIE_NAME,
  type VerifiedTokenPayload,
} from "./token-verify";

export {
  verifyAccessToken,
  clearResponseAuthCookies,
  shouldUseSecureCookies,
  ADMIN_2FA_COOKIE_NAME,
  type VerifiedTokenPayload,
};

export interface Admin2faChallengePayload {
  sub: string;
  email: string;
  role: string;
  method: "totp" | "email_otp";
}

/**
 * Signs a short-lived (5-minute) challenge token used between Admin primary
 * authentication and mandatory second-factor verification.
 */
export async function signAdmin2faChallengeToken(payload: {
  id: string;
  email: string;
  role: string;
  method: "totp" | "email_otp";
}): Promise<string> {
  return new SignJWT({
    email: payload.email,
    role: payload.role,
    method: payload.method,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.id)
    .setIssuer(process.env.APP_URL || process.env.BETTER_AUTH_URL || "alma-network")
    .setAudience("admin-2fa-challenge")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key());
}

/**
 * Verifies the short-lived Admin 2FA challenge cookie token.
 */
export async function verifyAdmin2faChallengeToken(
  token: string | undefined | null
): Promise<Admin2faChallengePayload | null> {
  if (!token || typeof token !== "string" || token.trim() === "") {
    return null;
  }
  try {
    const { payload } = await jwtVerify(token, key(), {
      issuer: process.env.APP_URL || process.env.BETTER_AUTH_URL || "alma-network",
      audience: "admin-2fa-challenge",
    });
    if (
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.role !== "string" ||
      (payload.method !== "totp" && payload.method !== "email_otp")
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      email: payload.email,
      role: payload.role,
      method: payload.method,
    };
  } catch {
    return null;
  }
}

const key = () => {
  const secret = process.env.AUTH_SECRET || process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET must be configured in production.");
    }
    return new TextEncoder().encode("default_development_secret_change_me");
  }
  return new TextEncoder().encode(secret);
};
const accessSeconds = 7 * 24 * 60 * 60; // 7 days (604,800 seconds)
const refreshSeconds = 30 * 24 * 60 * 60; // 30 days
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Sign a 7-day JWT access token for persistent user session.
 */
export async function signAccessToken(user: {
  id: string;
  email?: string;
  role?: string;
  institutionId?: string;
}) {
  return new SignJWT({
    role: user.role ?? "",
    email: user.email,
    ...(user.institutionId ? { institutionId: user.institutionId } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuer(process.env.APP_URL || process.env.BETTER_AUTH_URL || "alma-network")
    .setAudience("alumni-api")
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key());
}

/**
 * Generate a 30-day refresh token stored in MongoDB under a token family.
 */
export async function generateRefreshToken(userId: string, family?: string): Promise<string> {
  await connectDB();
  const tokenFamily = family || randomBytes(24).toString("base64url");
  const plainToken = randomBytes(48).toString("base64url");
  await AuthRefreshToken.create({
    tokenHash: digest(plainToken),
    family: tokenFamily,
    userId,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + refreshSeconds * 1000),
    revokedAt: null,
  });
  return plainToken;
}

/**
 * Rotate a refresh token: revokes old token, handles replay detection, and issues new tokens.
 */
export async function rotateRefreshToken(token: string) {
  await connectDB();
  const tokenHash = digest(token);
  const now = new Date();

  // Atomically claim and revoke the active refresh token (single-use rotation)
  const record = await AuthRefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { revokedAt: now } },
    { returnDocument: "before" }
  );

  if (!record) {
    // Replay-attack detection: if a revoked token was presented, revoke its entire family
    const existing = await AuthRefreshToken.findOne({ tokenHash }).select("family revokedAt").lean();
    if (existing?.revokedAt) {
      await AuthRefreshToken.updateMany(
        { family: existing.family },
        { $set: { revokedAt: now } }
      );
    }
    return null;
  }

  // Verify user still exists and is active BEFORE issuing a replacement refresh token
  const user = await User.findById(record.userId);
  const terminationExpired =
    user?.terminationStatus === "pending_termination" &&
    Boolean(user.terminationScheduledFor) &&
    new Date(user.terminationScheduledFor as Date).getTime() <= now.getTime();
  if (!user || user.isDeleted || user.isSuspended || terminationExpired) {
    await AuthRefreshToken.updateMany(
      { family: record.family },
      { $set: { revokedAt: now } }
    );
    return null;
  }

  // Issue next token in the same family
  const nextPlainToken = randomBytes(48).toString("base64url");
  await AuthRefreshToken.create({
    tokenHash: digest(nextPlainToken),
    family: record.family,
    userId: record.userId,
    createdAt: now,
    expiresAt: new Date(Date.now() + refreshSeconds * 1000),
    revokedAt: null,
  });

  const newAccessToken = await signAccessToken({
    id: String(user._id),
    email: user.email,
    role: user.role,
    institutionId: user.institutionId,
  });

  return {
    user,
    newAccessToken,
    newRefreshToken: nextPlainToken,
    userId: String(record.userId),
  };
}

export async function issueTokens(user: { id: string; role?: string; institutionId?: string; email?: string }) {
  const access = await signAccessToken({
    id: user.id,
    email: user.email,
    role: user.role,
    institutionId: user.institutionId,
  });
  const refresh = await generateRefreshToken(user.id);
  return { access, refresh };
}

export async function rotateRefresh(token: string) {
  const result = await rotateRefreshToken(token);
  if (!result) return null;
  return { access: result.newAccessToken, refresh: result.newRefreshToken, userId: result.userId };
}

export async function revokeRefresh(token: string) {
  await connectDB();
  const tokenHash = digest(token);
  const record = await AuthRefreshToken.findOne({ tokenHash });
  if (record) {
    await AuthRefreshToken.updateMany({ family: record.family }, { $set: { revokedAt: new Date() } });
  }
}

export async function verifyAccess(token: string) {
  return verifyAccessToken(token);
}

export function authCookies(access: string, refresh: string, request?: Request) {
  const secure = shouldUseSecureCookies(request) ? "; Secure" : "";
  return [
    `access_token=${access}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${accessSeconds}${secure}`,
    `refresh_token=${refresh}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${refreshSeconds}${secure}`,
  ];
}

export function clearAuthCookies(request?: Request) {
  const secure = shouldUseSecureCookies(request);
  const secureSuffix = secure ? "; Secure" : "";
  const list = [
    `access_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureSuffix}`,
    `refresh_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureSuffix}`,
    `${ADMIN_2FA_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureSuffix}`,
    `csrf_token=; Path=/; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureSuffix}`,
    `better-auth.session_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureSuffix}`,
    `better-auth.session_data=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureSuffix}`,
    `better-auth.two_factor=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureSuffix}`,
  ];
  if (process.env.NODE_ENV === "production" || secure) {
    list.push(
      `__Secure-better-auth.session_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure`,
      `__Secure-better-auth.session_data=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure`,
      `__Secure-better-auth.two_factor=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure`
    );
  }
  return list;
}

export async function getUserById(id: string) {
  if (!id || typeof id !== "string") return null;
  await connectDB();
  if (ObjectId.isValid(id)) {
    return User.findById(id);
  }
  return db.collection("user").findOne({ _id: id, isDeleted: { $ne: true } } as never);
}

/**
 * Extracts and verifies the authenticated user payload from a Request
 * via Next.js HttpOnly cookies, raw Cookie header, or Bearer token.
 */
export async function extractAuthenticatedUser(
  request: Request
): Promise<VerifiedTokenPayload | null> {
  let token: string | undefined;

  try {
    const cookieStore = await cookies();
    token = cookieStore.get("access_token")?.value;
  } catch {
    const cookieHeader = request.headers.get("cookie") || "";
    token = cookieHeader.match(/(?:^|;\s*)access_token=([^;]+)/)?.[1];
  }

  if (!token) {
    const authHeader = request.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.slice(7).trim();
    }
  }

  if (!token) return null;

  const payload = await verifyAccess(token);
  if (!payload || typeof payload.sub !== "string") return null;
  return payload;
}

export interface AuthenticatedDbUser {
  userId: string;
  role: string;
  institutionId: string;
  isVerified: boolean;
  verificationStatus: string;
  user: Record<string, unknown>;
}

/**
 * Verifies the incoming request's access_token AND validates the live MongoDB User
 * record (!isDeleted, authoritative role & institutionId).
 * Throws database connectivity errors so routes preserve 503 fault tolerance.
 */
export async function requireAuthenticatedDbUser(
  request: Request
): Promise<AuthenticatedDbUser | null> {
  const payload = await extractAuthenticatedUser(request);
  if (!payload || typeof payload.sub !== "string") {
    return null;
  }

  const dbUser = await getUserById(payload.sub);
  if (!dbUser) {
    return null;
  }

  const plainUser =
    typeof (dbUser as { toObject?: () => Record<string, unknown> }).toObject === "function"
      ? (dbUser as { toObject: () => Record<string, unknown> }).toObject()
      : (dbUser as unknown as Record<string, unknown>);

  if (
    plainUser.isDeleted === true ||
    plainUser.isSuspended === true ||
    plainUser.terminationStatus === "pending_termination"
  ) {
    return null;
  }

  return {
    userId: String(plainUser._id),
    role: String(plainUser.role || ""),
    institutionId: String(plainUser.institutionId || "INST-001"),
    isVerified: Boolean(plainUser.isVerified),
    verificationStatus: String(plainUser.verificationStatus || "pending"),
    user: plainUser,
  };
}
