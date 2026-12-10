import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  verifyAccessToken,
  clearResponseAuthCookies,
  redirectToLoginWithCleanCookies,
  hasAnyAuthCookie,
  isAdminRole,
  isMentorRole,
  isOfficerRole,
  isStudentRole,
  getRoleDashboard,
  getEffectiveRequestOrigin,
} from "@/lib/token-verify";

/**
 * Public routes accessible without authentication.
 */
const PUBLIC_STATIC_ROUTES = new Set([
  "/",
  "/community",
  "/connect",
  "/discover",
  "/features",
  "/how-it-works",
  "/journey",
  "/measure",
  "/resources",
]);

/**
 * Public authentication routes.
 */
const AUTH_ROUTES = new Set([
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-otp",
]);

function isPublicMetadataPath(pathname: string): boolean {
  if (pathname.startsWith("/.well-known/")) return true;
  return (
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname === "/manifest.json" ||
    pathname === "/manifest.webmanifest"
  );
}

function isPublicMarketingPath(pathname: string): boolean {
  if (PUBLIC_STATIC_ROUTES.has(pathname)) return true;
  // Dynamic sub-paths for journey marketing pages
  if (pathname.startsWith("/journey/")) return true;
  return false;
}

function isAuthPath(pathname: string): boolean {
  return AUTH_ROUTES.has(pathname);
}

function isPublicApiPath(pathname: string): boolean {
  // Public auth API endpoints
  if (pathname.startsWith("/api/v1/auth/")) return true;
  if (pathname.startsWith("/api/auth/")) return true;
  return false;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 0. Skip browser/crawler metadata endpoints (e.g. Chrome DevTools /.well-known/)
  if (isPublicMetadataPath(pathname)) {
    return NextResponse.next();
  }

  // 1. Skip public API authentication endpoints
  if (isPublicApiPath(pathname)) {
    return NextResponse.next();
  }

  // 2. Handle non-auth API routes (/api/*)
  if (pathname.startsWith("/api/")) {
    const accessToken = request.cookies.get("access_token")?.value;
    if (accessToken) {
      const payload = await verifyAccessToken(accessToken);
      if (!payload) {
        // Invalid token on API call: return 401 and purge corrupt cookies
        const response = NextResponse.json(
          { error: "Authentication session expired or invalid" },
          { status: 401 }
        );
        clearResponseAuthCookies(response, request);
        return response;
      }
    }
    // Let endpoint itself enforce detailed role/entity authorization
    return NextResponse.next();
  }

  // 3. Inspect the access_token cookie
  const accessToken = request.cookies.get("access_token")?.value;

  // Case A: User is visiting an Auth page (/login, /register, etc.)
  if (isAuthPath(pathname)) {
    if (!accessToken) {
      // Purge any stale secondary cookies (refresh_token, better-auth.*, csrf_token)
      if (hasAnyAuthCookie(request)) {
        const response = NextResponse.next();
        clearResponseAuthCookies(response, request);
        return response;
      }
      return NextResponse.next();
    }

    // A token exists: verify signature/expiry and role claim
    const payload = await verifyAccessToken(accessToken);
    const hasRecognizedRole =
      Boolean(payload?.role) &&
      (isStudentRole(payload?.role) ||
        isMentorRole(payload?.role) ||
        isOfficerRole(payload?.role) ||
        isAdminRole(payload?.role));
    if (!payload || !payload.sub || !hasRecognizedRole) {
      // Corrupt/expired/unknown-role JWT: delete ALL cookies immediately so user renders /login cleanly
      const response = NextResponse.next();
      clearResponseAuthCookies(response, request);
      return response;
    }

    // Defer authenticated redirect to (auth)/layout.tsx after live DB user verification
    // so deleted/demoted user tokens never bounce /login -> /portal -> /clear-session.
    return NextResponse.next();
  }

  // Case B: User is visiting a Public Marketing page (/, /features, /how-it-works, etc.)
  // Fast path: bypass JWT verification completely so public pages render with 0ms proxy overhead
  if (isPublicMarketingPath(pathname)) {
    return NextResponse.next();
  }

  // Case C: User is visiting ANY Protected Route (/student/*, /mentor/*, /officer/*, /dashboard, /profile/*, etc.)
  // 1. If access_token is missing, immediately redirect to /login with cleaned cookies
  if (!accessToken) {
    return redirectToLoginWithCleanCookies(request, pathname);
  }

  // 2. Verify the access token
  const payload = await verifyAccessToken(accessToken);

  // 3. IF TOKEN IS INVALID / EXPIRED / CORRUPTED:
  // Forcibly clear all auth cookies on the redirect response to break the infinite loop!
  if (!payload || !payload.sub) {
    return redirectToLoginWithCleanCookies(request, pathname);
  }

  const role = payload.role;

  // 4. Strict Role-Based Portal Isolation (Zero Cross-Portal Redirections)

  // Generic /dashboard: dispatch strictly to authenticated role workspace (or clear & login on unknown role)
  if (pathname === "/dashboard" || pathname === "/dashboard/") {
    if (
      !isStudentRole(role) &&
      !isMentorRole(role) &&
      !isOfficerRole(role) &&
      !isAdminRole(role)
    ) {
      return redirectToLoginWithCleanCookies(request, pathname);
    }
    const targetDashboard = getRoleDashboard(role);
    return NextResponse.redirect(new URL(targetDashboard, getEffectiveRequestOrigin(request)));
  }

  // Student routes (/student/* and legacy aliases): strictly student role only
  if (
    pathname === "/student" ||
    pathname.startsWith("/student/") ||
    pathname === "/mentors" ||
    pathname === "/mentorship" ||
    pathname === "/analytics"
  ) {
    if (!isStudentRole(role)) {
      return redirectToLoginWithCleanCookies(request, pathname);
    }
    return NextResponse.next();
  }

  // Mentor routes (/mentor/*): strictly mentor / alumni roles only (no admin crossover)
  if (pathname === "/mentor" || pathname.startsWith("/mentor/")) {
    if (!isMentorRole(role)) {
      return redirectToLoginWithCleanCookies(request, pathname);
    }
    return NextResponse.next();
  }

  // Officer routes (/officer/*): strictly officer roles only (no admin crossover)
  if (pathname === "/officer" || pathname.startsWith("/officer/")) {
    if (!isOfficerRole(role)) {
      return redirectToLoginWithCleanCookies(request, pathname);
    }
    return NextResponse.next();
  }

  // System Admin routes (/admin/*): strictly administrator role only
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (!isAdminRole(role)) {
      return redirectToLoginWithCleanCookies(request, pathname);
    }
    return NextResponse.next();
  }

  // Mentor public discovery detail view (/profile/[id]): strictly student role only
  if (pathname === "/profile" || pathname.startsWith("/profile/")) {
    if (!isStudentRole(role)) {
      return redirectToLoginWithCleanCookies(request, pathname);
    }
    return NextResponse.next();
  }

  // Any other authenticated page (e.g., unknown route hitting 404)
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/api/:path*",
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public asset extensions (svg, png, jpg, jpeg, gif, webp, ico, woff, woff2, ttf, eot, css, js, map)
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|eot|css|js|map)$).*)",
  ],
};
