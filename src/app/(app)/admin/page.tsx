import { redirect } from "next/navigation";
import { getAdminOverviewData } from "@/actions/admin";
import { AdminOverviewView } from "./_components/admin-overview-view";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  const result = await getAdminOverviewData();

  if (!result.success) {
    if (result.errorCode === "UNAUTHORIZED") {
      redirect("/login");
    }
    if (result.errorCode === "FORBIDDEN") {
      redirect("/dashboard");
    }

    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        <h1 className="font-heading text-lg font-semibold text-rose-900">
          Unable to load system overview
        </h1>
        <p className="mt-1">{result.error}</p>
      </div>
    );
  }

  return (
    <AdminOverviewView
      admin={result.admin}
      officerSummary={result.officerSummary}
      adminSummary={result.adminSummary}
      services={result.services}
      runtime={result.runtime}
      recentLogs={result.recentLogs}
    />
  );
}
