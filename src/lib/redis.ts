import { Redis } from "@upstash/redis";
import {
  UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN,
  REDIS_OTP_TTL_SECONDS,
  AUTH_RATE_LIMIT_WINDOW_SECONDS,
  AUTH_RATE_LIMIT_MAX_ATTEMPTS,
  REDIS_MENTOR_LOCK_TTL_SECONDS,
  REDIS_MENTOR_LOCK_RETRY_COUNT,
  REDIS_MENTOR_LOCK_RETRY_DELAY_MS,
} from "@/lib/config";

// Maximum time in milliseconds to wait for any Upstash Redis HTTP round-trip (fail fast to local fallback)
const REDIS_NETWORK_TIMEOUT_MS = Number(process.env.REDIS_NETWORK_TIMEOUT_MS) || 1200;

// Circuit Breaker: if Redis fails consecutively, stop calling it for 5 minutes
const CIRCUIT_BREAKER_RESET_MS = 300_000;

interface MemoryCacheEntry {
  value: unknown;
  expiresAt: number;
}

interface GlobalRedisFallbackState {
  consecutiveFailures: number;
  circuitOpenUntil: number;
  memoryStore: Map<string, MemoryCacheEntry>;
  memoryRateLimits: Map<string, { count: number; resetAt: number }>;
  memoryLocks: Map<string, { token: string; expiresAt: number }>;
}

const globalForRedis = globalThis as typeof globalThis & {
  __almaRedisState?: GlobalRedisFallbackState;
};

const redisState: GlobalRedisFallbackState =
  globalForRedis.__almaRedisState ??
  (globalForRedis.__almaRedisState = {
    consecutiveFailures: 0,
    circuitOpenUntil: 0,
    memoryStore: new Map<string, MemoryCacheEntry>(),
    memoryRateLimits: new Map<string, { count: number; resetAt: number }>(),
    memoryLocks: new Map<string, { token: string; expiresAt: number }>(),
  });

function isCircuitOpen(): boolean {
  if (redisState.circuitOpenUntil === 0) return false;
  if (Date.now() > redisState.circuitOpenUntil) {
    // Half-open: allow a single test probe
    redisState.circuitOpenUntil = 0;
    return false;
  }
  return true;
}

function recordSuccess(): void {
  redisState.consecutiveFailures = 0;
  redisState.circuitOpenUntil = 0;
}

function recordFailure(err?: unknown): void {
  redisState.consecutiveFailures++;
  if (redisState.consecutiveFailures >= 2) {
    redisState.circuitOpenUntil = Date.now() + CIRCUIT_BREAKER_RESET_MS;
    const resetMinutes = Math.round(CIRCUIT_BREAKER_RESET_MS / 60_000);
    console.warn(
      `[Redis CircuitBreaker] Tripped open for ${resetMinutes} min due to consecutive failures. Using in-memory fallback.`,
      err ? `(${err instanceof Error ? err.message : String(err)})` : ""
    );
  }
}

/**
 * Executes a Redis promise with an absolute timeout to prevent DNS/network hangs.
 */
