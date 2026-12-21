import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HowItWorksWalkthrough } from "./_components/how-it-works-walkthrough";

export const metadata = {
  title: "How it Works · Alma Mentorship",
  description:
    "Explore how Alma guides students, verified alumni mentors, and institutions through six structured mentorship stages.",
};

const COMPARISON_ROWS = [
  {
    dimension: "First contact",
    informal: "Cold LinkedIn DMs to full inboxes.",
    structured: "Verified graduates with visible open seats.",
  },
  {
    dimension: "Mentor load",
    informal: "Unthrottled asks cause quiet burnout.",
    structured: "Atomic seat caps prevent overbooking.",
  },
  {
    dimension: "Privacy",
    informal: "Personal emails shared prematurely.",
    structured: "Contact fields stripped at the API boundary.",
  },
  {
    dimension: "Continuity",
    informal: "First calls fade with no shared record.",
    structured: "Shared checklists and 14-day gentle nudges.",
  },
];

export default function HowItWorksPage() {
  return (
    <main className="flex-1">
      {/* Header strip */}
      <section className="pt-7 sm:pt-8 pb-4 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <div className="alma-enter flex flex-col md:flex-row md:items-baseline justify-between gap-4">
          <h1 className="font-serif text-[34px] sm:text-[42px] lg:text-[46px] font-medium text-deep tracking-[-0.025em] leading-[1.08]">
            How Alma works.
          </h1>
          <p className="text-sm sm:text-base text-body leading-relaxed">
            Six stages from graduate verification to lasting mentorship.
          </p>
        </div>
      </section>

      {/* Main interactive walkthrough stage */}
      <section className="pb-14 sm:pb-16 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <HowItWorksWalkthrough />
      </section>

      {/* Compact comparison ledger */}
      <section className="py-12 sm:py-14 px-4 sm:px-6 max-w-[1380px] mx-auto border-t border-[#E6DDD0]">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          <div className="lg:col-span-4 space-y-2">
            <h2 className="font-serif text-3xl font-medium text-deep tracking-[-0.02em] leading-[1.12]">
              Why structure works.
            </h2>
            <p className="text-sm text-body leading-relaxed">
              Clear rules protect both student time and mentor focus.
            </p>
          </div>

          <div className="lg:col-span-8">
            <div className="hidden sm:grid sm:grid-cols-12 gap-6 pb-3 text-xs font-medium text-body border-b border-[#E6DDD0]">
              <div className="sm:col-span-3">Stage</div>
              <div className="sm:col-span-4">Informal outreach</div>
              <div className="sm:col-span-5 text-primary-800">Inside Alma</div>
            </div>

            <div className="divide-y divide-[#E6DDD0] border-b border-[#E6DDD0]">
              {COMPARISON_ROWS.map((row) => (
                <div
                  key={row.dimension}
                  className="py-4 grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-6 items-baseline"
                >
                  <h3 className="sm:col-span-3 font-serif text-lg font-medium text-deep">
                    {row.dimension}
                  </h3>
                  <p className="sm:col-span-4 text-sm text-body">
                    {row.informal}
                  </p>
                  <p className="sm:col-span-5 text-sm text-deep">
                    {row.structured}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Closing action bar */}
      <section className="pb-14 pt-2 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <div className="rounded-2xl border border-[#E6DDD0] bg-white/90 px-7 py-8 sm:px-9 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <h2 className="font-serif text-2xl sm:text-3xl font-medium text-deep tracking-[-0.02em]">
            Ready to join the cohort?
          </h2>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              href="/#directory"
              className="inline-flex items-center gap-2 rounded-full bg-primary-600 px-6 py-3 text-sm font-medium text-white hover:bg-primary-700 transition-colors"
            >
              <span>Browse mentors</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center justify-center rounded-full border border-[#E6DDD0] bg-white px-6 py-3 text-sm font-medium text-deep hover:border-deep/35 transition-colors"
            >
              Create account
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
