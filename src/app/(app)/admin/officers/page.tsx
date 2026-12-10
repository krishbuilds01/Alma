import { redirect } from "next/navigation";
import { getAdminOfficersData } from "@/actions/admin";
import { AdminOfficersView } from "../_components/admin-officers-view";

export const dynamic = "force-dynamic";

export default async function AdminOfficersPage() {
  const result = await getAdminOfficersData();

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
          Unable to load officer directory
        </h1>
        <p className="mt-1">{result.error}</p>
      </div>
    );
  }

  return (
    <AdminOfficersView initialOfficers={result.officers} institutions={result.institutions} />
  );
}
