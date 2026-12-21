import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import { connectDB } from "@/lib/db";
import { SupportTicket } from "@/lib/models";
import { getRoleDashboard, isAdminRole } from "@/lib/token-verify";
import { AdminHeader } from "./_components/admin-header";

export const dynamic = "force-dynamic";

export default async function AdminPortalLayout({ children }: { children: ReactNode }) {
  const session = await verifySessionUser();

  if (!session) {
    redirect("/login");
  }

  if (!isAdminRole(session.role)) {
    redirect(getRoleDashboard(session.role));
  }

  let unreadSupportCount = 0;
  try {
    await connectDB();
    unreadSupportCount = await SupportTicket.countDocuments({
      status: { $ne: "resolved" },
      unreadByAdmin: { $gt: 0 },
    });
  } catch {
    // Non-fatal in layout header
  }

  return (
    <div className="flex min-h-screen flex-col text-deep">
      <AdminHeader
        userName={session.name ?? "Administrator"}
        userEmail={session.email ?? ""}
        unreadSupportCount={unreadSupportCount}
      />
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {children}
      </main>
    </div>
  );
}
