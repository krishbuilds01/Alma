import { redirect } from "next/navigation";
import { getAdminPerformanceData } from "@/actions/admin-performance";
import { AdminPerformanceView } from "../_components/admin-performance-view";

export const dynamic = "force-dynamic";

export default async function AdminPerformancePage() {
  const result = await getAdminPerformanceData(24);

  if (!result.success) {
    if (result.errorCode === "UNAUTHORIZED") redirect("/login");
    if (result.errorCode === "FORBIDDEN") redirect("/dashboard");

    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        <h1 className="font-heading text-lg font-semibold text-rose-900">
          Unable to load performance telemetry
        </h1>
        <p className="mt-1">{result.error}</p>
      </div>
    );
  }

  return <AdminPerformanceView initialData={result.data} />;
}
