import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSessionInterval,
  isSessionUpcoming,
  formatRelativeTaskDate,
} from "../src/lib/utils/session-time";

test("isSessionUpcoming excludes past scheduled sessions and includes active/future ones", () => {
  const now = new Date("2026-12-13T14:00:00Z").getTime();

  // Past session still marked status="scheduled" must NOT count as upcoming
  assert.equal(
    isSessionUpcoming(
      {
        status: "scheduled",
        date: "2026-12-10T00:00:00Z",
        time: "10:00 AM",
        durationMinutes: 45,
      },
      now
    ),
    false
  );

  // Same-day session whose midnight date is before nowMs, but time string is later in the day
  assert.equal(
    isSessionUpcoming(
      {
        status: "scheduled",
        date: "2026-12-13T00:00:00",
        time: "8:00 PM",
        durationMinutes: 45,
      },
      new Date("2026-12-13T15:00:00").getTime()
    ),
    true
  );

  // Cancelled future session is not upcoming
  assert.equal(
    isSessionUpcoming(
      {
        status: "cancelled",
        date: "2026-12-20T00:00:00Z",
        time: "3:00 PM",
        durationMinutes: 45,
      },
      now
    ),
    false
  );
});

test("parseSessionInterval derives start and end timestamps from date, time, and duration", () => {
  const { start, end } = parseSessionInterval("2026-12-21T00:00:00", "4:30 PM", 60);
  assert.equal(start.getHours(), 16);
  assert.equal(start.getMinutes(), 30);
  assert.equal(end.getTime() - start.getTime(), 60 * 60 * 1000);
});

test("formatRelativeTaskDate produces clear relative labels", () => {
  const ref = new Date("2026-12-13T12:00:00");
  assert.equal(formatRelativeTaskDate("2026-12-21T12:00:00", "due", ref), "Due Dec 21 · in 8 days");
  assert.equal(formatRelativeTaskDate("2026-12-13T12:00:00", "due", ref), "Due Dec 13 · today");
  assert.equal(formatRelativeTaskDate("2026-12-14T12:00:00", "due", ref), "Due Dec 14 · tomorrow");
  assert.equal(
    formatRelativeTaskDate("2026-12-10T12:00:00", "overdue", ref),
    "Overdue Dec 10 · 3 days ago"
  );
});
