import React from "react";
import { FeaturesExplorer } from "./_components/features-explorer";

export const metadata = {
  title: "Features & Architecture · Alma",
  description:
    "Explore the ten coordinated workflows powering verified, sustainable university mentorship on Alma.",
};

export default function FeaturesPage() {
  return (
    <main className="flex-1">
      <section className="pt-8 sm:pt-10 pb-8 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <div className="alma-enter grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-end">
          <div className="lg:col-span-7">
            <h1 className="font-serif text-[34px] sm:text-[42px] lg:text-[46px] font-medium text-deep tracking-[-0.025em] leading-[1.08]">
              Engineered for steady, structured mentorship.
            </h1>
          </div>
          <div className="lg:col-span-5 lg:pb-1">
            <p className="text-sm sm:text-base text-body leading-relaxed">
              Ten connected workflows turn informal alumni outreach into a measurable university program—without mentor burnout or leaked contact info.
            </p>
          </div>
        </div>
      </section>

      <section className="pb-16 sm:pb-20 px-4 sm:px-6 max-w-[1380px] mx-auto">
        <FeaturesExplorer />
      </section>
    </main>
  );
}
