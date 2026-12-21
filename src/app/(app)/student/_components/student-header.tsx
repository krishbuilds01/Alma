"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { UserAccountMenu } from "@/components/shared/user-account-menu";
import { useChatDrawer } from "@/components/shared/chat-drawer";
import { QuickJumpPalette } from "@/components/shared/quick-jump-palette";

interface StudentHeaderProps {
  user: {
    name?: string;
    avatarUrl?: string;
  };
}

export function StudentHeader({ user }: StudentHeaderProps) {
  const pathname = usePathname();
  const chatDrawer = useChatDrawer();

  const tabs = [
    { label: "Dashboard", href: "/student/dashboard" },
    { label: "Find Mentors", href: "/student/mentors" },
    { label: "Job Feed", href: "/student/jobs" },
    ...(chatDrawer ? [{ label: "Chat", href: "#chat-drawer", isChatTrigger: true }] : []),
  ];

  return (
    <header className="sticky top-0 z-40 bg-parchment/92 backdrop-blur-md border-b border-[#E6DDD0] text-deep">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 h-16 sm:h-[70px] flex items-center justify-between gap-4">
        <div className="flex items-center gap-5 sm:gap-8 min-w-0">
          <Link
            href="/student/dashboard"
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
              aria-label="Student workspace"
              className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent_100%)] sm:[mask-image:none]"
            >
              {tabs.map((tab) => {
                if (tab.isChatTrigger && chatDrawer) {
                  return (
                    <button
                      key="chat"
                      type="button"
                      onClick={() => chatDrawer.openChat()}
                      className="min-h-[44px] px-4 py-2 rounded-full text-sm font-medium text-body hover:text-deep hover:bg-parchment-strong/60 whitespace-nowrap shrink-0 flex items-center gap-2 transition-colors active:scale-[0.98] cursor-pointer"
                    >
                      <span>{tab.label}</span>
                      <span className="w-1.5 h-1.5 rounded-full bg-primary-600" aria-hidden="true" />
                    </button>
                  );
                }

                const isActive =
                  pathname === tab.href ||
                  (tab.href === "/student/dashboard" &&
                    (pathname === "/student" ||
                      pathname === "/dashboard" ||
                      pathname.startsWith("/student/mentorship") ||
                      pathname.startsWith("/student/analytics") ||
                      pathname === "/mentorship" ||
                      pathname === "/analytics")) ||
                  (tab.href === "/student/mentors" && pathname === "/mentors") ||
                  pathname.startsWith(`${tab.href}/`);

                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    prefetch={true}
                    aria-current={isActive ? "page" : undefined}
                    className={`min-h-[44px] px-4 py-2 rounded-full text-sm font-medium inline-flex items-center whitespace-nowrap shrink-0 transition-colors active:scale-[0.98] ${
                      isActive
                        ? "bg-deep text-parchment font-medium"
                        : "text-body hover:text-deep hover:bg-parchment-strong/60"
                    }`}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>

        <div className="flex items-center gap-2 -mr-1 sm:-mr-2 shrink-0">
          <QuickJumpPalette role="student" />
          <UserAccountMenu
            name={user.name || "Student"}
            avatarUrl={user.avatarUrl}
            profileHref="/student/profile"
            profileLabel="Profile & portfolio"
            fallbackInitials="ST"
          />
        </div>
      </div>
    </header>
  );
}
