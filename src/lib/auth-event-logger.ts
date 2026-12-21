import { writeSystemLog } from "@/lib/models/SystemLog";
import type { SystemLogLevel } from "@/lib/models/SystemLog";
import { sanitizeStructuredLogPayload } from "@/lib/loki-logger";

export type AuthEventKind =
  | "login_succeeded"
  | "login_invalid_credentials"
  | "login_access_denied"
  | "login_rate_limited"
  | "logout_succeeded"
  | "logout_failed"
  | "password_reset_succeeded"
  | "password_reset_failed"
  | "session_access_rejected"
  | "session_refresh_rejected";

export interface AuthEventInput {
  kind: AuthEventKind;
  requestId?: string;
  actor?: { userId: string; role?: string; institutionId?: string };
  method?: "password" | "email_otp" | "totp" | "access_token" | "refresh_token" | "better_auth";
  reason?: string;
  error?: unknown;
}

type AuthLogWriter = typeof writeSystemLog;

const EVENT_CONFIG: Record<AuthEventKind, { level: SystemLogLevel; action: string; message: string }> = {
  login_succeeded: { level: "info", action: "AUTH_LOGIN_SUCCEEDED", message: "Authentication completed successfully." },
  login_invalid_credentials: { level: "warn", action: "AUTH_LOGIN_INVALID_CREDENTIALS", message: "Authentication failed because credentials were invalid." },
  login_access_denied: { level: "warn", action: "AUTH_LOGIN_ACCESS_DENIED", message: "Authentication was denied by an account or access restriction." },
  login_rate_limited: { level: "warn", action: "AUTH_LOGIN_RATE_LIMITED", message: "Authentication was rejected by a rate limit." },
  logout_succeeded: { level: "info", action: "AUTH_LOGOUT_SUCCEEDED", message: "The user signed out successfully." },
  logout_failed: { level: "error", action: "AUTH_LOGOUT_FAILED", message: "Session revocation failed during sign out." },
  password_reset_succeeded: { level: "info", action: "AUTH_PASSWORD_RESET_SUCCEEDED", message: "The account password was reset successfully." },
  password_reset_failed: { level: "warn", action: "AUTH_PASSWORD_RESET_FAILED", message: "Password recovery could not be completed." },
  session_access_rejected: { level: "warn", action: "AUTH_SESSION_ACCESS_REJECTED", message: "An access token was invalid, revoked, or expired." },
  session_refresh_rejected: { level: "warn", action: "AUTH_SESSION_REFRESH_REJECTED", message: "A session refresh was rejected because its token was missing, expired, revoked, or invalid." },
};

function safeErrorMetadata(error: unknown): Record<string, unknown> | undefined {
  if (!(error instanceof Error)) return undefined;
  return {
    errorName: error.name.slice(0, 100),
    stack: error.stack?.split(/\r?\n/).slice(1).join("\n").slice(0, 4_000),
  };
}

/** Best-effort auth event writer. Never logs credentials or breaks an auth response. */
export async function recordAuthEvent(input: AuthEventInput, writer: AuthLogWriter = writeSystemLog): Promise<void> {
  const config = EVENT_CONFIG[input.kind];
  const metadata: Record<string, unknown> = {};
  if (input.method) metadata.method = input.method;
  if (input.reason) metadata.reason = input.reason.slice(0, 100);
  Object.assign(metadata, safeErrorMetadata(input.error));

  try {
    await writer(sanitizeStructuredLogPayload({
      timestamp: new Date().toISOString(),
      level: config.level,
      category: "auth" as const,
      action: config.action,
      message: config.message,
      actorId: input.actor?.userId,
      actorRole: input.actor?.role,
      institutionId: input.actor?.institutionId,
      requestId: input.requestId,
      metadata: Object.keys(metadata).length ? metadata : undefined,
    }));
  } catch {
    // Authentication must remain available if its observability destination fails.
  }
}
