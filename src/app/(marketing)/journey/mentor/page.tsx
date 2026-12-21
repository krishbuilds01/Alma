import React from "react";
import { StagePageShell } from "@/components/marketing/stage-page-shell";

export const metadata = {
  title: "Session Workspace · Alma Mentorship",
  description:
    "Shared relationship workspace with meeting agendas, bilateral goals, action checklists, and private notes.",
};

export default function MentorStagePage() {
  return (
    <StagePageShell
      title="Mentor inside a calm, shared room."
      lead="Every pairing keeps session agendas, mutually editable action items, confidential mentor notes, and scoped chat in one quiet workspace."
      points={[
        {
          number: "01",
          title: "Prepared sessions",
          body: "Sessions include explicit agendas, video room links, and mutual prep checklists so every call starts focused.",
        },
        {
          number: "02",
          title: "Shared milestones",
          body: "Students and alumni track action items between meetings so guidance turns into steady progress.",
        },
        {
          number: "03",
          title: "Confidential notes",
          body: "Mentors record private observations visible only to themselves, keeping continuity cleanly across calls.",
        },
      ]}
    />
  );
}
