import { jwtVerify, type JWTPayload } from "jose";
import { NextResponse, type NextRequest } from "next/server";

export interface VerifiedTokenPayload extends JWTPayload {
  sub: string;
  email?: string;
  role?: string;
  institutionId?: string;
}

const DEFAULT_SECRET = "default_development_secret_change_me";
const SAFE_HOST_PATTERN = /^(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(:\d+)?$/;

function getConfiguredTrustedHosts(): Set<string> {
  const hosts = new Set<string>();
  const rawOrigins = process.env.AUTH_TRUSTED_ORIGINS || "";
  for (const raw of rawOrigins.split(",")) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      hosts.add(new URL(trimmed).host.toLowerCase());
    } catch {
      hosts.add(trimmed.toLowerCase());
    }
  }
  for (const envUrl of [process.env.APP_URL || process.env.BETTER_AUTH_URL, process.env.PRODUCTION_APP_URL]) {
    if (!envUrl) continue;
    try {
      hosts.add(new URL(envUrl).host.toLowerCase());
    } catch {
      // Ignore malformed env URL
    }
  }
  return hosts;
}

function isTrustedForwardedHost(candidateHost: string, parsedUrlHost?: string): boolean {
  if (!SAFE_HOST_PATTERN.test(candidateHost)) return false;
  const normalized = candidateHost.toLowerCase();
  if (parsedUrlHost && normalized === parsedUrlHost.toLowerCase()) return true;
  const configured = getConfiguredTrustedHosts();
  if (configured.has(normalized)) return true;
  if (process.env.NODE_ENV !== "production" && !process.env.AUTH_TRUSTED_ORIGINS) {
    return (
      normalized.startsWith("localhost") ||
      normalized.startsWith("127.0.0.1") ||
      normalized.startsWith("[::1]")
    );
  }
  return false;
}

export function getEffectiveRequestOrigins(request: Request): string[] {
  const origins = new Set<string>();
  let requestProtocol = "http:";
  let parsedUrlHost: string | undefined;

  try {
    const parsedUrl = new URL(request.url);
    requestProtocol = parsedUrl.protocol;
    parsedUrlHost = parsedUrl.host;
    origins.add(parsedUrl.origin);
  } catch {
    // Ignore malformed request.url
  }

  const forwardedProtoRaw = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const effectiveProto =
    forwardedProtoRaw === "http" || forwardedProtoRaw === "https"
      ? `${forwardedProtoRaw}:`
      : requestProtocol;

  const hostHeader = request.headers.get("host")?.split(",")[0]?.trim();
  if (hostHeader && SAFE_HOST_PATTERN.test(hostHeader)) {
    origins.add(`${effectiveProto}//${hostHeader}`);
    origins.add(`${requestProtocol}//${hostHeader}`);
  }

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost && isTrustedForwardedHost(forwardedHost, parsedUrlHost)) {
    origins.add(`${effectiveProto}//${forwardedHost}`);
  }

  return Array.from(origins);
}

export function getEffectiveRequestOrigin(request: Request): string {
  const forwardedProtoRaw = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  let requestProtocol = "http:";
  let fallbackOrigin = "http://localhost:3000";
  let parsedUrlHost: string | undefined;

  try {
    const parsedUrl = new URL(request.url);
    requestProtocol = parsedUrl.protocol;
    parsedUrlHost = parsedUrl.host;
    fallbackOrigin = parsedUrl.origin;
  } catch {
    // Keep fallbackOrigin
  }

  const effectiveProto =
    forwardedProtoRaw === "http" || forwardedProtoRaw === "https"
      ? `${forwardedProtoRaw}:`
      : requestProtocol;

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost && isTrustedForwardedHost(forwardedHost, parsedUrlHost)) {
    return `${effectiveProto}//${forwardedHost}`;
  }

  const hostHeader = request.headers.get("host")?.split(",")[0]?.trim();
  if (hostHeader && SAFE_HOST_PATTERN.test(hostHeader)) {
    return `${effectiveProto}//${hostHeader}`;
  }

  return fallbackOrigin;
}