async function withTimeout<T>(promise: Promise<T>, timeoutMs = REDIS_NETWORK_TIMEOUT_MS): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`[Redis] Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([promise, timeoutPromise]);
    recordSuccess();
    return result;
  } catch (err) {
    recordFailure(err);
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// IN-MEMORY FALLBACK CACHE (Sub-millisecond local store when Redis is unavailable)
// ---------------------------------------------------------------------------

const memoryStore = redisState.memoryStore;
const memoryRateLimits = redisState.memoryRateLimits;
const memoryLocks = redisState.memoryLocks;

const MAX_MEMORY_MAP_ENTRIES = 2000;

function cleanExpiredMemoryStore() {
  const now = Date.now();
  for (const [key, entry] of memoryStore.entries()) {
    if (entry.expiresAt > 0 && entry.expiresAt <= now) {
      memoryStore.delete(key);
    }
  }
  while (memoryStore.size >= MAX_MEMORY_MAP_ENTRIES) {
    const oldest = memoryStore.keys().next().value;
    if (oldest === undefined) break;
    memoryStore.delete(oldest);
  }
}

function pruneExpiredLocks() {
  const now = Date.now();
  for (const [key, entry] of memoryLocks.entries()) {
    if (entry.expiresAt <= now) {
      memoryLocks.delete(key);
    }
  }
  while (memoryLocks.size >= MAX_MEMORY_MAP_ENTRIES) {
    const oldest = memoryLocks.keys().next().value;
    if (oldest === undefined) break;
    memoryLocks.delete(oldest);
  }
}

/**
 * Singleton Upstash Redis client.
 * Returns null if credentials are empty or improperly formatted.
 */
function createRedisClient(): Redis | null {
  const url = UPSTASH_REDIS_REST_URL?.trim();
  const token = UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!url || !token || !url.startsWith("http")) {
    return null;
  }

  try {
    return new Redis({
      url,
      token,
    });
  } catch (err) {
    console.warn("[Redis] Failed to initialize Upstash client:", err);
    return null;
  }
}

export const redis = createRedisClient();

/**
 * Checks if Upstash Redis client is configured and operational.
 */
export function isRedisAvailable(): boolean {
  return redis !== null && !isCircuitOpen();
}

/**
 * Safely fetches a cached JSON object.
 * Prefers distributed Redis when available to avoid cross-instance stale reads;
 * falls back to local in-memory cache only when Redis is unconfigured, circuit-open, or failing.
 */
export async function getCached<T>(key: string): Promise<T | null> {
  if (redis && !isCircuitOpen()) {
    try {
      const data = await withTimeout(redis.get<T>(key));
      return data !== null && data !== undefined ? data : null;
    } catch {
      // Fall back to local memory only on Redis error
    }
  }

  const memoryEntry = memoryStore.get(key);
  if (memoryEntry) {
    if (memoryEntry.expiresAt === 0 || memoryEntry.expiresAt > Date.now()) {
      return memoryEntry.value as T;
    }
    memoryStore.delete(key);
  }
  return null;
}

/**
 * Safely stores a JSON-serializable item in Redis with an optional TTL (in seconds).
 */
export async function setCached<T>(
  key: string,
  value: T,
  ttlSeconds?: number
): Promise<boolean> {
  const expiresAt = ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : 0;
  if (memoryStore.size >= MAX_MEMORY_MAP_ENTRIES) {
    cleanExpiredMemoryStore();
  }
  memoryStore.set(key, { value, expiresAt });

  if (!redis || isCircuitOpen()) {
    return true; // Stored safely in-memory
  }

  try {
    if (ttlSeconds && ttlSeconds > 0) {
      await withTimeout(redis.set(key, value, { ex: ttlSeconds }));
    } else {
      await withTimeout(redis.set(key, value));
    }
  } catch {
    // In-memory write already succeeded; circuit breaker tracks remote failures.
  }

  return true;
}

/**
 * Safely invalidates one or more cache keys.
 */
export async function invalidateCache(...keys: string[]): Promise<void> {
  for (const k of keys) {
    memoryStore.delete(k);
  }

  if (!redis || isCircuitOpen() || keys.length === 0) return;

  try {
    await withTimeout(Promise.all(keys.map((k) => redis.del(k))));
  } catch {
    // In-memory already deleted; remote failures are handled by circuit breaker.
  }
}

// ---------------------------------------------------------------------------
// EPHEMERAL OTP MANAGEMENT
// ---------------------------------------------------------------------------

export interface StoredOtpData {
  otp: string;
  attempts: number;
  createdAt: number;
}

export type OtpVerificationResult =
  | { valid: true }
  | {
      valid: false;
      reason: "expired" | "invalid" | "too_many_attempts" | "not_found";
      attemptsRemaining?: number;
    };

function getOtpKey(email: string, purpose = "register"): string {
  return `otp:${purpose}:${email.toLowerCase().trim()}`;
}

/**
 * Stores an ephemeral OTP in Upstash (or in-memory) with automated TTL expiration.
 */
export async function storeRedisOtp(
  email: string,
  otp: string,
  purpose = "register",
  ttlSeconds = REDIS_OTP_TTL_SECONDS
): Promise<boolean> {
  const key = getOtpKey(email, purpose);
  const payload: StoredOtpData = {
    otp: otp.trim(),
    attempts: 0,
    createdAt: Date.now(),
  };

  if (!redis || isCircuitOpen()) {
    memoryStore.delete(key);
    memoryStore.delete(`${key}:attempts`);
    memoryStore.delete(`${key}:used`);
    return false;
  }

  try {
    await withTimeout(
      Promise.all([
        redis.set(key, payload, { ex: ttlSeconds }),
        redis.del(`${key}:attempts`, `${key}:used`),
      ])
    );
    if (memoryStore.size >= MAX_MEMORY_MAP_ENTRIES) {
      cleanExpiredMemoryStore();
    }
    memoryStore.set(key, { value: payload, expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  } catch {
    memoryStore.delete(key);
    memoryStore.delete(`${key}:attempts`);
    memoryStore.delete(`${key}:used`);
    return false;
  }
}

/**
 * Verifies an ephemeral OTP against Redis (atomically guarding attempts and single use)
 * or in-memory fallback when Redis is unavailable.
 */
export async function verifyRedisOtp(
  email: string,
  otp: string,
  purpose = "register"
): Promise<OtpVerificationResult> {
  const key = getOtpKey(email, purpose);
  const attemptsKey = `${key}:attempts`;
  const usedKey = `${key}:used`;

  let data: StoredOtpData | null = null;
  let redisConsulted = false;
  let redisErrored = false;

  if (redis && !isCircuitOpen()) {
    redisConsulted = true;
    try {
      data = await withTimeout(redis.get<StoredOtpData>(key));
    } catch {
      redisErrored = true;
      data = null;
    }
  }

  let memoryExpiresAt = 0;
  if (!redisConsulted || redisErrored) {
    const memoryEntry = memoryStore.get(key);
    if (memoryEntry && (memoryEntry.expiresAt === 0 || memoryEntry.expiresAt > Date.now())) {
      data = memoryEntry.value as StoredOtpData;
      memoryExpiresAt = memoryEntry.expiresAt;
    }
  }

  if (!data || !data.otp) {
    return { valid: false, reason: "expired" };
  }

  if (data.otp !== otp.trim()) {
    let attempts = (data.attempts || 0) + 1;

    if (redis && !isCircuitOpen() && !redisErrored) {
      try {
        attempts = await withTimeout(
          redis.eval(RATE_LIMIT_LUA_SCRIPT, [attemptsKey], [String(REDIS_OTP_TTL_SECONDS)])
        ) as number;
      } catch {
        // Fall through using local count
      }
    }

    if (attempts >= 5) {
      memoryStore.delete(key);
      if (redis && !isCircuitOpen()) {
        try { await withTimeout(redis.del(key, attemptsKey)); } catch {}
      }
      return { valid: false, reason: "too_many_attempts" };
    }

    const updated = { ...data, attempts };
    const nextExpiresAt = memoryExpiresAt > Date.now() ? memoryExpiresAt : Date.now() + 300_000;
    memoryStore.set(key, { value: updated, expiresAt: nextExpiresAt });

    if (redis && !isCircuitOpen() && !redisErrored) {
      try {
        const remainingTtl = await withTimeout(redis.ttl(key));
        const ttl = remainingTtl > 0 ? remainingTtl : 60;
        await withTimeout(redis.set(key, updated, { ex: ttl }));
      } catch {}
    }

    return {
      valid: false,
      reason: "invalid",
      attemptsRemaining: Math.max(0, 5 - attempts),
    };
  }

  // Code matched! Claim single-use atomically if Redis is online
  if (redis && !isCircuitOpen() && !redisErrored) {
    try {
      const claimed = await withTimeout(redis.set(usedKey, "1", { nx: true, ex: 60 }));
      if (claimed !== "OK") {
        return { valid: false, reason: "expired" };
      }
      await withTimeout(redis.del(key, attemptsKey));
    } catch {
      // Best-effort cleanup
    }
  }

  memoryStore.delete(key);
  return { valid: true };
}

/**
 * Deletes an active OTP key.
 */
export async function deleteRedisOtp(
  email: string,
  purpose = "register"
): Promise<void> {
  const key = getOtpKey(email, purpose);
  memoryStore.delete(key);
  if (!redis || isCircuitOpen()) return;
  try {
    await withTimeout(redis.del(key, `${key}:attempts`, `${key}:used`));
  } catch {}
}

const RATE_LIMIT_LUA_SCRIPT = `
local current = redis.call("incr", KEYS[1])
if current == 1 or redis.call("ttl", KEYS[1]) == -1 then
  redis.call("expire", KEYS[1], tonumber(ARGV[1]))
