import React from "react";
import { StagePageShell } from "@/components/marketing/stage-page-shell";

export const metadata = {
  title: "Requests & Capacity · Alma Mentorship",
  description:
    "Throttled student request queues with single-click acceptances and shielded contact details.",
};

export default function ConnectStagePage() {
  return (
    <StagePageShell
      title="Structured introductions without inbox fatigue."
      lead="Bounded student request queues, 14-day automatic expiry, and atomic capacity limits keep response times steady and protect mentor time."
      points={[
        {
          number: "01",
          title: "14-day expiry",
          body: "Unreviewed introductions close cleanly after two weeks, returning slots to the student without awkward follow-ups.",
        },
        {
          number: "02",
          title: "Throttled queues",
          body: "Active request limits encourage thoughtful, role-specific introductions instead of bulk copy-paste messages.",
        },
        {
          number: "03",
          title: "Atomic acceptance",
          body: "Accepting a student verifies open seats inside one atomic write, preventing concurrent requests from exceeding capacity.",
        },
      ]}
    />
  );
}