export function isSecureRequest(request?: Request): boolean {
  if (!request) {
    return (process.env.APP_URL || process.env.BETTER_AUTH_URL)?.startsWith("https://") ?? true;
  }

  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(request.url);
    if (parsedUrl.protocol === "https:") return true;
  } catch {
    // Ignore malformed request.url
  }

  const appUrl = process.env.APP_URL || process.env.BETTER_AUTH_URL;
  const incomingHost =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.split(",")[0]?.trim();

  if (appUrl?.startsWith("https://")) {
    try {
      const configuredHost = new URL(appUrl).host;
      if (incomingHost && incomingHost.toLowerCase() === configuredHost.toLowerCase()) {
        return true;
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }

  const isTrustedProxy =
    process.env.VERCEL === "1" ||
    Boolean(incomingHost && isTrustedForwardedHost(incomingHost, parsedUrl?.host));
  if (isTrustedProxy) {
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    if (forwardedProto === "https") return true;
    if (forwardedProto === "http") return false;
  }

  return false;
}

export function shouldUseSecureCookies(request?: Request): boolean {
  return process.env.NODE_ENV === "production" && isSecureRequest(request);
}

function getSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET || process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET must be configured in production.");
    }
    return new TextEncoder().encode(DEFAULT_SECRET);
  }
  return new TextEncoder().encode(secret);
}

interface TokenCacheItem {
  payload: VerifiedTokenPayload | null;
  expiresAt: number;
}

const verifiedTokenCache = new Map<string, TokenCacheItem>();

function getCachedTokenPayload(token: string): VerifiedTokenPayload | null | undefined {
  const item = verifiedTokenCache.get(token);
  if (!item) return undefined;
  if (Date.now() > item.expiresAt) {
    verifiedTokenCache.delete(token);
    return undefined;
  }
  return item.payload;
}

function setCachedTokenPayload(token: string, payload: VerifiedTokenPayload | null, ttlMs = 60_000): void {
  if (ttlMs <= 0) return;
  if (verifiedTokenCache.size >= 2000) {
    const now = Date.now();
    for (const [k, v] of verifiedTokenCache.entries()) {
      if (v.expiresAt <= now) verifiedTokenCache.delete(k);
    }
    while (verifiedTokenCache.size >= 2000) {
      const oldest = verifiedTokenCache.keys().next().value;
      if (oldest === undefined) break;
      verifiedTokenCache.delete(oldest);
    }
  }
  verifiedTokenCache.set(token, {
    payload,
    expiresAt: Date.now() + ttlMs,
  });
}

/**
 * Verifies a JWT access token using Web Crypto (jose) with sub-millisecond in-memory caching.
 * Safe to run in Edge Middleware, Server Components, and Node.js runtimes.
 * Returns the decoded payload if valid and unexpired; returns null otherwise.
 */
export async function verifyAccessToken(token: string | undefined | null): Promise<VerifiedTokenPayload | null> {
  if (!token || typeof token !== "string" || token.trim() === "") {
    return null;
  }

  const cached = getCachedTokenPayload(token);
  if (cached !== undefined) {
    return cached;
  }

  const key = getSecretKey();
  const configuredIssuer = process.env.APP_URL || process.env.BETTER_AUTH_URL || "alma-network";

  try {
    // Attempt standard verification with configured issuer and audience
    const { payload } = await jwtVerify(token, key, {
      issuer: configuredIssuer,
      audience: "alumni-api",
    });

    if (!payload || !payload.sub || typeof payload.sub !== "string") {
      setCachedTokenPayload(token, null, 10_000);
      return null;
    }

    const verified = payload as VerifiedTokenPayload;
    const expMs = typeof verified.exp === "number" ? Math.max(0, verified.exp * 1000 - Date.now()) : 60_000;
    setCachedTokenPayload(token, verified, Math.min(expMs, 60_000));
    return verified;
  } catch {
    // Reject tokens failing issuer, audience, expiration, or signature verification
    setCachedTokenPayload(token, null, 10_000);
    return null;
  }
}

export const ADMIN_2FA_COOKIE_NAME = "admin_2fa_challenge";

const AUTH_COOKIE_NAMES = [
  "access_token",
  "refresh_token",
  ADMIN_2FA_COOKIE_NAME,
  "better-auth.session_token",
  "better-auth.session_data",
  "better-auth.two_factor",
  "__Secure-better-auth.session_token",
  "__Secure-better-auth.session_data",
  "__Secure-better-auth.two_factor",
  "csrf_token",
] as const;

