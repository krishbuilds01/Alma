import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { rotateRefreshToken, signAccessToken } from "@/lib/app-tokens";
import { clearResponseAuthCookies, shouldUseSecureCookies } from "@/lib/token-verify";
import { checkOriginIfPresent, rateLimit } from "@/lib/auth-security";
import { isDatabaseUnavailableError } from "@/lib/db";
import { recordAuthEvent } from "@/lib/auth-event-logger";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

export async function POST(request?: Request) {
  const requestId = getSafeRequestId(request?.headers);
  try {
    if (request) {
      if (!checkOriginIfPresent(request)) {
        return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
      }
      const allowed = await rateLimit(request, 20, 60);
      if (!allowed) {
        return NextResponse.json({ error: "Too many refresh attempts" }, { status: 429 });
      }
    }
    let refreshToken: string | undefined;

    try {
      const cookieStore = await cookies();
      refreshToken = cookieStore.get("refresh_token")?.value;
    } catch {
      // Fallback if called outside Next.js request storage (e.g. testing)
      const cookieHeader = request?.headers.get("cookie") || "";
      refreshToken = cookieHeader.match(/(?:^|;\s*)refresh_token=([^;]+)/)?.[1];
    }

    if (!refreshToken) {
      await recordAuthEvent({ kind: "session_refresh_rejected", requestId, method: "refresh_token", reason: "missing_token" });
      const response = NextResponse.json({ error: "Refresh token is missing" }, { status: 401 });
      clearResponseAuthCookies(response, request);
      return response;
    }

    const rotated = await rotateRefreshToken(refreshToken);

    if (!rotated) {
      await recordAuthEvent({ kind: "session_refresh_rejected", requestId, method: "refresh_token", reason: "invalid_or_expired_token" });
      const response = NextResponse.json(
        { error: "Refresh token is expired, revoked, or invalid" },
        { status: 401 }
      );
      clearResponseAuthCookies(response, request);
      return response;
    }

    // Ensure access token is issued for rotated session
    const accessToken =
      rotated.newAccessToken ||
      (await signAccessToken({
        id: String(rotated.user._id),
        email: rotated.user.email,
        role: rotated.user.role,
        institutionId: rotated.user.institutionId,
      }));

    const response = NextResponse.json({ success: true });
    const secureCookie = shouldUseSecureCookies(request);
    const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days (604,800 seconds)

    response.cookies.set("access_token", accessToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      maxAge: SESSION_MAX_AGE,
      path: "/",
    });

    response.cookies.set("refresh_token", rotated.newRefreshToken, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60,
      path: "/",
    });

    return response;
  } catch (error) {
    await logApiException(error, { route: "/api/v1/auth/refresh", method: "POST", requestId, statusCode: isDatabaseUnavailableError(error) ? 503 : 500 });
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json(
        { error: "Service temporarily unavailable due to a database connection issue. Please try again shortly." },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error during token refresh" },
      { status: 500 }
    );
  }
}
