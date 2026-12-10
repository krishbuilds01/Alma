"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { performClientLogout } from "@/lib/client-logout";
import {
  LayoutGrid,
  ShieldCheck,
  Activity,
  Users,
  FileText,
  User,
  LogOut,
  Loader2,
  ExternalLink,
  ChevronDown,
  ShieldAlert,
  BarChart3,
  Check,
  LifeBuoy,
} from "lucide-react";

interface OfficerHeaderProps {
  user: {
    name?: string;
    role?: string;
    avatarUrl?: string;
  };
  pendingVerificationsCount?: number;
  stalledMentorshipsCount?: number;
  unresolvedGrievancesCount?: number;
  unreadSupportCount?: number;
}

export function OfficerHeader({
  user,
  pendingVerificationsCount = 0,
  stalledMentorshipsCount = 0,
  unresolvedGrievancesCount = 0,
  unreadSupportCount = 0,
}: OfficerHeaderProps) {
  const pathname = usePathname();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isOversightOpen, setIsOversightOpen] = useState(false);
  const [menuCoords, setMenuCoords] = useState<{ top: number; left: number } | null>(null);
  const oversightButtonRef = useRef<HTMLButtonElement>(null);
  const oversightMenuRef = useRef<HTMLDivElement>(null);

  const handleLogout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    const result = await performClientLogout("/login");
    if (!result.ok) {
      setIsLoggingOut(false);
      if (result.error) {
        window.alert(result.error);
      }
    }
  };

  useEffect(() => {
    if (!isOversightOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        oversightMenuRef.current &&
        !oversightMenuRef.current.contains(target) &&
        oversightButtonRef.current &&
        !oversightButtonRef.current.contains(target)
      ) {
        setIsOversightOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOversightOpen(false);
      }
    };

    const handleViewportChange = () => {
      setIsOversightOpen(false);
    };

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange);
    };
  }, [isOversightOpen]);

  const oversightItems = [
    {
      label: "Momentum",
      description: "Relationship health & stalled pairings",
      href: "/officer/momentum",
      icon: Activity,
      badge: stalledMentorshipsCount > 0 ? stalledMentorshipsCount : undefined,
    },
    {
      label: "Capacity Watchdog",
      description: "Mentor limits, saturation & intake locks",
      href: "/officer/capacity",
      icon: Users,
    },
    {
      label: "Audit Reports",
      description: "Program KPIs & compliance audit trail",
      href: "/officer/reports",
      icon: FileText,
    },
  ];

  const isOversightActive = oversightItems.some(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );

  const toggleOversightMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (isOversightOpen) {
      setIsOversightOpen(false);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 288;
    const clampedLeft = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - menuWidth - 12)
    );
    setMenuCoords({
      top: rect.bottom + 8,
      left: clampedLeft,
    });
    setIsOversightOpen(true);
  };

  const primaryTabsBefore = [
    { label: "Overview", href: "/officer", icon: LayoutGrid },
    {
      label: "Verifications",
      href: "/officer/verifications",
      icon: ShieldCheck,
      badge: pendingVerificationsCount > 0 ? pendingVerificationsCount : undefined,
      badgeTone: "amber",
    },
  ];

  const primaryTabsAfter = [
    {
      label: "Governance Hub",
      href: "/officer/governance",
      icon: ShieldAlert,
      badge: unresolvedGrievancesCount > 0 ? unresolvedGrievancesCount : undefined,
      badgeTone: "amber",
    },
    { label: "Profile", href: "/officer/profile", icon: User },
  ];

  const renderTabLink = (tab: {
    label: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: string;
  }) => {
    const Icon = tab.icon;
    const isActive =
      tab.href === "/officer"
        ? pathname === "/officer"
        : pathname === tab.href || pathname.startsWith(`${tab.href}/`);

    return (
      <Link
        key={tab.href}
        href={tab.href}
        prefetch={true}
        onClick={() => setIsOversightOpen(false)}
        className={`px-2.5 xl:px-3 py-1.5 rounded-full text-[13px] xl:text-sm font-semibold transition-colors duration-150 ease-out flex items-center gap-1.5 whitespace-nowrap shrink-0 relative active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:outline-none focus-visible:ring-offset-1 ${
          isActive
            ? "bg-primary-50 text-primary-600 shadow-2xs"
            : "text-slate-600 hover:text-deep hover:bg-slate-100/70"
        }`}
      >
        <Icon className={`w-4 h-4 ${isActive ? "text-primary-600" : "text-slate-500"}`} />
        <span>{tab.label}</span>
        {tab.badge !== undefined && (
          <span
            className={`ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
              tab.badgeTone === "rose"
                ? "bg-rose-100 text-rose-700"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {tab.badge}
          </span>
        )}
      </Link>
    );
  };

  const initials = user.name
    ? user.name
        .split(/\s+/)
        .map((p) => p[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "OF";

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-2xs transition-colors">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-6 h-16 sm:h-[68px] flex items-center justify-between gap-4">
        {/* Left: Brand Logo */}
        <Link
          href="/officer"
          className="inline-flex items-center group shrink-0 focus:outline-none"
          title="Alma · Alumni Mentorship Network"
        >
          <Image
            src="/modern-alumni-logo.png"
            alt="Alma · Alumni Mentorship Network"
            width={140}
            height={46}
            priority
            className="h-8 sm:h-9 w-auto object-contain transition-transform duration-150 group-hover:scale-[1.02]"
          />
        </Link>

        {/* Center: Navigation Tabs centered cleanly between left Logo and right Account */}
        <div className="relative flex-1 min-w-0 flex justify-start lg:justify-center">
          <nav className="flex items-center gap-1 xl:gap-1.5 overflow-x-auto lg:overflow-visible scrollbar-none py-1 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent_100%)] lg:[mask-image:none]">
            {primaryTabsBefore.map(renderTabLink)}

            {/* Grouped Oversight Dropdown Tab (Momentum, Capacity Watchdog, Audit Reports) */}
            <button
              ref={oversightButtonRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={isOversightOpen}
              onClick={toggleOversightMenu}
              className={`px-2.5 xl:px-3 py-1.5 rounded-full text-[13px] xl:text-sm font-semibold transition-colors duration-150 ease-out flex items-center gap-1.5 whitespace-nowrap shrink-0 relative active:scale-[0.98] cursor-pointer focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:outline-none focus-visible:ring-offset-1 ${
                isOversightActive || isOversightOpen
                  ? "bg-primary-50 text-primary-600 shadow-2xs"
                  : "text-slate-600 hover:text-deep hover:bg-slate-100/70"
              }`}
            >
              <BarChart3
                className={`w-4 h-4 ${
                  isOversightActive || isOversightOpen
                    ? "text-primary-600"
                    : "text-slate-500"
                }`}
              />
              <span>Oversight</span>
              {stalledMentorshipsCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                  {stalledMentorshipsCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  isOversightOpen ? "rotate-180 text-primary-600" : "text-slate-400"
                }`}
              />
            </button>

            {primaryTabsAfter.map(renderTabLink)}
          </nav>
        </div>

        {/* Right: Compact Officer Portal Badge & Profile Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden 2xl:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-primary-200 text-primary-600 text-xs font-semibold shadow-2xs">
            <ShieldCheck className="w-3.5 h-3.5 text-primary-600" />
            <span>Officer Portal</span>
            <ExternalLink className="w-3 h-3 text-primary-600" />
          </div>

          <div className="flex items-center gap-1.5">
            <Link
              href="/officer/support"
              title="Contact System Administration"
              aria-label="Contact System Administration"
              className={`relative p-2 rounded-full transition-colors ${
                pathname === "/officer/support" || pathname.startsWith("/officer/support/")
                  ? "bg-primary-50 text-primary-600"
                  : "text-slate-500 hover:text-deep hover:bg-slate-100/70"
              }`}
            >
              <LifeBuoy className="w-4 h-4" />
              {unreadSupportCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-primary-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadSupportCount}
                </span>
              )}
            </Link>

            <Link
              href="/officer/profile"
              className="flex items-center gap-2 p-1 lg:px-2 lg:py-1 rounded-full hover:bg-slate-100/70 transition-colors"
              title="View & Edit Officer Profile"
            >
              {user.avatarUrl ? (
                <div className="relative w-8 h-8 rounded-full overflow-hidden border border-primary-200 shrink-0">
                  <Image src={user.avatarUrl} alt="Officer avatar" fill className="object-cover" sizes="32px" />
                </div>
              ) : (
                <div className="w-8 h-8 rounded-full bg-primary-100 border border-primary-200 text-primary-700 font-bold text-xs flex items-center justify-center shrink-0">
                  {initials}
                </div>
              )}
              <span className="hidden xl:inline text-sm font-medium text-deep max-w-[130px] truncate">
                {user.name || "Officer"}
              </span>
            </Link>

            <form action="/api/v1/auth/logout" method="POST" onSubmit={handleLogout}>
              <button
                type="submit"
                disabled={isLoggingOut}
                title="Sign out"
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-full transition-colors cursor-pointer disabled:opacity-50"
              >
                {isLoggingOut ? (
                  <Loader2 className="w-4 h-4 animate-spin text-primary-600" />
                ) : (
                  <LogOut className="w-4 h-4" />
                )}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Fixed Oversight Dropdown Popover (unclipped by nav overflow-x-auto) */}
      {isOversightOpen && menuCoords && (
        <div
          ref={oversightMenuRef}
          role="menu"
          aria-label="Program Oversight navigation"
          style={{ top: menuCoords.top, left: menuCoords.left }}
          className="fixed z-50 w-72 rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-xl shadow-stone-900/10 backdrop-blur-md"
        >
          <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Program Oversight
          </div>
          <div className="space-y-0.5">
            {oversightItems.map((item) => {
              const Icon = item.icon;
              const isItemActive =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  role="menuitem"
                  onClick={() => setIsOversightOpen(false)}
                  className={`flex items-start justify-between gap-2.5 rounded-xl px-3 py-2.5 transition-colors ${
                    isItemActive
                      ? "bg-primary-50/90 text-primary-700"
                      : "text-slate-700 hover:bg-slate-50 hover:text-deep"
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                        isItemActive
                          ? "bg-white border-primary-200 text-primary-600"
                          : "bg-slate-50 border-slate-200/80 text-slate-500"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold leading-tight">
                          {item.label}
                        </span>
                        {item.badge !== undefined && (
                          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                        {item.description}
                      </p>
                    </div>
                  </div>
                  {isItemActive && (
                    <Check className="w-3.5 h-3.5 text-primary-600 shrink-0 mt-1" />
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </header>
  );
}
