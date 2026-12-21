import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

interface StagePoint {
  number: string;
  title: string;
  body: string;
}

interface StagePageShellProps {
  title: string;
  lead: string;
  points: [StagePoint, StagePoint, StagePoint];
  specimen?: {
    eyebrow: string;
    heading: string;
    meta: string;
    summary: string;
    footnote: string;
  };
}

/** Shared editorial layout for the four lifecycle stage pages linked from the footer. */
export function StagePageShell({
  title,
  lead,
  points,
  specimen,
}: StagePageShellProps) {
  return (
    <main className="flex-1">
      <section className="pt-8 sm:pt-12 pb-10 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <div className="alma-enter grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-end">
          <div className="lg:col-span-7 space-y-4">
            <h1 className="font-serif text-[34px] sm:text-[42px] lg:text-[48px] font-medium text-deep tracking-[-0.025em] leading-[1.08]">
              {title}
            </h1>
            <p className="text-sm sm:text-base text-body leading-relaxed max-w-2xl">
              {lead}
            </p>
          </div>

          <div className="lg:col-span-5 flex flex-wrap lg:justify-end items-center gap-3 pb-1">
            <Link
              href="/register"
              className="inline-flex items-center gap-2 rounded-full bg-primary-600 px-6 py-3 text-sm font-medium text-white hover:bg-primary-700 transition-colors"
            >
              <span>Get started</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/how-it-works"
              className="inline-flex items-center justify-center rounded-full border border-[#E6DDD0] bg-white px-5 py-3 text-sm font-medium text-deep hover:border-deep/35 transition-colors"
            >
              Interactive tour
            </Link>
          </div>
        </div>
      </section>

      <section className="pb-16 px-4 sm:px-6 max-w-[1380px] mx-auto space-y-8">
        <div className="rounded-2xl border border-[#E6DDD0] bg-white/95 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E6DDD0]">
          {points.map((point) => (
            <div key={point.number} className="p-7 sm:p-8 space-y-3">
              <span className="font-serif text-2xl font-normal text-deep/25 tabular-nums block">
                {point.number}
              </span>
              <h2 className="font-serif text-2xl font-medium text-deep">
                {point.title}
              </h2>
              <p className="text-sm text-body leading-relaxed">{point.body}</p>
            </div>
          ))}
        </div>

        {specimen && (
          <div className="rounded-2xl border border-[#E6DDD0] bg-[#FCF9F4] p-7 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-3xl">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-medium text-primary-700">
                  {specimen.eyebrow}
                </span>
                <span className="text-xs text-body tabular-nums">
                  {specimen.meta}
                </span>
              </div>
              <h2 className="font-serif text-2xl font-medium text-deep">
                {specimen.heading}
              </h2>
              <p className="text-sm text-deep leading-relaxed">
                {specimen.summary}
              </p>
              <p className="text-xs text-body">{specimen.footnote}</p>
            </div>

            <Link
              href="/#directory"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-700 hover:text-primary-800 shrink-0"
            >
              <span>Browse directory</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
