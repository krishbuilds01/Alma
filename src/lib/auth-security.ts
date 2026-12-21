import { randomBytes, timingSafeEqual } from "node:crypto";
import { connectDB } from "@/lib/db";
import { AuthRateLimit } from "@/lib/models";
import { getEffectiveRequestOrigins } from "@/lib/token-verify";
import { checkRedisRateLimit, resetRedisRateLimit } from "@/lib/redis";
import {
  AUTH_RATE_LIMIT_MAX_ATTEMPTS,
  AUTH_RATE_LIMIT_WINDOW_SECONDS,
} from "@/lib/config";

const mutating = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function csrfToken() {
  return randomBytes(32).toString("base64url");
}

export function checkRequest(request: Request) {
  if (!mutating.has(request.method)) return true;
  return checkOrigin(request) && checkCsrf(request);
}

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

export function checkOriginIfPresent(request: Request): boolean {
  if (!mutating.has(request.method)) return true;
  const source = request.headers.get("origin") || request.headers.get("referer");
  if (!source) {
    return true;
  }
  return checkOrigin(request);
}

function checkCsrf(request: Request) {
  const cookie = request.headers.get("cookie")?.match(/(?:^|;\s*)csrf_token=([^;]+)/)?.[1];
  const header = request.headers.get("x-csrf-token");
  if (!cookie || !header) return false;
  const cookieBuf = Buffer.from(cookie);
  const headerBuf = Buffer.from(header);
  if (cookieBuf.byteLength !== headerBuf.byteLength) return false;
  return timingSafeEqual(cookieBuf, headerBuf);
}

export async function checkRateLimit(
  key: string,
  limit = AUTH_RATE_LIMIT_MAX_ATTEMPTS,
  windowSeconds = AUTH_RATE_LIMIT_WINDOW_SECONDS
): Promise<boolean> {
  const redisResult = await checkRedisRateLimit(key, limit, windowSeconds);
  if (redisResult !== null) {
    return redisResult;
  }

  await connectDB();
  const normalizedKey = key.toLowerCase().trim();
  const now = new Date();
  const nextResetAt = new Date(now.getTime() + windowSeconds * 1000);

  const resetDoc = await AuthRateLimit.findOneAndUpdate(
    { key: normalizedKey, resetAt: { $lte: now } },
    { $set: { attempts: 1, resetAt: nextResetAt } },
    { returnDocument: "after" }
  );
  if (resetDoc) {
    return true;
  }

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
    const retried = await AuthRateLimit.findOneAndUpdate(
      { key: normalizedKey },
      { $inc: { attempts: 1 } },
      { returnDocument: "after" }
    );
    return (retried?.attempts ?? 1) <= limit;
  }
}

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