end
return current
`;

// ---------------------------------------------------------------------------
// SUB-MILLISECOND RATE LIMITING
// ---------------------------------------------------------------------------

export async function checkRedisRateLimit(
  key: string,
  limit = AUTH_RATE_LIMIT_MAX_ATTEMPTS,
  windowSeconds = AUTH_RATE_LIMIT_WINDOW_SECONDS
): Promise<boolean | null> {
  const redisKey = `ratelimit:${key.toLowerCase().trim()}`;

  // When Redis is unconfigured or circuit-open, return null so durable MongoDB fallback handles it
  if (!redis || isCircuitOpen()) {
    return null;
  }

  try {
    const attempts = await withTimeout(
      redis.eval(RATE_LIMIT_LUA_SCRIPT, [redisKey], [String(Math.max(1, windowSeconds))])
    ) as number;
    return Number(attempts) <= limit;
  } catch {
    // Fall back to MongoDB rate limiting when Redis fails transiently
    return null;
  }
}

export async function resetRedisRateLimit(key: string): Promise<void> {
  const redisKey = `ratelimit:${key.toLowerCase().trim()}`;
  memoryRateLimits.delete(redisKey);
  if (!redis || isCircuitOpen()) return;
  try {
    await withTimeout(redis.del(redisKey));
  } catch {}
}

// ---------------------------------------------------------------------------
// DISTRIBUTED MENTOR LOCK
// ---------------------------------------------------------------------------

function getMentorLockKey(mentorId: string): string {
  return `lock:mentor:request:${mentorId.trim()}`;
}

const RELEASE_LOCK_LUA_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

export interface AcquireMentorLockOptions {
  ttlSeconds?: number;
  retryCount?: number;
  retryDelayMs?: number;
}

export async function acquireMentorLock(
  mentorId: string,
  requesterId: string,
  options: AcquireMentorLockOptions = {}
): Promise<string | null> {
  const lockKey = getMentorLockKey(mentorId);
  const lockToken = `${requesterId}:${Date.now()}:${Math.random().toString(36).substring(2, 9)}`;
  const ttlSeconds = options.ttlSeconds ?? REDIS_MENTOR_LOCK_TTL_SECONDS;
  const now = Date.now();

  // Single-node fallback ONLY when Redis is unconfigured or circuit-breaker is open
  if (!redis || isCircuitOpen()) {
    if (memoryLocks.size >= MAX_MEMORY_MAP_ENTRIES) {
      pruneExpiredLocks();
    }
    const activeLock = memoryLocks.get(lockKey);
    if (activeLock && activeLock.expiresAt > now) {
      return null;
    }
    memoryLocks.set(lockKey, { token: lockToken, expiresAt: now + ttlSeconds * 1000 });
    return lockToken;
  }

  const maxRetries = options.retryCount ?? REDIS_MENTOR_LOCK_RETRY_COUNT;
  const retryDelayMs = options.retryDelayMs ?? REDIS_MENTOR_LOCK_RETRY_DELAY_MS;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const acquired = await withTimeout(
        redis.set(lockKey, lockToken, {
          nx: true,
          ex: ttlSeconds,
        })
      );

      if (acquired === "OK") {
        return lockToken;
      }

      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    } catch {
      // Fail closed on Redis errors/timeouts when Redis is active so concurrent workers cannot both mutate capacity
      return null;
    }
  }

  return null;
}

export async function releaseMentorLock(
  mentorId: string,
  lockToken: string | null
): Promise<boolean> {
  if (!lockToken) return true;
  const lockKey = getMentorLockKey(mentorId);
  const activeLock = memoryLocks.get(lockKey);
  if (activeLock && activeLock.token === lockToken) {
    memoryLocks.delete(lockKey);
  }

  if (!redis || isCircuitOpen() || lockToken === "redis-bypass") {
    return true;
  }

  try {
    const result = await withTimeout(redis.eval(RELEASE_LOCK_LUA_SCRIPT, [lockKey], [lockToken]));
    return result === 1;
  } catch {
    return true;
  }
}
