/**
 * Post-Session Rating Governance Helper (Client & Server Safe)
 *
 * Rules:
 * - Cancelled sessions cannot be rated.
 * - Students may submit one overall rating (1–5 stars) for a session starting once it has ended
 *   (status === "completed" OR current time >= sessionEndMs) up to exactly 24 hours after end time.
 * - Once 24 hours pass (nowMs > sessionEndMs + 24h), ratings are permanently blocked and
 *   unrated sessions have zero impact on the mentor's rating.
 */

export const SESSION_RATING_WINDOW_MS = 24 * 60 * 60 * 1000;

export type SessionRatingStatus =
  | "rated"
  | "open"
  | "expired"
  | "upcoming"
  | "cancelled";

export interface SessionRatingWindowResult {
  status: SessionRatingStatus;
  deadlineMs: number;
  deadlineIso: string;
  remainingMs: number;
}

export function evaluateSessionRatingWindow(params: {
  sessionStatus: "scheduled" | "completed" | "cancelled";
  endTimeMs: number;
  hasUserRated: boolean;
  nowMs?: number;
}): SessionRatingWindowResult {
  const now = params.nowMs ?? Date.now();
  const safeEndTimeMs = Number.isFinite(params.endTimeMs) ? params.endTimeMs : now;
  const deadlineMs = safeEndTimeMs + SESSION_RATING_WINDOW_MS;
  const deadlineIso = new Date(deadlineMs).toISOString();
  const remainingMs = Math.max(0, deadlineMs - now);

  if (params.hasUserRated) {
    return { status: "rated", deadlineMs, deadlineIso, remainingMs };
  }

  if (params.sessionStatus === "cancelled") {
    return { status: "cancelled", deadlineMs, deadlineIso, remainingMs: 0 };
  }

  const hasEnded = params.sessionStatus === "completed" || now >= safeEndTimeMs;
  if (!hasEnded) {
    return { status: "upcoming", deadlineMs, deadlineIso, remainingMs };
  }

  if (now > deadlineMs) {
    return { status: "expired", deadlineMs, deadlineIso, remainingMs: 0 };
  }

  return { status: "open", deadlineMs, deadlineIso, remainingMs };
}

export function formatRemainingRatingTime(remainingMs: number): string {
  if (remainingMs <= 0) return "Expired";
  const totalMinutes = Math.ceil(remainingMs / (60 * 1000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours >= 1) {
    return `${hours}h${minutes > 0 ? ` ${minutes}m` : ""} left`;
  }
  return `${totalMinutes}m left`;
}
