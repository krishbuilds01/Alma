import Link from "next/link";
import Image from "next/image";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { verifySessionUser } from "@/lib/dal";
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
    <div className="min-h-screen flex flex-col justify-between relative bg-background selection:bg-primary-100 selection:text-primary-900">
      {/* Fixed Top Header */}
      <header className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-6 sm:px-12 py-5 bg-background/85 backdrop-blur-md border-b border-primary-600/10">
        <Link
          href="/"
          className="inline-flex items-center group focus:outline-none"
          title="Alma · Alumni Mentorship Network"
        >
          <Image
            src="/modern-alumni-logo.png"
            alt="Alma · Alumni Mentorship Network"
            width={140}
            height={46}
            priority
            className="h-9 sm:h-10 w-auto object-contain transition-transform duration-150 group-hover:scale-[1.02]"
          />
        </Link>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 hover:text-deep px-4 py-2 rounded-full border border-slate-200/80 bg-white/80 hover:bg-white shadow-2xs transition-all"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-primary-600" />
          <span>Back to Home</span>
        </Link>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 flex items-center justify-center px-4 pt-24 pb-20 sm:pt-28 sm:pb-24">
        {children}
      </main>

      {/* Fixed Bottom Footer */}
      <footer className="fixed bottom-0 left-0 right-0 z-50 flex items-center justify-between px-6 sm:px-12 py-3 bg-background/90 backdrop-blur-md border-t border-primary-600/10 text-[11px]">
        {/* Left Side */}
        <div className="flex items-center gap-2">
          <Image
            src="/alma-emblem.png"
            alt="Alma Emblem"
            width={20}
            height={20}
            className="w-5 h-5 rounded-md object-contain"
          />
          <span className="font-semibold tracking-wider text-deep">ALMA NETWORK</span>
        </div>

        {/* Middle */}
        <div className="hidden md:block tracking-widest text-slate-400 font-medium text-[10px]">
          STUDENT &bull; ALUMNI &bull; INSTITUTION
        </div>

        {/* Right Side */}
        <div className="tracking-wide text-slate-500 font-medium text-[10px]">
          VERIFIED MENTORSHIP PLATFORM
        </div>
      </footer>
    </div>
  );
}
