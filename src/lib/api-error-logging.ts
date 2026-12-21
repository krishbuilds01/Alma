import { writeSystemLog } from "@/lib/models/SystemLog";
import { sanitizeStructuredLogPayload } from "@/lib/loki-logger";
import { verifyAccessToken } from "@/lib/token-verify";

export interface ApiExceptionContext {
  route: string;
  method: string;
  requestId?: string;
  routeType?: string;
  statusCode?: number;
  actor?: { userId: string; role?: string; institutionId?: string };
  headers?: Headers | Record<string, string | string[] | undefined>;
}

type ApiErrorLogWriter = typeof writeSystemLog;
const recordedErrors = new WeakSet<object>();
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,100}$/;

export function isExpectedApiClientError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; status?: unknown; statusCode?: unknown };
  if (candidate.name === "ZodError") return true;
  const status = typeof candidate.status === "number"
    ? candidate.status
    : candidate.statusCode;
  return typeof status === "number" && status >= 400 && status < 500;
}

export function getSafeRequestId(headers?: Headers | Record<string, string | string[] | undefined>): string {
  const raw = headers instanceof Headers
    ? headers.get("x-request-id")
    : headers?.["x-request-id"];
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  return candidate && SAFE_REQUEST_ID.test(candidate) ? candidate : crypto.randomUUID();
}

export async function getVerifiedApiActor(
  headers: Headers | Record<string, string | string[] | undefined>,
  route: string
): Promise<ApiExceptionContext["actor"]> {
  if (route.includes("/auth/")) return undefined;
  const rawCookie = headers instanceof Headers ? headers.get("cookie") : headers.cookie;
  const cookieHeader = Array.isArray(rawCookie) ? rawCookie[0] : rawCookie;
  const token = cookieHeader?.match(/(?:^|;\s*)access_token=([^;]+)/)?.[1];
  if (!token) return undefined;
  try {
    const verified = await verifyAccessToken(decodeURIComponent(token));
    if (!verified?.sub) return undefined;
    return { userId: verified.sub, role: verified.role, institutionId: verified.institutionId };
  } catch {
    return undefined;
  }
}

/** Records one unexpected server exception. Repeated framework/wrapper callbacks are deduplicated. */
export async function logApiException(
  error: unknown,
  context: ApiExceptionContext,
  writer: ApiErrorLogWriter = writeSystemLog
): Promise<void> {
  if (isExpectedApiClientError(error)) return;
  if (typeof error === "object" && error !== null) {
    if (recordedErrors.has(error)) return;
    recordedErrors.add(error);
  }

  const route = context.route.split("?")[0].slice(0, 240) || "unknown";
  const category: "auth" | "system" = route.includes("/auth/") ? "auth" : "system";
  const actor = context.actor ?? (context.headers ? await getVerifiedApiActor(context.headers, route) : undefined);
  const errorName = error instanceof Error ? error.name.slice(0, 100) : "UnknownError";
  // Omit the first stack line because it repeats the exception message, which
  // may contain user supplied values. Keep only server-side call frames.
  const stack = error instanceof Error
    ? error.stack?.split(/\r?\n/).slice(1).join("\n").slice(0, 4_000)
    : undefined;

  try {
    await writer(sanitizeStructuredLogPayload({
      timestamp: new Date().toISOString(),
      level: "error",
      category,
      action: "API_UNEXPECTED_EXCEPTION",
      message: `Unexpected server exception in ${context.method.toUpperCase()} ${route}.`,
      requestId: context.requestId,
      actorId: actor?.userId,
      actorRole: actor?.role,
      institutionId: actor?.institutionId,
      metadata: {
        method: context.method.toUpperCase().slice(0, 12),
        route,
        statusCode: context.statusCode ?? 500,
        routeType: context.routeType,
        errorName,
        stack,
      },
    }));
  } catch {
    // Error reporting must never change the API response or rethrow path.
  }
}

export function logApiRequestException(
  error: unknown,
  request: Request,
  route: string,
  method: string,
  statusCode = 500
): Promise<void> {
  return logApiException(error, {
    route,
    method,
    requestId: getSafeRequestId(request.headers),
    headers: request.headers,
    statusCode,
  });
}

/** Shared Route Handler boundary. Expected 4xx responses pass through untouched. */
export function withApiErrorLogging<TRequest extends Request>(
  route: string,
  method: string,
  handler: (request: TRequest) => Promise<Response>,
  writer: ApiErrorLogWriter = writeSystemLog
): (request: TRequest) => Promise<Response> {
  return async (request: TRequest) => {
    try {
      return await handler(request);
    } catch (error) {
      await logApiException(error, {
        route,
        method,
        requestId: getSafeRequestId(request.headers),
        routeType: "route",
        statusCode: 500,
        actor: await getVerifiedApiActor(request.headers, route),
      }, writer);
      throw error;
    }
  };
}
