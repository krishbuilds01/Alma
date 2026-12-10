"use client";

import React from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  console.error("[Global Error Boundary]:", error);

  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center bg-[#faf8f5] px-4 text-stone-900">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-2xl p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-stone-900 mb-2">
            Something went wrong
          </h1>
          <p className="text-sm text-stone-500 mb-6">
            An unexpected error interrupted loading this page. Your account and data remain safe.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold rounded-xl bg-stone-900 text-white hover:bg-stone-800 transition-colors cursor-pointer"
          >
            Try Again
          </button>
        </div>
      </body>
    </html>
  );
}
