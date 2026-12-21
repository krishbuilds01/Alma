export interface ParsedSessionInterval {
  start: Date;
  end: Date;
}

/**
 * Parses a calendar date + time string (e.g. "4:30 PM", "16:30") and duration
 * into exact start/end Date objects. Client- and server-safe.
 */
export function parseSessionInterval(
  dateInput: Date | string,
  timeString: string,
  durationMinutes = 45
): ParsedSessionInterval {
  const rawDate = new Date(dateInput);
  const baseDate = Number.isNaN(rawDate.getTime()) ? new Date(0) : rawDate;

  let hours = baseDate.getHours();
  let minutes = baseDate.getMinutes();

  if (timeString) {
    const match = timeString.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (match) {
      let h = parseInt(match[1], 10);
      const m = parseInt(match[2], 10);
      const meridian = match[3]?.toUpperCase();

      if (meridian === "PM" && h < 12) h += 12;
      if (meridian === "AM" && h === 12) h = 0;

      if (Number.isFinite(h) && h >= 0 && h <= 23 && Number.isFinite(m) && m >= 0 && m <= 59) {
        hours = h;
        minutes = m;
      }
    }
  }

  const start = new Date(baseDate);
  start.setHours(hours, minutes, 0, 0);

  const safeDuration = Number.isFinite(durationMinutes) ? Math.max(durationMinutes, 15) : 45;
  const end = new Date(start.getTime() + safeDuration * 60 * 1000);
  return { start, end };
}

/**
 * Returns true strictly when a session is scheduled and has not yet concluded.
 */
export function isSessionUpcoming(
  session: {
    status: string;
    date: Date | string;
    time: string;
    durationMinutes?: number;
  },
  nowMs: number = Date.now()
): boolean {
  if (session.status !== "scheduled") return false;
  const { end } = parseSessionInterval(session.date, session.time, session.durationMinutes || 45);
  return !Number.isNaN(end.getTime()) && end.getTime() >= nowMs;
}

/**
 * Formats task dates with relative context, e.g. "Due Dec 21 · in 8 days".
 */
export function formatRelativeTaskDate(
  isoDate: string | undefined,
  mode: "due" | "done" | "overdue",
  referenceNow: Date = new Date()
): string {
  if (!isoDate) {
    return mode === "done" ? "Done" : "No due date";
  }

  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return mode === "done" ? "Done" : "Scheduled";
  }

  const shortDate = parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

  if (mode === "done") {
    return `Done ${shortDate}`;
  }

  const targetMidnight = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  const todayMidnight = new Date(
    referenceNow.getFullYear(),
    referenceNow.getMonth(),
    referenceNow.getDate()
  );
  const diffDays = Math.round(
    (targetMidnight.getTime() - todayMidnight.getTime()) / (24 * 60 * 60 * 1000)
  );

  if (mode === "overdue") {
    const overdueDays = Math.abs(diffDays);
    if (overdueDays === 0) return `Overdue ${shortDate} · earlier today`;
    if (overdueDays === 1) return `Overdue ${shortDate} · yesterday`;
    return `Overdue ${shortDate} · ${overdueDays} days ago`;
  }

  if (diffDays < 0) {
    const daysAgo = Math.abs(diffDays);
    return `Due ${shortDate} · ${daysAgo === 1 ? "yesterday" : `${daysAgo} days ago`}`;
  }
  if (diffDays === 0) return `Due ${shortDate} · today`;
  if (diffDays === 1) return `Due ${shortDate} · tomorrow`;
  return `Due ${shortDate} · in ${diffDays} days`;
}
