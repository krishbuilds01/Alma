import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export const metadata = {
  title: "Resources & Playbooks · Alma",
  description:
    "Meeting playbooks, introduction templates, and cohort guidelines built for alumni mentorship.",
};

const PLAYBOOKS = [
  {
    number: "01",
    title: "First Session Blueprint: The 45-Minute Kickoff",
    category: "Meeting Agendas",
    readTime: "4 min",
    desc: "Align career goals, pick two measurable priorities for the term, and set a biweekly cadence.",
  },
  {
    number: "02",
    title: "Writing a High-Signal Intro Request",
    category: "Student Guides",
    readTime: "5 min",
    desc: "Why generic outreach goes unanswered and how to anchor your note in shared coursework and clear goals.",
  },
  {
    number: "03",
    title: "Guarding Your Bandwidth: Sustainable Mentoring",
    category: "Mentor Guides",
    readTime: "6 min",
    desc: "Using capacity limits and prep checklists so alumni contribute steady insight without calendar strain.",
  },
  {
    number: "04",
    title: "Institutional Privacy & Accreditation Guidelines",
    category: "Governance",
    readTime: "7 min",
    desc: "How Alma isolates institutional tenants, strips PII on API boundaries, and leaves private notes untouched.",
  },
  {
    number: "05",
    title: "Portfolio & Code Review Session Template",
    category: "Meeting Agendas",
    readTime: "3 min",
    desc: "Practical prep prompts for reviewing software engineering, design case studies, and analytics projects.",
  },
  {
    number: "06",
    title: "Navigating Role Pivots with Alumni Guidance",
    category: "Student Guides",
    readTime: "5 min",
    desc: "Drawing on departmental graduates to move cleanly from generalist coursework to specialized interviews.",
  },
];

export default function ResourcesPage() {
  return (
    <main className="flex-1">
      <section className="pt-8 sm:pt-10 pb-8 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <div className="alma-enter grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-end">
          <div className="lg:col-span-7">
            <h1 className="font-serif text-[34px] sm:text-[42px] lg:text-[46px] font-medium text-deep tracking-[-0.025em] leading-[1.08]">
              Practical playbooks for productive mentorship.
            </h1>
          </div>
          <div className="lg:col-span-5 lg:pb-1">
            <p className="text-sm sm:text-base text-body leading-relaxed">
              Agenda templates, intro guidelines, and cohort documentation included directly inside student and mentor workspaces.
            </p>
          </div>
        </div>
      </section>

      <section className="pb-16 px-4 sm:px-6 max-w-[1380px] mx-auto space-y-12">
        <div className="grid grid-cols-1 md:grid-cols-2 border-t border-l border-[#E6DDD0] rounded-2xl overflow-hidden bg-white/90">
          {PLAYBOOKS.map((g) => (
            <article
              key={g.number}
              className="p-6 sm:p-8 border-r border-b border-[#E6DDD0] flex flex-col justify-between gap-5"
            >
              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="font-serif text-xl text-deep/30 tabular-nums">
                    {g.number}
                  </span>
                  <span className="text-xs font-medium text-primary-700 tabular-nums">
                    {g.category} · {g.readTime}
                  </span>
                </div>

                <h2 className="font-serif text-xl font-medium text-deep leading-snug">
                  {g.title}
                </h2>
                <p className="text-sm text-body leading-relaxed">{g.desc}</p>
              </div>

              <p className="text-xs text-body border-l-2 border-[#E6DDD0] pl-3">
                Included automatically during onboarding
              </p>
            </article>
          ))}
        </div>

        <div className="rounded-2xl border border-[#E6DDD0] bg-white/90 px-7 py-8 sm:px-9 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1">
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-deep tracking-[-0.02em]">
              Ready to explore mentors?
            </h2>
            <p className="text-sm text-body">
              Browse open seats or walk through all six mentorship stages.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              href="/#directory"
              className="inline-flex items-center gap-2 rounded-full bg-primary-600 px-6 py-3 text-sm font-medium text-white hover:bg-primary-700 transition-colors"
            >
              <span>Browse mentors</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/how-it-works"
              className="inline-flex items-center justify-center rounded-full border border-[#E6DDD0] bg-white px-6 py-3 text-sm font-medium text-deep hover:border-deep/35 transition-colors"
            >
              How it works
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
