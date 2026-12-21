import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  verifyAccessToken,
  isAdminRole,
  isMentorRole,
  isOfficerRole,
  isStudentRole,
  getRoleDashboard,
  getEffectiveRequestOrigin,
} from "@/lib/token-verify";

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

const AUTH_ROUTES = new Set([
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-otp",
]);

function redirectToLogin(request: NextRequest, callbackPath: string) {
  const url = new URL("/login", getEffectiveRequestOrigin(request));
  if (callbackPath !== "/" && callbackPath !== "/dashboard") {
    url.searchParams.set("callbackUrl", callbackPath);
  }
  return NextResponse.redirect(url);
}

function redirectWrongRole(request: NextRequest, role?: string) {
  if (isStudentRole(role) || isMentorRole(role) || isOfficerRole(role) || isAdminRole(role)) {
    return NextResponse.redirect(new URL(getRoleDashboard(role), getEffectiveRequestOrigin(request)));
  }
  return redirectToLogin(request, request.nextUrl.pathname);
}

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
  if (pathname.startsWith("/journey/")) return true;
  return false;
}

function isAuthPath(pathname: string): boolean {
  return AUTH_ROUTES.has(pathname);
}

function isPublicApiPath(pathname: string): boolean {
  if (pathname.startsWith("/api/v1/auth/")) return true;
  if (pathname.startsWith("/api/auth/")) return true;
  return false;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isPublicMetadataPath(pathname)) {
    return NextResponse.next();
  }

  if (isPublicApiPath(pathname)) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    const accessToken = request.cookies.get("access_token")?.value;
    if (accessToken) {
      const payload = await verifyAccessToken(accessToken);
      if (!payload) {
        return NextResponse.json(
          { error: "Authentication session expired or invalid" },
          { status: 401 }
        );
      }
    }
    return NextResponse.next();
  }

  const accessToken = request.cookies.get("access_token")?.value;

  if (isAuthPath(pathname)) {
    if (!accessToken) {
      return NextResponse.next();
    }

    const payload = await verifyAccessToken(accessToken);
    const hasRecognizedRole =
      Boolean(payload?.role) &&
      (isStudentRole(payload?.role) ||
        isMentorRole(payload?.role) ||
        isOfficerRole(payload?.role) ||
        isAdminRole(payload?.role));
    if (!payload || !payload.sub || !hasRecognizedRole) {
      return NextResponse.next();
    }

    return NextResponse.next();
  }

  if (isPublicMarketingPath(pathname)) {
    return NextResponse.next();
  }

  if (!accessToken) {
    return redirectToLogin(request, pathname);
  }

  const payload = await verifyAccessToken(accessToken);

  if (!payload || !payload.sub) {
    return redirectToLogin(request, pathname);
  }

  const role = payload.role;

  if (pathname === "/dashboard" || pathname === "/dashboard/") {
    if (
      !isStudentRole(role) &&
      !isMentorRole(role) &&
      !isOfficerRole(role) &&
      !isAdminRole(role)
    ) {
      return redirectToLogin(request, pathname);
    }
    const targetDashboard = getRoleDashboard(role);
    return NextResponse.redirect(new URL(targetDashboard, getEffectiveRequestOrigin(request)));
  }

  if (
    pathname === "/student" ||
    pathname.startsWith("/student/") ||
    pathname === "/mentors" ||
    pathname === "/mentorship" ||
    pathname === "/analytics"
  ) {
    if (!isStudentRole(role)) {
      return redirectWrongRole(request, role);
    }
    return NextResponse.next();
  }

  if (pathname === "/mentor" || pathname.startsWith("/mentor/")) {
    if (!isMentorRole(role)) {
      return redirectWrongRole(request, role);
    }
    return NextResponse.next();
  }

  if (pathname === "/officer" || pathname.startsWith("/officer/")) {
    if (!isOfficerRole(role)) {
      return redirectWrongRole(request, role);
    }
    return NextResponse.next();
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (!isAdminRole(role)) {
      return redirectWrongRole(request, role);
    }
    return NextResponse.next();
  }

  if (pathname === "/profile" || pathname.startsWith("/profile/")) {
    if (!isStudentRole(role)) {
      return redirectWrongRole(request, role);
    }
    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/api/:path*",
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff|woff2|ttf|eot|css|js|map)$).*)",
  ],
};
