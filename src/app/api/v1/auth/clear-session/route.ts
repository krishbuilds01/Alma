import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { revokeRefresh } from "@/lib/app-tokens";
import { clearResponseAuthCookies, getEffectiveRequestOrigin } from "@/lib/token-verify";
import { verifyAccessToken } from "@/lib/token-verify";
import { recordAuthEvent } from "@/lib/auth-event-logger";
import { getSafeRequestId } from "@/lib/api-error-logging";

export const runtime = "nodejs";

const CLEAR_TIMEOUT_MS = 1200;

function sanitizeCallbackPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return null;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  if (trimmed === "/" || trimmed.startsWith("/login") || trimmed.startsWith("/api/")) {
    return null;
  }
  return trimmed;
}

async function runBestEffort(task: Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      task.then(() => true, () => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), CLEAR_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  const requestId = getSafeRequestId(request.headers);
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
    const cookieHeader = request.headers.get("cookie") || "";
    refreshToken = cookieHeader.match(/(?:^|;\s*)refresh_token=([^;]+)/)?.[1];
    hasBetterAuthCookie =
      cookieHeader.includes("better-auth.session_token=") ||
      cookieHeader.includes("__Secure-better-auth.session_token=");
  }

  const accessToken = request.headers.get("cookie")?.match(/(?:^|;\s*)access_token=([^;]+)/)?.[1];
  const verified = await verifyAccessToken(accessToken);
  if (accessToken && !verified) {
    await recordAuthEvent({ kind: "session_access_rejected", requestId, method: "access_token" });
  }
  const actor = verified?.sub
    ? { userId: verified.sub, role: verified.role, institutionId: verified.institutionId }
    : undefined;

  if (refreshToken) {
    const revoked = await runBestEffort(revokeRefresh(refreshToken));
    if (!revoked) {
      await recordAuthEvent({ kind: "logout_failed", requestId, actor, method: "refresh_token", reason: "revocation_failed_or_timed_out" });
    }
  }

  if (hasBetterAuthCookie) {
    const signedOut = await runBestEffort(getAuth().api.signOut({ headers: request.headers }));
    if (!signedOut) {
      await recordAuthEvent({ kind: "logout_failed", requestId, actor, method: "better_auth", reason: "revocation_failed_or_timed_out" });
    }
  }

  const baseOrigin = getEffectiveRequestOrigin(request);
  const parsedRequestUrl = new URL(request.url, baseOrigin);
  const nextPath = sanitizeCallbackPath(
    parsedRequestUrl.searchParams.get("next") || parsedRequestUrl.searchParams.get("callbackUrl")
  );

  const redirectUrl = new URL("/login", baseOrigin);
  if (nextPath) {
    redirectUrl.searchParams.set("callbackUrl", nextPath);
  }

  const response = NextResponse.redirect(redirectUrl, { status: 303 });
  clearResponseAuthCookies(response, request);
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  response.headers.set("Pragma", "no-cache");
  return response;
}