export function hasAnyAuthCookie(request: NextRequest | Request): boolean {
  if ("cookies" in request && typeof request.cookies?.get === "function") {
    return AUTH_COOKIE_NAMES.some((name) => Boolean(request.cookies.get(name)?.value));
  }
  const cookieHeader = request.headers.get("cookie") || "";
  if (!cookieHeader) return false;
  return AUTH_COOKIE_NAMES.some((name) =>
    cookieHeader.split(";").some((part) => {
      const [rawName, ...rest] = part.trim().split("=");
      return rawName === name && rest.join("=").length > 0;
    })
  );
}

/**
 * Purges all authentication session and CSRF cookies from an outgoing HTTP response.
 * Sets maxAge=0 and expires in the past with path=/ to ensure the browser discards them.
 */
export function clearResponseAuthCookies(response: NextResponse, request?: Request): void {
  const secure = shouldUseSecureCookies(request);
  const clearHttpOnlyOptions = {
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
  };

  response.cookies.set("access_token", "", clearHttpOnlyOptions);
  response.cookies.set("refresh_token", "", clearHttpOnlyOptions);
  response.cookies.set(ADMIN_2FA_COOKIE_NAME, "", clearHttpOnlyOptions);
  response.cookies.set("better-auth.session_token", "", clearHttpOnlyOptions);
  response.cookies.set("better-auth.session_data", "", clearHttpOnlyOptions);
  response.cookies.set("better-auth.two_factor", "", clearHttpOnlyOptions);
  response.cookies.set("csrf_token", "", {
    path: "/",
    maxAge: 0,
    expires: new Date(0),
    httpOnly: false,
    sameSite: "lax" as const,
    secure,
  });

  // Always emit __Secure- prefixed deletions in production or when connection/host supports Secure cookies
  let isLocalhost = false;
  if (request) {
    try {
      isLocalhost = new URL(getEffectiveRequestOrigin(request)).hostname === "localhost";
    } catch {
      isLocalhost = false;
    }
  }

  if (process.env.NODE_ENV === "production" || secure || isSecureRequest(request) || isLocalhost) {
    const clearSecureOptions = {
      ...clearHttpOnlyOptions,
      secure: true,
    };
    response.cookies.set("__Secure-better-auth.session_token", "", clearSecureOptions);
    response.cookies.set("__Secure-better-auth.session_data", "", clearSecureOptions);
    response.cookies.set("__Secure-better-auth.two_factor", "", clearSecureOptions);
  }
}

/**
 * Creates a redirect to /login and forcibly clears all authentication cookies.
 * This completely breaks infinite redirect loops (login <-> dashboard) caused by corrupt/expired cookies.
 */
export function redirectToLoginWithCleanCookies(
  request: NextRequest,
  callbackPath?: string
): NextResponse {
  const redirectUrl = new URL("/login", getEffectiveRequestOrigin(request));
  if (callbackPath && callbackPath !== "/" && callbackPath !== "/dashboard") {
    redirectUrl.searchParams.set("callbackUrl", callbackPath);
  }

  const response = NextResponse.redirect(redirectUrl);
  clearResponseAuthCookies(response, request);
  return response;
}

/**
 * Role categorization helpers.
 */
export function isMentorRole(role?: string): boolean {
  if (!role) return false;
  const normalized = role.toLowerCase();
  return (
    normalized === "alumni" ||
    normalized === "mentor" ||
    normalized === "alumni_mentor"
  );
}

export function isAdminRole(role?: string): boolean {
  if (!role) return false;
  const normalized = role.toLowerCase();
  return normalized === "administrator" || normalized === "admin";
}

export function isOfficerRole(role?: string): boolean {
  if (!role) return false;
  const normalized = role.toLowerCase();
  return (
    normalized === "alumni_relations_officer" ||
    normalized === "placement_officer"
  );
}

export function isStudentRole(role?: string): boolean {
  if (!role) return false;
  const normalized = role.toLowerCase();
  return normalized === "student";
}

/**
 * Returns the canonical dashboard route for a given user role.
 */
export function getRoleDashboard(role?: string): string {
  if (isAdminRole(role)) {
    return "/admin";
  }
  if (isMentorRole(role)) {
    return "/mentor/dashboard";
  }
  if (isOfficerRole(role)) {
    return "/officer";
  }
  return "/student/dashboard";
}
