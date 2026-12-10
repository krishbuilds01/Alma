export default function AppSegmentLoading() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 animate-pulse space-y-6">
      <div className="h-8 w-56 rounded-lg bg-stone-200/70" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="h-36 rounded-2xl bg-stone-200/50" />
        <div className="h-36 rounded-2xl bg-stone-200/50" />
        <div className="h-36 rounded-2xl bg-stone-200/50" />
      </div>
      <div className="h-64 rounded-2xl bg-stone-200/40" />
    </div>
  );
}
