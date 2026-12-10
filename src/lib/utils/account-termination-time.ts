export const ACCOUNT_TERMINATION_NOTICE_DAYS = 7;
export const ACCOUNT_TERMINATION_NOTICE_MS =
  ACCOUNT_TERMINATION_NOTICE_DAYS * 24 * 60 * 60 * 1000;

export function computeScheduledTerminationDate(from = new Date()): Date {
  return new Date(from.getTime() + ACCOUNT_TERMINATION_NOTICE_MS);
}

/**
 * Formats the remaining time until permanent termination for countdown UIs.
 */
export function getRemainingTerminationDuration(
  scheduledFor?: Date | string | null,
  now = new Date()
) {
  if (!scheduledFor) {
    return { expired: false, days: 0, hours: 0, minutes: 0, label: "7 days" };
  }
  const targetMs =
    scheduledFor instanceof Date
      ? scheduledFor.getTime()
      : new Date(scheduledFor).getTime();
  if (!Number.isFinite(targetMs)) {
    return { expired: false, days: 0, hours: 0, minutes: 0, label: "7 days" };
  }

  const diffMs = targetMs - now.getTime();
  if (diffMs <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, label: "Expired" };
  }

  const totalMinutes = Math.ceil(diffMs / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  if (days === 0) parts.push(`${minutes}m`);

  return {
    expired: false,
    days,
    hours,
    minutes,
    label: parts.join(" "),
  };
}
