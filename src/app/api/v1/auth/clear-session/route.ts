import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { revokeRefresh } from "@/lib/app-tokens";
import { clearResponseAuthCookies, getEffectiveRequestOrigin } from "@/lib/token-verify";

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

async function runBestEffort(task: Promise<unknown>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      task.catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, CLEAR_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET(request: Request) {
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

  if (refreshToken) {
    await runBestEffort(revokeRefresh(refreshToken));
  }

  if (hasBetterAuthCookie) {
    await runBestEffort(getAuth().api.signOut({ headers: request.headers }));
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
