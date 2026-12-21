import React from "react";
import { StagePageShell } from "@/components/marketing/stage-page-shell";

export const metadata = {
  title: "Mentor Discovery · Alma Mentorship",
  description:
    "Explainable alumni mentor discovery with visible capacity limits and verified credentials.",
};

export default function DiscoverStagePage() {
  return (
    <StagePageShell
      title="Discover alumni mentors with clear fit and open seats."
      lead="No guessing through unverified profiles. Alma ranks accredited alumni across major, career goals, and skills—with live seat counts shown upfront."
      points={[
        {
          number: "01",
          title: "Explainable fit",
          body: "Every recommendation names its scoring criteria: shared department, target role overlap, and matching skills.",
        },
        {
          number: "02",
          title: "Verified alumni",
          body: "Graduates are credential-checked by university staff before their profile appears in student search.",
        },
        {
          number: "03",
          title: "Live seat status",
          body: "Students see exact remaining bandwidth before drafting an introduction, avoiding full inboxes.",
        },
      ]}
      specimen={{
        eyebrow: "Sample recommendation",
        heading: "Cloud & Backend Systems Track",
        meta: "1 of 2 seats open",
        summary:
          "Matches your backend engineering goal with direct overlap across TypeScript, API architecture, and distributed storage.",
        footnote:
          "Verified alumnus · Staff Software Engineer · Class of 2017",
      }}
    />
  );
}
