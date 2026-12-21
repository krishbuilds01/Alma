import { redirect } from "next/navigation";
import { getOfficerSupportData } from "@/actions/admin-support";
import { OfficerSupportView } from "../_components/officer-support-view";

export const dynamic = "force-dynamic";

export default async function OfficerSupportPage() {
  const result = await getOfficerSupportData();

  if (!result.success) {
    if (result.error.toLowerCase().includes("unauthorized")) {
      redirect("/api/v1/auth/clear-session?next=%2Fofficer%2Fsupport");
    }

    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        <h1 className="font-heading text-lg font-semibold text-rose-900">
          Unable to load support workspace
        </h1>
        <p className="mt-1">{result.error}</p>
      </div>
    );
  }

  return (
    <OfficerSupportView
      initialTickets={result.tickets}
      initialActiveTicketId={result.activeTicketId}
      initialMessages={result.messages}
    />
  );
}
