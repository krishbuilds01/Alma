import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import {
  clearResponseAuthCookies,
  revokeRefresh,
} from "@/lib/app-tokens";
import { checkOriginIfPresent } from "@/lib/auth-security";
import { getEffectiveRequestOrigin } from "@/lib/token-verify";

export const runtime = "nodejs";

const LOGOUT_REVOCATION_TIMEOUT_MS = 1200;

async function revokeRefreshBestEffort(token: string): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      revokeRefresh(token),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, LOGOUT_REVOCATION_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    console.error("Error revoking refresh token on logout:", err);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function POST(request?: Request) {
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

    if (refreshToken) {
      await revokeRefreshBestEffort(refreshToken);
    }
    if (hasBetterAuthCookie && request) {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          getAuth().api.signOut({ headers: request.headers }).catch(() => undefined),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, LOGOUT_REVOCATION_TIMEOUT_MS);
          }),
        ]);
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

    return response;
  } catch (error) {
    console.error("Logout error:", error);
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
