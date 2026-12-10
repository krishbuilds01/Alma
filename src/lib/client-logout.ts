"use client";

export interface ClientLogoutResult {
  ok: boolean;
  error?: string;
}

/**
 * Signs out the current user via POST /api/v1/auth/logout with same-origin credentials,
 * replacing history on success only after cookies are cleared.
 */
export async function performClientLogout(redirectTo = "/login"): Promise<ClientLogoutResult> {
  try {
    const response = await fetch("/api/v1/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });

    if (!response.ok && !response.redirected) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error: payload.error || "Unable to complete sign out. Please try again.",
      };
    }

    window.location.replace(redirectTo);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Network error while signing out. Please try again.",
    };
  }
}
