"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  Database,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { performClientLogout } from "@/lib/client-logout";

interface AdminHeaderProps {
  userName: string;
  userEmail: string;
  unreadSupportCount?: number;
}

const PRIMARY_NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true, hasSupportBadge: false },
  { href: "/admin/officers", label: "Officers", icon: Users, exact: false, hasSupportBadge: false },
  { href: "/admin/support", label: "Support", icon: MessageSquare, exact: false, hasSupportBadge: true },
  { href: "/admin/health", label: "Health", icon: Activity, exact: false, hasSupportBadge: false },
  { href: "/admin/logs", label: "Logs", icon: Database, exact: false, hasSupportBadge: false },
  { href: "/admin/security", label: "Security", icon: ShieldCheck, exact: false, hasSupportBadge: false },
] as const;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AD";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AdminHeader({
  userName,
  userEmail,
  unreadSupportCount = 0,
}: AdminHeaderProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const initials = getInitials(userName || userEmail);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError(null);
    const result = await performClientLogout("/login");
    if (!result.ok) {
      setLogoutError(result.error || "Sign out failed");
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#E6DDD0] bg-parchment/90 backdrop-blur-md text-deep">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
        <div className="flex shrink-0 items-center gap-3">
          <Link href="/admin" className="flex items-center gap-2.5">
            <Image
              src="/modern-alumni-logo.png"
              alt="Alma"
              width={118}
              height={36}
              className="h-8 w-auto object-contain mix-blend-multiply"
              priority
              loading="eager"
            />
          </Link>
          <span className="hidden h-4 w-px bg-[#DFD5C5] sm:inline-block" aria-hidden="true" />
          <span className="hidden text-xs font-semibold text-primary-700 sm:inline">
            Admin
          </span>
        </div>

        <nav
          aria-label="System Admin navigation"
          className="hidden items-center gap-1 md:flex lg:flex-1 lg:justify-center"
        >
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = item.exact
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const badgeCount = item.hasSupportBadge ? unreadSupportCount : 0;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium active:scale-[0.98] ${
                  isActive
                    ? "bg-deep text-parchment font-semibold"
                    : "text-body hover:bg-parchment-strong/75 hover:text-deep"
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${isActive ? "text-primary-300" : "text-body/75"}`} />
                <span>{item.label}</span>
                {badgeCount > 0 && (
                  <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-md bg-primary-600 px-1 text-[10px] font-bold text-white tabular-nums">
                    {badgeCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2.5">
          <div className="hidden items-center gap-2.5 rounded-xl border border-[#E6DDD0] bg-white py-1 pl-1.5 pr-3 sm:flex">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-parchment-strong font-serif text-xs font-semibold text-deep">
              {initials}
            </span>
            <div className="leading-tight">
              <p className="max-w-[130px] truncate text-xs font-semibold text-deep">
                {userName || "Administrator"}
              </p>
              <p className="max-w-[130px] truncate text-[11px] text-body">{userEmail}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            title="Sign out"
            aria-label="Sign out"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DDD0] bg-white px-2.5 py-1.5 text-xs font-medium text-body hover:bg-parchment-strong/60 hover:text-deep disabled:opacity-50 active:scale-95"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden xl:inline">{signingOut ? "Signing out..." : "Sign out"}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD0] bg-white text-deep md:hidden"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {logoutError && (
        <div className="border-t border-rose-200 bg-rose-50 px-4 py-1.5 text-center text-xs text-rose-700">
          {logoutError}
        </div>
      )}

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="alma-step-enter border-t border-[#E6DDD0] bg-[#FAF6F0] px-4 py-3 md:hidden">
          <div className="mb-2 flex items-center justify-between rounded-lg border border-[#E6DDD0] bg-white px-3 py-2 text-xs">
            <span className="font-semibold text-deep">{userName || "Administrator"}</span>
            <span className="text-muted">{userEmail}</span>
          </div>
          <nav className="flex flex-col gap-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
              const badgeCount = item.hasSupportBadge ? unreadSupportCount : 0;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-deep text-parchment shadow-sm"
                      : "text-body hover:bg-white hover:text-deep"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 ${isActive ? "text-primary-400" : "text-muted"}`} />
                    <span>{item.label}</span>
                  </span>
                  {badgeCount > 0 && (
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                        isActive ? "bg-primary-600 text-white" : "bg-deep text-parchment"
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </header>
  );
}
