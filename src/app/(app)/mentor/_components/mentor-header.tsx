"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { useChatDrawer } from "@/components/shared/chat-drawer";
import { UserAccountMenu } from "@/components/shared/user-account-menu";
import { QuickJumpPalette } from "@/components/shared/quick-jump-palette";

interface MentorHeaderProps {
  user: {
    name?: string;
    avatarUrl?: string;
  };
  pendingRequestsCount?: number;
}

export function MentorHeader({ user, pendingRequestsCount = 0 }: MentorHeaderProps) {
  const pathname = usePathname();
  const chatDrawer = useChatDrawer();

  const tabs = [
    {
      label: "Dashboard",
      href: "/mentor/dashboard",
      badge: pendingRequestsCount > 0 ? pendingRequestsCount : undefined,
      hasDot: false,
    },
    { label: "Job Board", href: "/mentor/jobs", hasDot: false },
    { label: "Chat", href: "/mentor/chat", hasDot: true },
  ];

  return (
    <header className="sticky top-0 z-40 bg-parchment/92 backdrop-blur-md border-b border-[#E6DDD0] text-deep">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 h-16 sm:h-[70px] flex items-center justify-between gap-4">
        <div className="flex items-center gap-5 sm:gap-8 min-w-0">
          <Link
            href="/mentor/dashboard"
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

          <div className="relative min-w-0">
            <nav
              aria-label="Mentor workspace"
              className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent_100%)] sm:[mask-image:none]"
            >
              {tabs.map((tab) => {
                const isActive =
                  pathname === tab.href ||
                  (tab.href === "/mentor/dashboard" &&
                    (pathname === "/mentor" ||
                      pathname === "/mentor/dashboard" ||
                      pathname.startsWith("/mentor/mentees") ||
                      pathname.startsWith("/mentor/requests") ||
                      pathname.startsWith("/mentor/sessions"))) ||
                  pathname.startsWith(`${tab.href}/`);

                const isChatTrigger =
                  tab.href === "/mentor/chat" &&
                  chatDrawer &&
                  pathname !== "/mentor/chat";

                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    prefetch={true}
                    aria-current={isActive ? "page" : undefined}
                    onClick={(e) => {
                      if (
                        isChatTrigger &&
                        !e.metaKey &&
                        !e.ctrlKey &&
                        !e.shiftKey &&
                        !e.altKey
                      ) {
                        e.preventDefault();
                        chatDrawer.openChat();
                      }
                    }}
                    className={`min-h-[44px] px-4 py-2 rounded-full text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors active:scale-[0.98] ${
                      isActive
                        ? "bg-deep text-parchment font-medium"
                        : "text-body hover:text-deep hover:bg-parchment-strong/60"
                    }`}
                  >
                    <span>{tab.label}</span>

                    {tab.badge !== undefined && tab.badge > 0 && (
                      <span className="alma-pop-in px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-primary-600 text-white leading-none tabular-nums">
                        {tab.badge}
                      </span>
                    )}

                    {tab.hasDot && !tab.badge && (
                      <span className="w-1.5 h-1.5 rounded-full bg-primary-600" aria-hidden="true" />
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>

        <div className="flex items-center gap-2 -mr-1 sm:-mr-2 shrink-0">
          <QuickJumpPalette role="mentor" />
          <UserAccountMenu
            name={user.name || "Mentor"}
            avatarUrl={user.avatarUrl}
            profileHref="/mentor/profile"
            profileLabel="Profile & availability"
            fallbackInitials="ME"
          />
        </div>
      </div>
    </header>
  );
}
