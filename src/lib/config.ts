import fs from "fs";
import path from "path";
import { z } from "zod";
import {
  DEFAULT_INSTITUTION_DOMAIN,
  DEFAULT_INSTITUTION_NAME,
  DEFAULT_LOCAL_APP_URL,
  DEFAULT_PRODUCTION_APP_URL,
  EMAIL_LOGO_PATH,
} from "./constants";

/**
 * Ensures .env.local or .env variables are loaded if executing in standalone scripts or tests
 * before Next.js runtime automatically populates process.env.
 */
function loadEnvIfUnset() {
  if (!process.env.MONGODB_URI && typeof process !== "undefined" && process.cwd) {
    try {
      const candidates = [".env.local", ".env"];
      for (const file of candidates) {
        const envPath = path.resolve(/*turbopackIgnore: true*/ process.cwd(), file);
        if (fs.existsSync(envPath)) {
          const envContent = fs.readFileSync(envPath, "utf-8");
          for (const line of envContent.split("\n")) {
            const trimmed = line.trim();
            if (trimmed && !trimmed.startsWith("#")) {
              const idx = trimmed.indexOf("=");
              if (idx !== -1) {
                const key = trimmed.slice(0, idx).trim();
                let val = trimmed.slice(idx + 1).trim();
                if (
                  (val.startsWith('"') && val.endsWith('"')) ||
                  (val.startsWith("'") && val.endsWith("'"))
                ) {
                  val = val.slice(1, -1);
                }
                if (process.env[key] === undefined) {
                  process.env[key] = val;
                }
              }
            }
          }
        }
      }
    } catch {
      // Ignore file reading errors if executed in an environment without file access
    }
  }
}

loadEnvIfUnset();

/**
 * Strict threshold validator for integers > 0.
 * Fails if absent from environment or fails type parsing (e.g. non-numeric, negative, float).
 */
const thresholdValidator = z.preprocess((val) => {
  if (val === undefined || val === null || val === "") {
    return undefined;
  }
  const num = Number(val);
  return Number.isNaN(num) || !Number.isInteger(num) || num <= 0 ? "INVALID_NUMBER" : num;
}, z
  .number()
  .int("Threshold must be an integer")
  .positive("Threshold must be a positive integer greater than 0"));

/**
 * Positive integer validator with fallback default for optional cache/rate limit intervals.
 */
const defaultPositiveIntValidator = (defaultValue: number) =>
  z.preprocess((val) => {
    if (val === undefined || val === null || val === "") {
      return defaultValue;
    }
    const num = Number(val);
    return Number.isNaN(num) || !Number.isInteger(num) || num <= 0 ? defaultValue : num;
  }, z.number().int().positive());

export const configSchema = z
  .object({
    MAX_MENTEES_PER_MENTOR: thresholdValidator,
    MAX_MENTORS_PER_STUDENT: thresholdValidator,
    MAX_PENDING_REQUESTS_PER_STUDENT: thresholdValidator,
    MONGODB_URI: z.string().min(1, "MONGODB_URI is required").optional().default(process.env.MONGODB_URI || ""),
    BETTER_AUTH_SECRET: z.string().optional().default(process.env.BETTER_AUTH_SECRET || "default_development_secret_change_me"),
    BETTER_AUTH_URL: z.string().optional().default(process.env.BETTER_AUTH_URL || DEFAULT_LOCAL_APP_URL),
    PRODUCTION_APP_URL: z.string().optional().default(process.env.PRODUCTION_APP_URL || ""),
    AUTH_TRUSTED_ORIGINS: z.string().optional().default(process.env.AUTH_TRUSTED_ORIGINS || DEFAULT_LOCAL_APP_URL),
    // Upstash Redis & Time Intervals
    UPSTASH_REDIS_REST_URL: z.string().optional().default(process.env.UPSTASH_REDIS_REST_URL || ""),
    UPSTASH_REDIS_REST_TOKEN: z.string().optional().default(process.env.UPSTASH_REDIS_REST_TOKEN || ""),
    REDIS_OTP_TTL_SECONDS: defaultPositiveIntValidator(600),
    AUTH_RATE_LIMIT_WINDOW_SECONDS: defaultPositiveIntValidator(120),
    AUTH_RATE_LIMIT_MAX_ATTEMPTS: defaultPositiveIntValidator(5),
    REDIS_MENTORS_CACHE_TTL_SECONDS: defaultPositiveIntValidator(600),
    REDIS_OFFICER_DASHBOARD_CACHE_TTL_SECONDS: defaultPositiveIntValidator(180),
    REDIS_STUDENT_ANALYTICS_CACHE_TTL_SECONDS: defaultPositiveIntValidator(900),
    // Mentor Request Distributed Lock (Redis Concurrency Guard)
    REDIS_MENTOR_LOCK_TTL_SECONDS: defaultPositiveIntValidator(2),
    REDIS_MENTOR_LOCK_RETRY_COUNT: defaultPositiveIntValidator(3),
    REDIS_MENTOR_LOCK_RETRY_DELAY_MS: defaultPositiveIntValidator(150),
  })
  .strict();

export type AppConfig = z.infer<typeof configSchema>;

/**
 * Validates configuration thresholds and environment parameters.
 * Throws a fatal initialization error if thresholds are missing or invalid.
 */
