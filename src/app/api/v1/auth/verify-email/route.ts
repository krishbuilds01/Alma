import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { checkOrigin, rateLimit } from "@/lib/auth-security";
import { isDatabaseUnavailableError } from "@/lib/db";
import { getSafeRequestId, logApiException } from "@/lib/api-error-logging";

export const runtime = "nodejs";
const input = z.object({ email: z.email(), otp: z.string().regex(/^\d{6}$/) }).strict();

export async function POST(request: Request) {
  const requestId = getSafeRequestId(request.headers);
  try {
    if (!await rateLimit(request, 5)) return Response.json({ error: "Too many requests" }, { status: 429 });
    if (!checkOrigin(request)) return Response.json({ error: "Origin validation failed" }, { status: 403 });
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "Invalid verification details" }, { status: 400 });
    await getAuth().api.verifyEmailOTP({ body: parsed.data, headers: request.headers });
    return Response.json({ message: "Email verified. You can now sign in." });
  } catch (err) {
    if (isDatabaseUnavailableError(err)) {
      await logApiException(err, { route: "/api/v1/auth/verify-email", method: "POST", requestId, statusCode: 503 });
      return Response.json(
        { error: "Service temporarily unavailable due to a database connection issue." },
        { status: 503 }
      );
    }
    return Response.json({ error: "Invalid or expired verification code" }, { status: 400 });
  }
}
