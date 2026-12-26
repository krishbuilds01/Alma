import { randomBytes, timingSafeEqual } from "node:crypto";
import { connectDB } from "@/lib/db";
import { AuthRateLimit } from "@/lib/models";
import { verifyAccess, getUserById } from "@/lib/app-tokens";
import { getEffectiveRequestOrigins } from "@/lib/token-verify";
import { checkRedisRateLimit, resetRedisRateLimit } from "@/lib/redis";
import {
  AUTH_RATE_LIMIT_MAX_ATTEMPTS,
  AUTH_RATE_LIMIT_WINDOW_SECONDS,
} from "@/lib/config";

/** HTTP methods that require CSRF and origin validation. */
const mutating = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Generates a cryptographically secure random CSRF token (base64url-encoded). */
export function csrfToken() {
  return randomBytes(32).toString("base64url");
}

/** Validates that a mutating request passes both origin and CSRF checks. */
export function checkRequest(request: Request) {
  if (!mutating.has(request.method)) return true;
  return checkOrigin(request) && checkCsrf(request);
}

/** Validates the request origin against AUTH_TRUSTED_ORIGINS, APP_URL, and effective request host origins. */
export function checkOrigin(request: Request) {
  const rawOrigins = process.env.AUTH_TRUSTED_ORIGINS ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");
  const allowed = new Set(
    rawOrigins
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean)
      .map((origin) => {
        try {
          return new URL(origin).origin;
        } catch {
          return origin;
        }
      })
  );

  for (const envUrl of [process.env.APP_URL || process.env.BETTER_AUTH_URL, process.env.PRODUCTION_APP_URL]) {
    if (!envUrl) continue;
    try {
      allowed.add(new URL(envUrl).origin);
    } catch {
      // Ignore malformed origin URLs
    }
  }

  for (const effectiveOrigin of getEffectiveRequestOrigins(request)) {
    allowed.add(effectiveOrigin);
  }

  const source = request.headers.get("origin") || request.headers.get("referer");
  if (!source) return false;
  try {
    const sourceOrigin = new URL(source).origin;
    if (!allowed.has(sourceOrigin)) return false;
  } catch {
    return false;
  }
  return true;
}

/**
 * Non-breaking CSRF origin guard for mutating REST endpoints:
 * validates trusted Origin/Referer whenever supplied by browsers,
 * while permitting same-origin requests and explicit Bearer-token API clients.
 */
export function checkOriginIfPresent(request: Request): boolean {
  if (!mutating.has(request.method)) return true;
  const source = request.headers.get("origin") || request.headers.get("referer");
  if (!source) {
    // Allow non-browser API clients without Origin header; browser mutating fetches send Origin
    return true;
  }
  return checkOrigin(request);
}

/** Performs timing-safe CSRF double-submit cookie verification. */
function checkCsrf(request: Request) {
  const cookie = request.headers.get("cookie")?.match(/(?:^|;\s*)csrf_token=([^;]+)/)?.[1];
  const header = request.headers.get("x-csrf-token");
  if (!cookie || !header) return false;
  const cookieBuf = Buffer.from(cookie);
  const headerBuf = Buffer.from(header);
  if (cookieBuf.byteLength !== headerBuf.byteLength) return false;
  return timingSafeEqual(cookieBuf, headerBuf);
}

/** Extracts and verifies the current active user from the access_token cookie. */
export async function currentUser(request: Request) {
  const token = request.headers.get("cookie")?.match(/(?:^|;\s*)access_token=([^;]+)/)?.[1];
  const payload = token && (await verifyAccess(token));
  if (typeof payload?.sub !== "string") return null;
  const user = await getUserById(payload.sub);
  if (
    !user ||
    (user as { isDeleted?: boolean }).isDeleted === true ||
    (user as { isSuspended?: boolean }).isSuspended === true ||
    (user as { terminationStatus?: string }).terminationStatus === "pending_termination"
  ) {
    return null;
  }
  return { user };
}

/** Enforces CSRF validation, authentication, and role-based access control in a single call. */
export async function requireRole(request: Request, roles: string[]) {
  if (!checkRequest(request)) return { error: "CSRF or origin validation failed", status: 403 as const };
  const session = await currentUser(request);
  if (!session) return { error: "Authentication required", status: 401 as const };
  const role = (session.user as typeof session.user & { role?: string }).role || "student";
  if (!roles.includes(role)) return { error: "Forbidden", status: 403 as const };
  return { session, role };
}

/**
 * High-speed rate limiter using Upstash Redis in-memory counters with automatic
 * fail-safe fallback to MongoDB AuthRateLimit collection.
 */
export async function checkRateLimit(
  key: string,
  limit = AUTH_RATE_LIMIT_MAX_ATTEMPTS,
  windowSeconds = AUTH_RATE_LIMIT_WINDOW_SECONDS
): Promise<boolean> {
  // 1. Attempt Upstash Redis atomic INCR + EXPIRE (< 1ms)
  const redisResult = await checkRedisRateLimit(key, limit, windowSeconds);
  if (redisResult !== null) {
    return redisResult;
  }

  // 2. Fail-safe atomic fallback to MongoDB AuthRateLimit collection
  await connectDB();
  const normalizedKey = key.toLowerCase().trim();
  const now = new Date();
  const nextResetAt = new Date(now.getTime() + windowSeconds * 1000);

  // Atomically reset an expired bucket if one exists
  const resetDoc = await AuthRateLimit.findOneAndUpdate(
    { key: normalizedKey, resetAt: { $lte: now } },
    { $set: { attempts: 1, resetAt: nextResetAt } },
    { returnDocument: "after" }
  );
  if (resetDoc) {
    return true;
  }

  // Atomically increment active bucket or upsert new bucket
  try {
    const updated = await AuthRateLimit.findOneAndUpdate(
      { key: normalizedKey },
      {
        $inc: { attempts: 1 },
        $setOnInsert: { resetAt: nextResetAt },
      },
      { upsert: true, returnDocument: "after" }
    );
    return (updated?.attempts ?? 1) <= limit;
  } catch {
    // Handle concurrent first-insert E11000 by retrying atomic increment
    const retried = await AuthRateLimit.findOneAndUpdate(
      { key: normalizedKey },
      { $inc: { attempts: 1 } },
      { returnDocument: "after" }
    );
    return (retried?.attempts ?? 1) <= limit;
  }
}

/**
 * Reset rate limit bucket on successful authentication.
 * Clears both Redis and MongoDB buckets.
 */
export async function resetRateLimit(key: string): Promise<void> {
  const normalizedKey = key.toLowerCase().trim();
  await resetRedisRateLimit(normalizedKey);

  try {
    await connectDB();
    await AuthRateLimit.deleteOne({ key: normalizedKey });
  } catch (err) {
    console.warn("[RateLimit] MongoDB resetRateLimit fallback error:", err);
  }
}

/**
 * IP/Path rate limiter compatibility helper.
 */
export async function rateLimit(
  request: Request,
  limit = 10,
  windowSeconds = 60
) {
  const realIp = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  const lastForwarded = forwarded
    ? forwarded
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .pop()
    : undefined;
  const ip = realIp || lastForwarded || "unknown";
  const key = `${new URL(request.url).pathname}:${ip}`;
  return checkRateLimit(key, limit, windowSeconds);
}