export function validateConfig(): AppConfig {
  const rawInput = {
    MAX_MENTEES_PER_MENTOR: process.env.MAX_MENTEES_PER_MENTOR,
    MAX_MENTORS_PER_STUDENT: process.env.MAX_MENTORS_PER_STUDENT,
    MAX_PENDING_REQUESTS_PER_STUDENT: process.env.MAX_PENDING_REQUESTS_PER_STUDENT,
    MONGODB_URI: process.env.MONGODB_URI,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    PRODUCTION_APP_URL: process.env.PRODUCTION_APP_URL,
    AUTH_TRUSTED_ORIGINS: process.env.AUTH_TRUSTED_ORIGINS,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    REDIS_OTP_TTL_SECONDS: process.env.REDIS_OTP_TTL_SECONDS,
    AUTH_RATE_LIMIT_WINDOW_SECONDS: process.env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
    AUTH_RATE_LIMIT_MAX_ATTEMPTS: process.env.AUTH_RATE_LIMIT_MAX_ATTEMPTS,
    REDIS_MENTORS_CACHE_TTL_SECONDS: process.env.REDIS_MENTORS_CACHE_TTL_SECONDS,
    REDIS_OFFICER_DASHBOARD_CACHE_TTL_SECONDS: process.env.REDIS_OFFICER_DASHBOARD_CACHE_TTL_SECONDS,
    REDIS_STUDENT_ANALYTICS_CACHE_TTL_SECONDS: process.env.REDIS_STUDENT_ANALYTICS_CACHE_TTL_SECONDS,
    REDIS_MENTOR_LOCK_TTL_SECONDS: process.env.REDIS_MENTOR_LOCK_TTL_SECONDS,
    REDIS_MENTOR_LOCK_RETRY_COUNT: process.env.REDIS_MENTOR_LOCK_RETRY_COUNT,
    REDIS_MENTOR_LOCK_RETRY_DELAY_MS: process.env.REDIS_MENTOR_LOCK_RETRY_DELAY_MS,
  };

  const result = configSchema.safeParse(rawInput);

  if (!result.success) {
    const errorMessages = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");

    const fatalMessage =
      `\n=======================================================\n` +
      `[CONFIG FATAL ERROR] Invalid or missing system thresholds in environment:\n` +
      `${errorMessages}\n` +
      `Server initialization aborted. Please check your .env configuration.\n` +
      `=======================================================\n`;

    console.error(fatalMessage);
    throw new Error(fatalMessage);
  }

  return result.data;
}

export const config: AppConfig = validateConfig();

export const {
  MAX_MENTEES_PER_MENTOR,
  MAX_MENTORS_PER_STUDENT,
  MAX_PENDING_REQUESTS_PER_STUDENT,
  UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN,
  REDIS_OTP_TTL_SECONDS,
  AUTH_RATE_LIMIT_WINDOW_SECONDS,
  AUTH_RATE_LIMIT_MAX_ATTEMPTS,
  REDIS_MENTORS_CACHE_TTL_SECONDS,
  REDIS_OFFICER_DASHBOARD_CACHE_TTL_SECONDS,
  REDIS_STUDENT_ANALYTICS_CACHE_TTL_SECONDS,
  REDIS_MENTOR_LOCK_TTL_SECONDS,
  REDIS_MENTOR_LOCK_RETRY_COUNT,
  REDIS_MENTOR_LOCK_RETRY_DELAY_MS,
} = config;

function normalizeHttpUrl(raw?: string): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * Returns true when a URL targets localhost or a local loopback host.
 */
export function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const { hostname } = new URL(rawUrl);
    const host = hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".localhost")
    );
  } catch {
    return false;
  }
}

/**
 * Resolves the application base URL: uses PRODUCTION_APP_URL in production
 * when configured, otherwise falls back to localhost in local development.
 */
export function getAppBaseUrl(): string {
  const prodUrl = normalizeHttpUrl(process.env.PRODUCTION_APP_URL);
  const authUrl = normalizeHttpUrl(process.env.BETTER_AUTH_URL);
  if (process.env.NODE_ENV === "production") {
    return prodUrl || authUrl || DEFAULT_PRODUCTION_APP_URL;
  }
  return authUrl || prodUrl || DEFAULT_LOCAL_APP_URL;
}

/**
 * Resolves the public base URL used inside emails (logo assets, buttons, links).
 * Guarantees email URLs NEVER point to localhost/loopback addresses.
 */
export function getEmailBaseUrl(): string {
  const candidates = [
    process.env.PRODUCTION_APP_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.APP_URL,
    process.env.BETTER_AUTH_URL,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeHttpUrl(candidate);
    if (normalized && !isLocalhostUrl(normalized)) {
      return normalized;
    }
  }
  return DEFAULT_PRODUCTION_APP_URL;
}

/**
 * Builds an absolute, non-localhost URL for email links and hosted email images.
 */
export function buildEmailUrl(pathOrUrl = "/"): string {
  const baseUrl = getEmailBaseUrl();
  const trimmed = pathOrUrl.trim();
  if (!trimmed || trimmed === "/") {
    return baseUrl;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const suffix = `${parsed.pathname}${parsed.search}${parsed.hash}`.replace(/^\/+/, "");
      return suffix ? `${baseUrl}/${suffix}` : baseUrl;
    } catch {
      return baseUrl;
    }
  }
  const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${baseUrl}${normalizedPath}`;
}

export {
  DEFAULT_INSTITUTION_DOMAIN,
  DEFAULT_INSTITUTION_NAME,
  DEFAULT_LOCAL_APP_URL,
  DEFAULT_PRODUCTION_APP_URL,
  EMAIL_LOGO_PATH,
};

export default config;
