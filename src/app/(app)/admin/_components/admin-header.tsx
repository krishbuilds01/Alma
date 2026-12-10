"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Bell,
  ChevronDown,
  Database,
  DollarSign,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  ShieldCheck,
  Terminal,
  Users,
  X,
} from "lucide-react";
import { performClientLogout } from "@/lib/client-logout";

interface AdminHeaderProps {
  userName: string;
  userEmail: string;
  unreadSupportCount?: number;
  openAlertsCount?: number;
}

const PRIMARY_NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true, badgeKey: null },
  { href: "/admin/admins", label: "Admins", icon: ShieldCheck, exact: false, badgeKey: null },
  { href: "/admin/officers", label: "Officers", icon: Users, exact: false, badgeKey: null },
  { href: "/admin/support", label: "Support", icon: MessageSquare, exact: false, badgeKey: "support" },
  { href: "/admin/alerts", label: "Alerts", icon: Bell, exact: false, badgeKey: "alerts" },
] as const;

const TELEMETRY_ITEMS = [
  {
    href: "/admin/health",
    label: "System Health",
    description: "Service probes, MongoDB stats & Render runtime",
    icon: Activity,
  },
  {
    href: "/admin/logs",
    label: "System & DB Logs",
    description: "30-day system log, AuditLog & collection storage",
    icon: Database,
  },
  {
    href: "/admin/costs",
    label: "Costs & Quotas",
    description: "Usage meters, monthly budgets & billing hooks",
    icon: DollarSign,
  },
  {
    href: "/admin/performance",
    label: "Latency & Load Tests",
    description: "p50 / p95 / p99 route telemetry & CLI benchmark reports",
    icon: Gauge,
  },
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
  openAlertsCount = 0,
}: AdminHeaderProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const initials = getInitials(userName || userEmail);
  const isTelemetryActive = TELEMETRY_ITEMS.some(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setTelemetryOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setTelemetryOpen(false);
        setMobileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  function getBadgeCount(badgeKey: "support" | "alerts" | null): number {
    if (badgeKey === "support") return unreadSupportCount;
    if (badgeKey === "alerts") return openAlertsCount;
    return 0;
  }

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
    <header className="sticky top-0 z-40 border-b border-[#eee7e0] bg-[#fffcf8]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Left: Brand & Portal Context */}
        <div className="flex shrink-0 items-center gap-3">
          <Link href="/admin" className="flex items-center gap-2.5 focus:outline-none">
            <Image
              src="/modern-alumni-logo.png"
              alt="Alma"
              width={108}
              height={32}
              className="h-7 w-auto object-contain"
              priority
            />
          </Link>
          <span className="hidden h-4 w-px bg-[#eee7e0] sm:inline-block" aria-hidden="true" />
          <span className="hidden items-center gap-1.5 rounded-md bg-[#2d2038] px-2.5 py-1 text-xs font-medium text-[#fffcf8] sm:inline-flex">
            <Terminal className="h-3.5 w-3.5 text-[#fb923c]" />
            System Admin
          </span>
        </div>

        {/* Center: Primary Navigation */}
        <nav
          aria-label="System Admin navigation"
          className="hidden items-center gap-1 md:flex lg:flex-1 lg:justify-center"
        >
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = item.exact
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const badgeCount = getBadgeCount(item.badgeKey);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-[#ffedd5] text-[#d96b0b]"
                    : "text-[#57505f] hover:bg-[#fff7ed] hover:text-[#2d2038]"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-semibold ${
                      item.badgeKey === "alerts"
                        ? "bg-rose-600 text-white"
                        : "bg-[#f97316] text-white"
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </Link>
            );
          })}

          {/* Operations & Telemetry Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setTelemetryOpen((prev) => !prev)}
              aria-expanded={telemetryOpen}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                isTelemetryActive || telemetryOpen
                  ? "bg-[#ffedd5] text-[#d96b0b]"
                  : "text-[#57505f] hover:bg-[#fff7ed] hover:text-[#2d2038]"
              }`}
            >
              <Activity className="h-4 w-4" />
              <span>Telemetry</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  telemetryOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {telemetryOpen && (
              <div className="absolute left-0 top-full z-50 mt-2 w-72 rounded-2xl border border-[#eee7e0] bg-white p-1.5 shadow-xl shadow-stone-900/10">
                {TELEMETRY_ITEMS.map((sub) => {
                  const SubIcon = sub.icon;
                  const subActive =
                    pathname === sub.href || pathname.startsWith(`${sub.href}/`);
                  return (
                    <Link
                      key={sub.href}
                      href={sub.href}
                      onClick={() => setTelemetryOpen(false)}
                      className={`flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors ${
                        subActive
                          ? "bg-[#fff7ed] text-[#d96b0b]"
                          : "text-[#2d2038] hover:bg-[#fffcf8]"
                      }`}
                    >
                      <SubIcon
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          subActive ? "text-[#d96b0b]" : "text-[#57505f]"
                        }`}
                      />
                      <div>
                        <p className="text-xs font-semibold">{sub.label}</p>
                        <p className="text-[11px] text-[#57505f]">{sub.description}</p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <Link
            href="/admin/security"
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
              pathname === "/admin/security" || pathname.startsWith("/admin/security/")
                ? "bg-[#ffedd5] text-[#d96b0b]"
                : "text-[#57505f] hover:bg-[#fff7ed] hover:text-[#2d2038]"
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Security</span>
          </Link>
        </nav>

        {/* Right: Admin Account & Sign Out */}
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="hidden items-center gap-2.5 rounded-full border border-[#eee7e0] bg-white py-1 pl-1.5 pr-3 sm:flex">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#2d2038] text-xs font-semibold text-white">
              {initials}
            </span>
            <div className="leading-tight">
              <p className="max-w-[130px] truncate text-xs font-semibold text-[#2d2038]">
                {userName || "Administrator"}
              </p>
              <p className="max-w-[130px] truncate text-[11px] text-[#57505f]">{userEmail}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            title="Sign out"
            aria-label="Sign out"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#eee7e0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#57505f] transition-colors hover:border-[#fed7aa] hover:bg-[#fff7ed] hover:text-[#2d2038] disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden xl:inline">{signingOut ? "Signing out..." : "Sign out"}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#eee7e0] bg-white text-[#2d2038] md:hidden"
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
        <div className="border-t border-[#eee7e0] bg-white px-4 py-3 md:hidden">
          <div className="mb-2 flex items-center justify-between rounded-lg bg-[#fffcf8] px-3 py-2 text-xs">
            <span className="font-semibold text-[#2d2038]">{userName || "Administrator"}</span>
            <span className="text-[#57505f]">{userEmail}</span>
          </div>
          <nav className="flex flex-col gap-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
              const badgeCount = getBadgeCount(item.badgeKey);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium ${
                    isActive
                      ? "bg-[#ffedd5] text-[#d96b0b]"
                      : "text-[#57505f] hover:bg-[#fff7ed] hover:text-[#2d2038]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                  {badgeCount > 0 && (
                    <span className="rounded-full bg-[#2d2038] px-2 py-0.5 text-[10px] font-semibold text-white">
                      {badgeCount}
                    </span>
                  )}
                </Link>
              );
            })}

            <div className="mt-1 border-t border-[#eee7e0] pt-1">
              {TELEMETRY_ITEMS.map((sub) => {
                const SubIcon = sub.icon;
                const isActive = pathname === sub.href || pathname.startsWith(`${sub.href}/`);
                return (
                  <Link
                    key={sub.href}
                    href={sub.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium ${
                      isActive
                        ? "bg-[#ffedd5] text-[#d96b0b]"
                        : "text-[#57505f] hover:bg-[#fff7ed] hover:text-[#2d2038]"
                    }`}
                  >
                    <SubIcon className="h-4 w-4" />
                    <span>{sub.label}</span>
                  </Link>
                );
              })}

              <Link
                href="/admin/security"
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium ${
                  pathname === "/admin/security"
                    ? "bg-[#ffedd5] text-[#d96b0b]"
                    : "text-[#57505f] hover:bg-[#fff7ed] hover:text-[#2d2038]"
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Security</span>
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
