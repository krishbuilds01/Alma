"use client";

import React from "react";
import Link from "next/link";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import type { StudentAnalyticsOverview } from "@/lib/utils/analytics";

interface StudentAnalyticsViewProps {
  analytics: StudentAnalyticsOverview;
  studentName?: string;
  embedded?: boolean;
  onBackToOverview?: () => void;
}

export function StudentAnalyticsView({
  analytics,
  studentName = "Student",
  embedded = false,
  onBackToOverview,
}: StudentAnalyticsViewProps) {
  const personalCompletionRate =
    analytics.totalStudentTasks > 0
      ? Math.round(
          (analytics.completedStudentTasks / analytics.totalStudentTasks) * 100
        )
      : 0;

  return (
    <div
      className={embedded ? "space-y-6" : "max-w-[1440px] mx-auto space-y-6"}
    >
      {!embedded && (
        <div className="alma-enter flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E6DDD0]">
          <div>
            <h1 className="text-3xl sm:text-4xl font-semibold font-serif text-deep tracking-tight">
              Performance &amp; Momentum
            </h1>
            <p className="text-sm text-body mt-1">
              12-month timeline for {studentName} calculating 80% weight for mentor assignments and 20% for personal goals.
            </p>
          </div>

          <div className="px-4 py-2 rounded-full bg-white border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.03)] flex items-center gap-2 text-xs">
            <span className="text-muted">Reputation</span>
            <span className="font-semibold font-serif text-sm text-deep tabular-nums">
              {analytics.totalPoints} pts
            </span>
          </div>
        </div>
      )}

      {/* Single-Surface Editorial Summary Ledger (Zero decorative icons) */}
      <section
        aria-label="Analytics Summary"
        className="alma-enter bg-white rounded-2xl border border-[#E6DDD0] shadow-[0_1px_2px_rgba(34,20,43,0.03)] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E6DDD0]"
        style={{ "--stagger": "70ms" } as React.CSSProperties}
      >
        <div className="p-5 sm:p-6">
          <span className="text-xs font-medium text-muted block">
            Momentum score
          </span>
          <p className="text-2xl sm:text-3xl font-semibold font-serif text-deep mt-1.5 tabular-nums">
            {analytics.momentumScore}
            <span className="text-base text-muted font-normal"> / 100</span>
          </p>
          <span className="text-xs text-body mt-1 block">
            Weighted 80/20 rolling average
          </span>
        </div>

        <div className="p-5 sm:p-6">
          <span className="text-xs font-medium text-muted block">
            Mentor assignments
          </span>
          <p className="text-2xl sm:text-3xl font-semibold font-serif text-deep mt-1.5 tabular-nums">
            {analytics.completedMentorTasks}
            <span className="text-base text-muted font-normal">
              {" "}
              / {analytics.totalMentorTasks}
            </span>
          </p>
          <span className="text-xs text-primary-700 font-medium mt-1 block tabular-nums">
            {analytics.mentorTaskCompleteness}% completion rate
          </span>
        </div>

        <div className="p-5 sm:p-6">
          <span className="text-xs font-medium text-muted block">
            Personal sub-tasks
          </span>
          <p className="text-2xl sm:text-3xl font-semibold font-serif text-deep mt-1.5 tabular-nums">
            {analytics.completedStudentTasks}
            <span className="text-base text-muted font-normal">
              {" "}
              / {analytics.totalStudentTasks}
            </span>
          </p>
          <span className="text-xs text-body mt-1 block">
            Self-directed milestones ({personalCompletionRate}%)
          </span>
        </div>
      </section>

      {/* Asymmetric Insights Row: 8-Col Trajectory Chart + 4-Col Attribution Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-white rounded-2xl border border-[#E6DDD0] p-6 shadow-[0_1px_2px_rgba(34,20,43,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <h2 className="text-lg font-semibold font-serif text-deep">
                12-month performance trajectory
              </h2>
              <span className="text-xs font-mono text-primary-700">
                80 / 20 weighted
              </span>
            </div>
            <p className="text-xs text-muted mb-6">
              Monthly momentum factoring 80% weight on mentor milestones and 20% on self-directed tasks.
            </p>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.timeline}
                  margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#EFE7DA"
                  />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={{ stroke: "#E6DDD0" }}
                    tick={{ fontSize: 11, fill: "#6B5E73" }}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tickLine={false}
                    axisLine={{ stroke: "#E6DDD0" }}
                    tick={{ fontSize: 11, fill: "#6B5E73" }}
                    ticks={[0, 25, 50, 75, 100]}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const data = payload[0].payload;
                        return (
                          <div className="bg-white p-3.5 rounded-xl border border-[#E6DDD0] shadow-md text-xs space-y-1.5">
                            <p className="font-semibold font-serif text-deep">
                              {data.month} ({data.label})
                            </p>
                            <p className="text-primary-700 font-semibold font-mono tabular-nums">
                              Weighted Score: {data.weightedScore}%
                            </p>
                            <div className="pt-1.5 border-t border-[#EFE7DA] text-[11px] text-body space-y-0.5 tabular-nums">
                              <p>
                                Mentor tasks: {data.mentorCompleted}/{data.mentorTotal} (80% wt)
                              </p>
                              <p>
                                Student tasks: {data.studentCompleted}/{data.studentTotal} (20% wt)
                              </p>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar
                    dataKey="weightedScore"
                    fill="#E56A13"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={40}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="pt-4 border-t border-[#EFE7DA] flex items-center justify-between text-[11px] text-muted font-mono">
            <span>Rolling 12-month window</span>
            <span>0&ndash;100% weighted completeness</span>
          </div>
        </section>

        <section className="lg:col-span-4 bg-white rounded-2xl border border-[#E6DDD0] overflow-hidden shadow-[0_1px_2px_rgba(34,20,43,0.03)] flex flex-col justify-between">
          <div className="p-6 space-y-6">
            <div>
              <h2 className="text-lg font-semibold font-serif text-deep">
                Task completion breakdown
              </h2>
              <p className="text-xs text-muted mt-1">
                Mentor assignments earn +20 reputation points each upon completion.
              </p>
            </div>

            <div className="space-y-5 pt-2">
              <div className="space-y-2">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-medium text-deep">
                    Mentor-assigned tasks (80% weight)
                  </span>
                  <span className="font-serif font-semibold text-base text-deep tabular-nums">
                    {analytics.mentorTaskCompleteness}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#EFE7DA] overflow-hidden">
                  <div
                    className="h-full bg-primary-600 rounded-full transition-[width] duration-700 ease-out"
                    style={{ width: `${analytics.mentorTaskCompleteness}%` }}
                  />
                </div>
                <p className="text-[11px] text-muted tabular-nums">
                  {analytics.completedMentorTasks} of {analytics.totalMentorTasks} completed
                </p>
              </div>

              <div className="space-y-2 pt-3 border-t border-[#EFE7DA]">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-medium text-deep">
                    Personal sub-tasks (20% weight)
                  </span>
                  <span className="font-serif font-semibold text-base text-deep tabular-nums">
                    {personalCompletionRate}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#EFE7DA] overflow-hidden">
                  <div
                    className="h-full bg-deep rounded-full transition-[width] duration-700 ease-out"
                    style={{ width: `${personalCompletionRate}%` }}
                  />
                </div>
                <p className="text-[11px] text-muted tabular-nums">
                  {analytics.completedStudentTasks} of {analytics.totalStudentTasks} completed
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 bg-[#FAF6F0]/65 border-t border-[#E6DDD0]">
            {onBackToOverview ? (
              <button
                type="button"
                onClick={onBackToOverview}
                className="w-full py-2.5 rounded-full bg-white hover:bg-[#FAF4EC] border border-[#E6DDD0] text-xs font-medium text-deep transition-colors cursor-pointer"
              >
                Back to overview
              </button>
            ) : (
              <Link
                href="/student/dashboard"
                className="block w-full text-center py-2.5 rounded-full bg-white hover:bg-[#FAF4EC] border border-[#E6DDD0] text-xs font-medium text-deep transition-colors"
              >
                Back to dashboard
              </Link>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
