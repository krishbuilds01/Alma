import { NextResponse } from "next/server";
import { getUserById, verifyAccess } from "@/lib/app-tokens";
import { clearResponseAuthCookies, shouldUseSecureCookies } from "@/lib/token-verify";
import { csrfToken } from "@/lib/auth-security";
import { isDatabaseUnavailableError } from "@/lib/db";
import { withRouteLatency } from "@/lib/latency";
import { recordAuthEvent } from "@/lib/auth-event-logger";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";

export const GET = withRouteLatency("/api/v1/me", "GET", async (request: Request) => {
  const requestId = getSafeRequestId(request.headers);
  try {
    const token = request.headers.get("cookie")?.match(/(?:^|;\s*)access_token=([^;]+)/)?.[1];
    const payload = token ? await verifyAccess(token) : null;
    if (typeof payload?.sub !== "string") {
      if (token) {
        await recordAuthEvent({ kind: "session_access_rejected", requestId, method: "access_token" });
      }
      const res = NextResponse.json({ error: "Authentication required" }, { status: 401 });
      clearResponseAuthCookies(res, request);
      return res;
    }
    const user = await getUserById(payload.sub);
    if (
      !user ||
      (user as { isDeleted?: boolean }).isDeleted === true ||
      (user as { isSuspended?: boolean }).isSuspended === true ||
      (user as { terminationStatus?: string }).terminationStatus === "pending_termination"
    ) {
      await recordAuthEvent({
        kind: "session_access_rejected",
        requestId,
        method: "access_token",
        reason: "account_unavailable",
      });
      const res = NextResponse.json({ error: "Authentication required" }, { status: 401 });
      clearResponseAuthCookies(res, request);
      return res;
    }
    const response = NextResponse.json({
      id: String(user._id),
      role: user.role || "",
      institutionId: user.institutionId,
    });
    const csrf = csrfToken();
    response.headers.append(
      "Set-Cookie",
      `csrf_token=${csrf}; Path=/; SameSite=Lax${shouldUseSecureCookies(request) ? "; Secure" : ""}`
    );
    response.headers.set("X-CSRF-Token", csrf);
    return response;
  } catch (err) {
    await logApiException(err, { route: "/api/v1/me", method: "GET", requestId, statusCode: isDatabaseUnavailableError(err) ? 503 : 500 });
    if (isDatabaseUnavailableError(err)) {
      return NextResponse.json(
        { error: "Service temporarily unavailable due to a database connection issue." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
});
