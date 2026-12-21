import React from "react";
import { StagePageShell } from "@/components/marketing/stage-page-shell";

export const metadata = {
  title: "Program Analytics · Alma Mentorship",
  description:
    "Accredited institutional health monitoring, momentum nudges, and audit compliance exports.",
};

export default function MeasureStagePage() {
  return (
    <StagePageShell
      title="Track cohort health without invading privacy."
      lead="University coordinators monitor pairing cadence, automated check-in nudges, and accreditation CSV exports while personal messages stay confidential."
      points={[
        {
          number: "01",
          title: "Momentum signals",
          body: "Classifies pairings as Active, At-Risk, or Quiet (14+ days silent) directly from session and milestone activity.",
        },
        {
          number: "02",
          title: "Timed check-in nudges",
          body: "When momentum dips, Alma sends gentle reminder prompts guarded by cooldowns so staff avoid manual chasing.",
        },
        {
          number: "03",
          title: "Accredited exports",
          body: "Download institution-scoped participation, response-time, and seat-utilization reports with private contacts omitted.",
        },
      ]}
    />
  );
}
