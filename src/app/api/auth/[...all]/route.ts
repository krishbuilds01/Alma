import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";
import { isDatabaseUnavailableError } from "@/lib/db";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";
import { recordAuthEvent } from "@/lib/auth-event-logger";

function getBetterAuthActor(value: unknown): { userId: string; role?: string; institutionId?: string } | undefined {
  if (!value || typeof value !== "object") return undefined;
  const payload = value as { user?: Record<string, unknown> };
  const user = payload.user;
  if (!user || typeof user.id !== "string") return undefined;
  return {
    userId: user.id,
    role: typeof user.role === "string" ? user.role : undefined,
    institutionId: typeof user.institutionId === "string" ? user.institutionId : undefined,
  };
}

export const runtime = "nodejs";

const ALLOWED_GET = new Set(["/api/auth/get-session", "/api/auth/ok"]);
const ALLOWED_POST = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-out",
  "/api/auth/two-factor/verify-totp",
  "/api/auth/email-otp/verify-email",
]);

export async function GET(request: Request) {
  if (!ALLOWED_GET.has(new URL(request.url).pathname)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  try {
    return await toNextJsHandler(getAuth()).GET(request);
  } catch (err) {
    await logApiException(err, { route: new URL(request.url).pathname, method: "GET", requestId: getSafeRequestId(request.headers), statusCode: isDatabaseUnavailableError(err) ? 503 : 500 });
    return Response.json(
      { error: "Authentication service unavailable" },
      { status: isDatabaseUnavailableError(err) ? 503 : 500 }
    );
  }
}
export async function POST(request: Request) {
  const pathname = new URL(request.url).pathname;
  const requestId = getSafeRequestId(request.headers);
  try {
    if (!ALLOWED_POST.has(pathname)) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const response = await toNextJsHandler(getAuth()).POST(request);
    if (pathname.includes("/sign-in/") && response.ok) {
      const data: unknown = await response.clone().json().catch(() => null);
      await recordAuthEvent({
        kind: "login_succeeded",
        requestId,
        method: "better_auth",
        actor: getBetterAuthActor(data),
      });
    } else if (pathname.includes("/sign-in/") && response.status === 401) {
      await recordAuthEvent({ kind: "login_invalid_credentials", requestId, method: "better_auth" });
    } else if (pathname.includes("/sign-in/") && response.status === 403) {
      await recordAuthEvent({ kind: "login_access_denied", requestId, method: "better_auth", reason: "account_restricted" });
    } else if (pathname.endsWith("/sign-out") && response.ok) {
      await recordAuthEvent({ kind: "logout_succeeded", requestId, method: "better_auth" });
    } else if (pathname.endsWith("/sign-out") && response.status >= 500) {
      await recordAuthEvent({ kind: "logout_failed", requestId, method: "better_auth", reason: "server_error_response" });
      await logApiException(new Error("Better Auth logout returned a server error response."), {
        route: pathname,
        method: "POST",
        requestId,
        statusCode: response.status,
      });
    } else if (response.status >= 500) {
      await logApiException(new Error("Better Auth returned a server error response."), {
        route: pathname,
        method: "POST",
        requestId,
        statusCode: response.status,
      });
    }
    return response;
  } catch (err) {
    if (pathname.endsWith("/sign-out")) {
      await recordAuthEvent({ kind: "logout_failed", requestId, method: "better_auth", reason: "unexpected_exception", error: err });
    }
    await logApiException(err, { route: pathname, method: "POST", requestId, statusCode: isDatabaseUnavailableError(err) ? 503 : 500 });
    return Response.json(
      { error: "Authentication service unavailable" },
      { status: isDatabaseUnavailableError(err) ? 503 : 500 }
    );
  }
}
