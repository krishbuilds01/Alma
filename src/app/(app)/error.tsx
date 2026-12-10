"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, RotateCcw, Home } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("App workspace runtime error:", error);
  }, [error]);

  const rawMessage = error?.message || "";
  const isDbOutage =
    /Mongo|database|cluster|ReplicaSet|DB_UNAVAILABLE|whitelist|temporarily unavailable/i.test(
      rawMessage
    );

  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-center">
      <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mb-5 text-amber-600 shadow-2xs">
        <AlertCircle className="w-8 h-8" />
      </div>

      <h2 className="text-2xl font-bold font-heading text-deep tracking-tight mb-2">
        {isDbOutage ? "Database temporarily unavailable" : "Something went wrong"}
      </h2>
      <p className="text-sm text-slate-600 max-w-md mx-auto mb-6 leading-relaxed">
        {isDbOutage
          ? "We could not reach the database server right now. Check your database connectivity or try again in a moment."
          : rawMessage || "An unexpected error occurred while rendering this page."}
      </p>

      <div className="flex items-center gap-3">
        <button
          onClick={() => reset()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold bg-primary-600 text-white hover:bg-primary-700 transition-colors shadow-2xs cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Try again</span>
        </button>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
        >
          <Home className="w-4 h-4" />
          <span>Return to Dashboard</span>
        </Link>
      </div>
    </div>
  );
}
