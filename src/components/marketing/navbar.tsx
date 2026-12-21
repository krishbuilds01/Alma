"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, ArrowRight } from "lucide-react";

interface NavbarProps {
  userDashboardUrl?: string | null;
}

export function MarketingNavbar({ userDashboardUrl }: NavbarProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks = [
    { label: "Features", href: "/features" },
    { label: "How it works", href: "/how-it-works" },
    { label: "Community", href: "/community" },
  ];

  return (
    <header className="sticky top-0 z-50 w-full bg-parchment/90 backdrop-blur-md border-b border-[#E6DDD0] text-deep">
      <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-6">
        <Link
          href="/"
          aria-current={pathname === "/" ? "page" : undefined}
          className="inline-flex items-center shrink-0"
          title="Alma · Alumni Mentorship Network"
        >
          <Image
            src="/modern-alumni-logo.png"
            alt="Alma · Alumni Mentorship Network"
            width={156}
            height={52}
            priority
            loading="eager"
            className="h-9 sm:h-10 w-auto object-contain mix-blend-multiply"
          />
        </Link>

        {/* Desktop Nav & Auth */}
        <nav aria-label="Primary" className="hidden md:flex items-center gap-2 shrink-0">
          {navLinks.map((link) => {
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActive ? "page" : undefined}
                className={`px-3.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap ${
                  isActive
                    ? "text-primary-700 bg-primary-100/70 font-semibold"
                    : "text-body hover:text-deep hover:bg-parchment-strong/70"
                }`}
              >
                {link.label}
              </Link>
            );
          })}

          <div className="h-4 w-px bg-[#DFD5C5] mx-2" aria-hidden="true" />

          {userDashboardUrl ? (
            <Link
              href={userDashboardUrl}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full text-sm font-semibold bg-primary-600 hover:bg-primary-700 text-white"
            >
              <span>Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          ) : (
            <div className="flex items-center gap-2.5">
              <Link
                href="/login"
                aria-current={pathname === "/login" ? "page" : undefined}
                className="px-4 py-2 rounded-full text-sm font-medium text-deep border border-[#DACFBE] bg-white/75 hover:bg-white"
              >
                Login
              </Link>
              <Link
                href="/register"
                aria-current={pathname === "/register" ? "page" : undefined}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-sm font-medium border border-[#D5C9B6] bg-white text-deep hover:border-deep/40 hover:bg-parchment-strong/40 transition-colors"
              >
                <span>Get started</span>
              </Link>
            </div>
          )}
        </nav>

        {/* Mobile Menu Trigger */}
        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-site-menu"
          aria-label="Toggle navigation menu"
          className="md:hidden p-2 rounded-lg text-deep hover:bg-parchment-strong"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          id="mobile-site-menu"
          className="md:hidden border-t border-[#E6DDD0] bg-parchment px-4 py-4 space-y-3"
        >
          <div className="flex flex-col gap-1">
            <Link
              href="/"
              aria-current={pathname === "/" ? "page" : undefined}
              onClick={() => setMobileMenuOpen(false)}
              className={`px-3 py-2 rounded-lg text-sm font-medium ${
                pathname === "/" ? "bg-primary-100 text-primary-800" : "text-body hover:bg-parchment-strong"
              }`}
            >
              Home
            </Link>
            {navLinks.map((link) => {
              const isActive = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`px-3 py-2 rounded-lg text-sm font-medium ${
                    isActive
                      ? "bg-primary-100 text-primary-800"
                      : "text-body hover:bg-parchment-strong"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </div>

          <div className="pt-2 border-t border-[#E6DDD0] flex flex-col gap-2">
            {userDashboardUrl ? (
              <Link
                href={userDashboardUrl}
                onClick={() => setMobileMenuOpen(false)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full text-sm font-semibold bg-primary-600 text-white"
              >
                <span>Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center justify-center px-4 py-2.5 rounded-full text-sm font-medium border border-[#DACFBE] bg-white text-deep"
                >
                  Login
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center justify-center px-4 py-2.5 rounded-full text-sm font-medium border border-[#D5C9B6] bg-white text-deep"
                >
                  Get started
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
