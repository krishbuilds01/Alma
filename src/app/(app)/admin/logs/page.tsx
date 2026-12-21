import { redirect } from "next/navigation";
import { getAdminLogsData } from "@/actions/admin-telemetry";
import { isGrafanaLokiConfigured } from "@/lib/loki-logger";
import { AdminLogsView } from "../_components/admin-logs-view";

export const dynamic = "force-dynamic";

export default async function AdminLogsPage() {
  const result = await getAdminLogsData();

  if (!result.success) {
    if (result.errorCode === "UNAUTHORIZED") redirect("/login");
    if (result.errorCode === "FORBIDDEN") redirect("/dashboard");

    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        <h1 className="font-heading text-lg font-semibold text-rose-900">
          Unable to load logs explorer
        </h1>
        <p className="mt-1">{result.error}</p>
      </div>
    );
  }

  return (
    <AdminLogsView
      initialSystemLogs={result.systemLogs}
      initialStats24h={result.logStats24h}
      initialAuditLogs={result.databaseAuditLogs}
      initialCollections={result.collections}
      lokiConfigured={isGrafanaLokiConfigured()}
    />
  );
}
