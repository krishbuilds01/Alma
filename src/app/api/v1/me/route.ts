import { NextResponse } from "next/server";
import { getUserById, verifyAccess } from "@/lib/app-tokens";
import { clearResponseAuthCookies, shouldUseSecureCookies } from "@/lib/token-verify";
import { csrfToken } from "@/lib/auth-security";
import { isDatabaseUnavailableError } from "@/lib/db";
import { withRouteLatency } from "@/lib/latency";

export const runtime = "nodejs";

export const GET = withRouteLatency("/api/v1/me", "GET", async (request: Request) => {
  try {
    const token = request.headers.get("cookie")?.match(/(?:^|;\s*)access_token=([^;]+)/)?.[1];
    const payload = token ? await verifyAccess(token) : null;
    if (typeof payload?.sub !== "string") {
      const res = NextResponse.json({ error: "Authentication required" }, { status: 401 });
      clearResponseAuthCookies(res, request);
      return res;
    }
    const user = await getUserById(payload.sub);
    if (!user || (user as { isDeleted?: boolean }).isDeleted === true) {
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
    console.error("GET /api/v1/me error:", err);
    if (isDatabaseUnavailableError(err)) {
      return NextResponse.json(
        { error: "Service temporarily unavailable due to a database connection issue." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
});
