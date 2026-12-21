export default function AppSegmentLoading() {
  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-8 animate-pulse space-y-6">
      <div className="h-8 w-56 rounded-lg bg-[#EFE7DA]" />
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="h-28 rounded-2xl bg-[#EFE7DA]/80" />
        <div className="h-28 rounded-2xl bg-[#EFE7DA]/80" />
        <div className="h-28 rounded-2xl bg-[#EFE7DA]/80" />
        <div className="h-28 rounded-2xl bg-[#EFE7DA]/80" />
      </div>
      <div className="h-64 rounded-2xl bg-[#EFE7DA]/60" />
    </div>
  );
}
