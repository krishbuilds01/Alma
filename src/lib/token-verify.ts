import { jwtVerify, type JWTPayload } from "jose";
import { NextResponse } from "next/server";

export interface VerifiedTokenPayload extends JWTPayload {
  sub: string;
  email?: string;
  role?: string;
  institutionId?: string;
}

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
  const appUrl = process.env.APP_URL || process.env.BETTER_AUTH_URL;
  if (appUrl) {
    try {
      hosts.add(new URL(appUrl).host.toLowerCase());
    } catch {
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

  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwardedProto === "https") return true;
  if (forwardedProto === "http") return false;

  try {
    if (new URL(request.url).protocol === "https:") return true;
  } catch {
  }

  const appUrl = process.env.APP_URL || process.env.BETTER_AUTH_URL;
  if (appUrl?.startsWith("https://")) {
    try {
      const configuredHost = new URL(appUrl).host;
      const incomingHost =
        request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
        request.headers.get("host")?.split(",")[0]?.trim();
      if (incomingHost && incomingHost === configuredHost) {
        return true;
      }
    } catch {
    }
  }

  return false;
}

export function shouldUseSecureCookies(request?: Request): boolean {
  return process.env.NODE_ENV === "production" && isSecureRequest(request);
}

function getSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET || process.env.BETTER_AUTH_SECRET;
  if (
    !secret ||
    (process.env.NODE_ENV === "production" &&
      (secret.length < 32 || secret === "default_development_secret_change_me"))
  ) {
    throw new Error("AUTH_SECRET is missing or invalid.");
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

export async function verifyAccessToken(token: string | undefined | null): Promise<VerifiedTokenPayload | null> {
  if (!token || typeof token !== "string" || token.trim() === "") {
    return null;
  }

  const cached = getCachedTokenPayload(token);
  if (cached !== undefined) {
    return cached;
  }

  let key: Uint8Array;
  try {
    key = getSecretKey();
  } catch {
    return null;
  }
  const configuredIssuer = process.env.APP_URL || process.env.BETTER_AUTH_URL || "alma-network";

  try {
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
    setCachedTokenPayload(token, null, 10_000);
    return null;
  }
}

export const ADMIN_2FA_COOKIE_NAME = "admin_2fa_challenge";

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
