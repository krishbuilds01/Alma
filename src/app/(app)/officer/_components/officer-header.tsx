"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  ShieldCheck,
  Activity,
  Users,
  FileText,
  ChevronDown,
  ShieldAlert,
  Check,
  LifeBuoy,
} from "lucide-react";
import { UserAccountMenu } from "@/components/shared/user-account-menu";
import { QuickJumpPalette } from "@/components/shared/quick-jump-palette";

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
  const [isOversightOpen, setIsOversightOpen] = useState(false);
  const [menuCoords, setMenuCoords] = useState<{ top: number; left: number } | null>(null);
  const oversightButtonRef = useRef<HTMLButtonElement>(null);
  const oversightMenuRef = useRef<HTMLDivElement>(null);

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
  ];

  const renderTabLink = (tab: {
    label: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: string;
  }) => {
    void tab.icon;
    const isActive =
      tab.href === "/officer"
        ? pathname === "/officer"
        : pathname === tab.href || pathname.startsWith(`${tab.href}/`);

    return (
      <Link
        key={tab.href}
        href={tab.href}
        prefetch={true}
        aria-current={isActive ? "page" : undefined}
        onClick={() => setIsOversightOpen(false)}
        className={`px-3.5 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 relative transition-colors active:scale-[0.98] ${
          isActive
            ? "bg-deep text-parchment font-medium"
            : "text-body hover:text-deep hover:bg-parchment-strong/60"
        }`}
      >
        <span>{tab.label}</span>
        {tab.badge !== undefined && (
          <span
            className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none tabular-nums ${
              tab.badgeTone === "rose"
                ? "bg-rose-600 text-white"
                : "bg-primary-600 text-white"
            }`}
          >
            {tab.badge}
          </span>
        )}
      </Link>
    );
  };

  return (
    <header className="sticky top-0 z-40 bg-parchment/92 backdrop-blur-md border-b border-[#E6DDD0] text-deep">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 h-16 sm:h-[70px] flex items-center justify-between gap-4">
        <Link
          href="/officer"
          className="inline-flex items-center shrink-0 min-h-[44px]"
          title="Alma · Alumni Mentorship Network"
        >
          <Image
            src="/modern-alumni-logo.png"
            alt="Alma"
            width={176}
            height={56}
            priority
            loading="eager"
            className="h-10 sm:h-11 w-auto object-contain mix-blend-multiply"
          />
        </Link>

        <div className="relative flex-1 min-w-0 flex justify-start lg:justify-center">
          <nav className="flex items-center gap-1 overflow-x-auto lg:overflow-visible scrollbar-none py-1 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent_100%)] lg:[mask-image:none]">
            {primaryTabsBefore.map(renderTabLink)}

            <button
              ref={oversightButtonRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={isOversightOpen}
              onClick={toggleOversightMenu}
              className={`px-3.5 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 relative transition-colors active:scale-[0.98] ${
                isOversightActive || isOversightOpen
                  ? "bg-deep text-parchment font-medium"
                  : "text-body hover:text-deep hover:bg-parchment-strong/60"
              }`}
            >
              <span>Oversight</span>
              {stalledMentorshipsCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none bg-rose-600 text-white tabular-nums">
                  {stalledMentorshipsCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  isOversightOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {primaryTabsAfter.map(renderTabLink)}
          </nav>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 -mr-1 sm:-mr-2">
          <QuickJumpPalette role="officer" />
          <Link
            href="/officer/support"
            title="Contact System Administration"
            aria-label="Contact System Administration"
            className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors ${
              pathname === "/officer/support" || pathname.startsWith("/officer/support/")
                ? "bg-deep text-parchment"
                : "text-body hover:text-deep hover:bg-parchment-strong/75"
            }`}
          >
            <LifeBuoy className="w-4 h-4" />
            {unreadSupportCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-md bg-primary-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadSupportCount}
              </span>
            )}
          </Link>

          <UserAccountMenu
            name={user.name || "Officer"}
            avatarUrl={user.avatarUrl}
            profileHref="/officer/profile"
            profileLabel="Officer profile"
            fallbackInitials="OF"
          />
        </div>
      </div>

      {isOversightOpen && menuCoords && (
        <div
          ref={oversightMenuRef}
          role="menu"
          aria-label="Program Oversight navigation"
          style={{ top: menuCoords.top, left: menuCoords.left }}
          className="alma-step-enter fixed z-50 w-72 rounded-2xl border border-[#E6DDD0] bg-white p-1.5 shadow-xl shadow-deep/10"
        >
          <div className="px-3 py-1.5 text-[11px] font-semibold text-body">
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
                      ? "bg-parchment text-deep"
                      : "text-body hover:bg-parchment/60 hover:text-deep"
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                        isItemActive
                          ? "bg-white border-primary-300 text-primary-700"
                          : "bg-parchment border-[#E6DDD0] text-body"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-deep leading-tight">
                          {item.label}
                        </span>
                        {item.badge !== undefined && (
                          <span className="px-1.5 py-0.2 rounded-md text-[10px] font-bold bg-rose-100 text-rose-700 tabular-nums">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-body leading-snug mt-0.5">
                        {item.description}
                      </p>
                    </div>
                  </div>
                  {isItemActive && (
                    <Check className="w-3.5 h-3.5 text-primary-700 shrink-0 mt-1" />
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
