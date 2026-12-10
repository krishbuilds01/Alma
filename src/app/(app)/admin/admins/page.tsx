import { redirect } from "next/navigation";
import { getAdminAccountsData } from "@/actions/admin";
import { AdminAdminsView } from "../_components/admin-admins-view";

export const metadata = {
  title: "Administrators | Alma System Admin",
  description: "Provision and manage System Administrator credentials and access.",
};

export const dynamic = "force-dynamic";

export default async function AdminAdminsPage() {
  const result = await getAdminAccountsData();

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
          Unable to load administrator directory
        </h1>
        <p className="mt-1">{result.error}</p>
      </div>
    );
  }

  return (
    <AdminAdminsView
      currentAdminId={result.currentAdminId}
      initialAdmins={result.admins}
      institutions={result.institutions}
    />
  );
}
