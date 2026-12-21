function Block({ className = "" }: { className?: string }) {
  return <div className={`alma-skeleton rounded-xl ${className}`} />;
}

export default function AppSegmentLoading() {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-10" aria-busy="true" aria-label="Loading">
      <div className="flex items-center justify-between gap-4 border-b border-[#E6DDD0] pb-4">
        <div className="flex items-center gap-3">
          <Block className="h-10 w-10 rounded-full" />
          <Block className="h-5 w-28" />
        </div>
        <div className="hidden items-center gap-2 md:flex">
          <Block className="h-9 w-24 rounded-full" />
          <Block className="h-9 w-24 rounded-full" />
          <Block className="h-9 w-24 rounded-full" />
        </div>
        <Block className="h-10 w-10 rounded-full" />
      </div>

      <div className="mt-8 space-y-3">
        <Block className="h-9 w-72 max-w-full" />
        <Block className="h-4 w-96 max-w-full" />
      </div>

      <div className="mt-8 grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-2xl border border-[#E6DDD0] bg-white p-5">
            <Block className="h-3 w-20" />
            <Block className="mt-4 h-8 w-16" />
            <Block className="mt-3 h-3 w-28 max-w-full" />
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 rounded-2xl border border-[#E6DDD0] bg-white p-5 lg:col-span-2">
          <Block className="h-5 w-40" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-4">
              <Block className="h-11 w-11 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <Block className="h-4 w-48 max-w-full" />
                <Block className="h-3 w-64 max-w-full" />
              </div>
              <Block className="hidden h-8 w-20 shrink-0 rounded-full sm:block" />
            </div>
          ))}
        </div>
        <div className="space-y-4 rounded-2xl border border-[#E6DDD0] bg-white p-5">
          <Block className="h-5 w-32" />
          <Block className="h-28 w-full" />
          <Block className="h-4 w-full" />
          <Block className="h-4 w-3/4" />
          <Block className="h-10 w-full rounded-full" />
        </div>
      </div>
    </div>
  );
}
