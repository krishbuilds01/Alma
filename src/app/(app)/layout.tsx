import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { NavigationProgressBar } from "@/components/shared/navigation-progress-bar";
import { StationeryBackdrop } from "@/components/marketing/stationery-backdrop";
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
    <div className="alma-app-shell alma-light-canvas min-h-screen text-deep relative selection:bg-primary-200 selection:text-deep">
      <StationeryBackdrop subtle />
      <Suspense fallback={null}>
        <NavigationProgressBar />
      </Suspense>
      {maintenanceNotice && (
        <div
          role="status"
          className={`relative z-20 border-b px-4 py-2 text-center text-xs font-medium ${
            maintenanceNotice.severity === "warning"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-[#E6DDD0] bg-parchment text-deep"
          }`}
        >
          <span>{maintenanceNotice.message}</span>
        </div>
      )}
      <div className="relative z-10 flex min-h-screen flex-col">{children}</div>
    </div>
  );
}
