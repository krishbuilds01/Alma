import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export const metadata = {
  title: "Community & Impact · Alma Mentorship",
  description:
    "How students, alumni mentors, and university staff build steady, privacy-respecting cohorts on Alma.",
};

const PRINCIPLES = [
  {
    number: "01",
    title: "Protected bandwidth",
    body: "Mentorship endures when volunteers control their workload. Declared seat limits keep alumni engaged for every student they admit.",
  },
  {
    number: "02",
    title: "Server privacy boundary",
    body: "Personal email addresses and phone numbers stay off-limits. Conversations and scheduling stay scoped inside Alma.",
  },
  {
    number: "03",
    title: "Shared accountability",
    body: "Each relationship runs around mutual goals, pre-session preparation items, and concrete follow-ups between calls.",
  },
];

const COHORT_NOTES = [
  {
    studentName: "Rahul G.",
    studentRole: "B.Tech CSE · Final Year",
    mentorName: "Priya N.",
    mentorRole: "Staff Software Engineer",
    quote:
      "Having an alumnus from my own department reshaped how I approached system design loops. Six focused sessions gave me clear benchmarks every fortnight.",
  },
  {
    studentName: "Ananya R.",
    studentRole: "Product & Design Cohort",
    mentorName: "Arjun M.",
    mentorRole: "Principal Product Designer",
    quote:
      "Direct critiques on portfolio case studies gave me honest signal. Because mentor seats are capped, calls felt unhurried and deeply prepared.",
  },
  {
    studentName: "Simran K.",
    studentRole: "Data Science Track",
    mentorName: "Ananya S.",
    mentorRole: "Senior Applied Scientist",
    quote:
      "Connecting with a graduate from the same program meant no awkward cold pitch. Shared action checklists kept us moving between meetings.",
  },
];

export default function CommunityPage() {
  return (
    <main className="flex-1">
      {/* Header strip */}
      <section className="pt-8 sm:pt-10 pb-8 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <div className="alma-enter grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-end">
          <div className="lg:col-span-7">
            <h1 className="font-serif text-[34px] sm:text-[42px] lg:text-[46px] font-medium text-deep tracking-[-0.025em] leading-[1.08]">
              Reciprocal trust anchored in shared campus roots.
            </h1>
          </div>
          <div className="lg:col-span-5 lg:pb-1">
            <p className="text-sm sm:text-base text-body leading-relaxed">
              Verified alumni contribute sustainable hours while students gain clear, honest direction across engineering, product, research, and finance.
            </p>
          </div>
        </div>
      </section>

      {/* Editorial 3-pillar ledger (no icon boxes) */}
      <section className="pb-14 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <div className="rounded-2xl border border-[#E6DDD0] bg-white/90 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E6DDD0]">
          {PRINCIPLES.map((item) => (
            <div key={item.number} className="p-7 sm:p-8 space-y-3">
              <span className="font-serif text-2xl font-normal text-deep/25 tabular-nums block">
                {item.number}
              </span>
              <h2 className="font-serif text-2xl font-medium text-deep">
                {item.title}
              </h2>
              <p className="text-sm text-body leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Cohort notes — quiet serif quotes without artificial star ratings */}
      <section className="py-14 border-t border-[#E6DDD0] px-4 sm:px-6 max-w-[1380px] mx-auto space-y-8">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-serif text-3xl font-medium text-deep tracking-[-0.02em]">
            Notes from campus cohorts
          </h2>
          <Link
            href="/how-it-works"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-700 hover:text-primary-800"
          >
            <span>See how pairings run</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {COHORT_NOTES.map((s) => (
            <blockquote
              key={s.studentName}
              className="rounded-2xl bg-white/95 text-deep p-7 border border-[#E6DDD0] flex flex-col justify-between gap-6"
            >
              <p className="font-serif text-lg text-deep leading-relaxed">
                &ldquo;{s.quote}&rdquo;
              </p>

              <footer className="pt-4 border-t border-[#EEE6DA] space-y-0.5">
                <p className="text-sm font-medium text-deep">{s.studentName}</p>
                <p className="text-xs text-body">{s.studentRole}</p>
                <p className="text-xs font-medium text-primary-700 pt-1">
                  Paired with {s.mentorName} · {s.mentorRole}
                </p>
              </footer>
            </blockquote>
          ))}
        </div>
      </section>

      {/* Role entry band — clean horizontal hairline grid */}
      <section className="pb-16 pt-2 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <div className="rounded-2xl border border-[#E6DDD0] bg-[#FCF9F4] grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E6DDD0]">
          <div className="p-7 sm:p-8 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <h3 className="font-serif text-xl font-medium text-deep">
                For Students
              </h3>
              <p className="text-sm text-body leading-relaxed">
                Browse verified graduates from your own campus with open mentoring bandwidth.
              </p>
            </div>
            <Link
              href="/register"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-700 hover:text-primary-800"
            >
              <span>Create student account</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="p-7 sm:p-8 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <h3 className="font-serif text-xl font-medium text-deep">
                For Alumni Mentors
              </h3>
              <p className="text-sm text-body leading-relaxed">
                Set a hard active mentee cap, approve requests cleanly, and keep contact info shielded.
              </p>
            </div>
            <Link
              href="/register"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-700 hover:text-primary-800"
            >
              <span>Apply as mentor</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="p-7 sm:p-8 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <h3 className="font-serif text-xl font-medium text-deep">
                For Institutions
              </h3>
              <p className="text-sm text-body leading-relaxed">
                Verify alumni degrees, watch pairing momentum, and export accredited program metrics.
              </p>
            </div>
            <Link
              href="/officer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-700 hover:text-primary-800"
            >
              <span>Open officer portal</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
