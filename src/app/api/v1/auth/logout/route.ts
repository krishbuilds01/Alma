import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import {
  clearResponseAuthCookies,
  revokeRefresh,
} from "@/lib/app-tokens";
import { checkOriginIfPresent } from "@/lib/auth-security";
import { getEffectiveRequestOrigin } from "@/lib/token-verify";
import { verifyAccessToken } from "@/lib/token-verify";
import { recordAuthEvent } from "@/lib/auth-event-logger";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

const LOGOUT_REVOCATION_TIMEOUT_MS = 1200;

async function revokeRefreshBestEffort(token: string): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      revokeRefresh(token).then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), LOGOUT_REVOCATION_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function POST(request?: Request) {
  const requestId = getSafeRequestId(request?.headers);
  try {
    if (request && !checkOriginIfPresent(request)) {
      return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 });
    }
    let refreshToken: string | undefined;
    let hasBetterAuthCookie = false;

    try {
      const cookieStore = await cookies();
      refreshToken = cookieStore.get("refresh_token")?.value;
      hasBetterAuthCookie = Boolean(
        cookieStore.get("better-auth.session_token")?.value ||
          cookieStore.get("__Secure-better-auth.session_token")?.value
      );
    } catch {
      // Fallback if called outside Next.js request storage (e.g. testing)
      const cookieHeader = request?.headers.get("cookie") || "";
      refreshToken = cookieHeader.match(/(?:^|;\s*)refresh_token=([^;]+)/)?.[1];
      hasBetterAuthCookie =
        cookieHeader.includes("better-auth.session_token=") ||
        cookieHeader.includes("__Secure-better-auth.session_token=");
    }

    let actor: { userId: string; role?: string; institutionId?: string } | undefined;
    const accessToken = request?.headers.get("cookie")?.match(/(?:^|;\s*)access_token=([^;]+)/)?.[1];
    const verified = await verifyAccessToken(accessToken);
    if (verified?.sub) {
      actor = { userId: verified.sub, role: verified.role, institutionId: verified.institutionId };
    }
    let revocationFailed = false;

    if (refreshToken) {
      const revoked = await revokeRefreshBestEffort(refreshToken);
      if (!revoked) {
        revocationFailed = true;
        await recordAuthEvent({ kind: "logout_failed", requestId, actor, method: "refresh_token", reason: "revocation_failed_or_timed_out" });
      }
    }
    if (hasBetterAuthCookie && request) {
      let timer: NodeJS.Timeout | undefined;
      try {
        const signedOut = await Promise.race([
          getAuth().api.signOut({ headers: request.headers }).then(() => true),
          new Promise<void>((resolve) => {
            timer = setTimeout(() => resolve(), LOGOUT_REVOCATION_TIMEOUT_MS);
          }),
        ]);
        if (signedOut !== true) {
          revocationFailed = true;
          await recordAuthEvent({ kind: "logout_failed", requestId, actor, method: "better_auth", reason: "revocation_timed_out" });
        }
      } catch (error) {
        revocationFailed = true;
        await recordAuthEvent({ kind: "logout_failed", requestId, actor, method: "better_auth", reason: "revocation_failed", error });
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    const acceptHeader = request?.headers?.get("accept") || "";
    const contentTypeHeader = request?.headers?.get("content-type") || "";
    const isBrowserForm =
      acceptHeader.includes("text/html") ||
      contentTypeHeader.includes("application/x-www-form-urlencoded");

    let response: NextResponse;
    if (isBrowserForm) {
      const baseOrigin = request ? getEffectiveRequestOrigin(request) : "http://localhost:3000";
      const redirectUrl = new URL("/login", baseOrigin);
      response = NextResponse.redirect(redirectUrl, { status: 303 });
    } else {
      response = NextResponse.json({ success: true });
    }

    clearResponseAuthCookies(response, request);
    response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    response.headers.set("Pragma", "no-cache");

    if (!revocationFailed) {
      await recordAuthEvent({ kind: "logout_succeeded", requestId, actor });
    }

    return response;
  } catch (error) {
    await logApiException(error, { route: "/api/v1/auth/logout", method: "POST", requestId });
    return NextResponse.json(
      { error: "Internal server error during logout" },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json(
    { error: "Method Not Allowed: Use POST to sign out." },
    { status: 405, headers: { Allow: "POST" } }
  );
}
