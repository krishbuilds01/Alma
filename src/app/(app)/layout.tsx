import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { NavigationProgressBar } from "@/components/shared/navigation-progress-bar";
import { verifySessionUser } from "@/lib/dal";
import { getPlatformOpsSettings, type SerializedMaintenanceNotice } from "@/lib/admin-alerts";
import { isAdminRole } from "@/lib/token-verify";

export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await verifySessionUser({ allowPendingTermination: true });
  if (session?.terminationStatus === "pending_termination") {
    redirect("/account-notice");
  }

  let maintenanceNotice: SerializedMaintenanceNotice | null = null;
  if (session && !isAdminRole(session.role)) {
    try {
      const settings = await getPlatformOpsSettings();
      if (settings.maintenanceNotice.enabled) {
        maintenanceNotice = settings.maintenanceNotice;
      }
    } catch {
      // Non-blocking fallback
    }
  }

  return (
    <div className="min-h-screen bg-background text-slate-800 selection:bg-blue-100 selection:text-blue-600">
      <Suspense fallback={null}>
        <NavigationProgressBar />
      </Suspense>
      {maintenanceNotice && (
        <div
          role="status"
          className={`border-b px-4 py-2 text-center text-xs font-medium ${
            maintenanceNotice.severity === "warning"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-[#fed7aa] bg-[#fff7ed] text-[#2d2038]"
          }`}
        >
          <span>{maintenanceNotice.message}</span>
        </div>
      )}
      {children}
    </div>
  );
}
