import Link from "next/link";
import Image from "next/image";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { verifySessionUser } from "@/lib/dal";
import { StationeryBackdrop } from "@/components/marketing/stationery-backdrop";
import {
  getRoleDashboard,
  isAdminRole,
  isMentorRole,
  isOfficerRole,
  isStudentRole,
} from "@/lib/token-verify";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Verify DB session before bouncing signed-in users away from auth pages
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("access_token")?.value;
    if (token) {
      const session = await verifySessionUser({ allowPendingTermination: true });
      if (!session) {
        redirect("/api/v1/auth/clear-session?next=%2Flogin");
      }
      if (session.terminationStatus === "pending_termination") {
        redirect("/account-notice");
      }
      if (
        isStudentRole(session.role) ||
        isMentorRole(session.role) ||
        isOfficerRole(session.role) ||
        isAdminRole(session.role)
      ) {
        redirect(getRoleDashboard(session.role));
      }
      redirect("/api/v1/auth/clear-session?next=%2Flogin");
    }
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err) {
      throw err;
    }
    // Keep /login and /register reachable during transient DB outages
  }

  return (
    <div className="min-h-screen flex flex-col justify-between relative alma-light-canvas text-deep selection:bg-primary-200 selection:text-deep">
      <StationeryBackdrop />

      {/* Top Header */}
      <header className="sticky top-0 z-40 flex items-center justify-between px-4 sm:px-10 py-4 bg-parchment/90 backdrop-blur-md border-b border-[#E6DDD0]">
        <Link
          href="/"
          className="inline-flex items-center"
          title="Alma · Alumni Mentorship Network"
        >
          <Image
            src="/modern-alumni-logo.png"
            alt="Alma · Alumni Mentorship Network"
            width={150}
            height={48}
            priority
            loading="eager"
            className="h-9 w-auto object-contain mix-blend-multiply"
          />
        </Link>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-body hover:text-deep px-4 py-2 rounded-full border border-[#DACFBE] bg-white/85 hover:bg-white"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
          <span>Back to Home</span>
        </Link>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-10 sm:py-14">
        {children}
      </main>

      {/* Bottom Footer */}
      <footer className="relative z-10 flex items-center justify-between px-4 sm:px-10 py-4 bg-parchment-strong/75 border-t border-[#E6DDD0] text-xs text-body">
        <div className="flex items-center gap-2.5">
          <Image
            src="/alma-emblem.png"
            alt="Alma Emblem"
            width={22}
            height={22}
            className="w-5.5 h-5.5 rounded-md object-contain"
          />
          <span className="font-medium text-deep">Alma Alumni Mentorship</span>
        </div>

        <div className="hidden sm:block text-body/75">
          Verified Students · Alumni Mentors · Institutions
        </div>
      </footer>
    </div>
  );
}
