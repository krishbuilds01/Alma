import { redirect } from "next/navigation";
import { getAdminSupportData } from "@/actions/admin-support";
import { AdminSupportView } from "../_components/admin-support-view";

export const dynamic = "force-dynamic";

export default async function AdminSupportPage() {
  const result = await getAdminSupportData();

  if (!result.success) {
    if (result.errorCode === "UNAUTHORIZED") redirect("/login");
    if (result.errorCode === "FORBIDDEN") redirect("/dashboard");

    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        <h1 className="font-heading text-lg font-semibold text-rose-900">
          Unable to load support workspace
        </h1>
        <p className="mt-1">{result.error}</p>
      </div>
    );
  }

  return (
    <AdminSupportView
      initialTickets={result.tickets}
      initialActiveTicketId={result.activeTicketId}
      initialMessages={result.messages}
    />
  );
}
