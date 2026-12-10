import { redirect } from "next/navigation";
import { getAdminAlertsData } from "@/actions/admin-support";
import { AdminAlertsView } from "../_components/admin-alerts-view";

export const dynamic = "force-dynamic";

export default async function AdminAlertsPage() {
  const result = await getAdminAlertsData();

  if (!result.success) {
    if (result.errorCode === "UNAUTHORIZED") redirect("/login");
    if (result.errorCode === "FORBIDDEN") redirect("/dashboard");

    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        <h1 className="font-heading text-lg font-semibold text-rose-900">
          Unable to load system alerts
        </h1>
        <p className="mt-1">{result.error}</p>
      </div>
    );
  }

  return (
    <AdminAlertsView initialAlerts={result.alerts} initialSettings={result.settings} />
  );
}
