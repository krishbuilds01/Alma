import React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

export function MarketingFooter() {
  return (
    <footer className="relative z-10 bg-parchment-strong/75 text-deep border-t border-[#E6DDD0]">
      <div className="max-w-[1380px] mx-auto px-4 sm:px-6 py-14 sm:py-16">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-12 border-b border-[#DFD5C5]">
          <div className="md:col-span-6 space-y-4">
            <Link
              href="/"
              className="inline-flex items-center"
              title="Alma · Alumni Mentorship Network"
            >
              <Image
                src="/modern-alumni-logo.png"
                alt="Alma · Alumni Mentorship Network"
                width={156}
                height={52}
                loading="eager"
                className="h-9 w-auto object-contain mix-blend-multiply"
              />
            </Link>

            <p className="text-sm text-body max-w-md leading-relaxed">
              University alumni mentorship with clear mentee limits, shared session goals, and private in-platform messaging.
            </p>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="text-xs font-semibold text-deep">Platform</h3>
            <ul className="space-y-2.5 text-sm text-body">
              <li>
                <Link href="/discover" className="hover:text-deep">
                  Mentor discovery
                </Link>
              </li>
              <li>
                <Link href="/connect" className="hover:text-deep">
                  Requests &amp; capacity
                </Link>
              </li>
              <li>
                <Link href="/journey/mentor" className="hover:text-deep">
                  Session workspace
                </Link>
              </li>
              <li>
                <Link href="/measure" className="hover:text-deep">
                  Program analytics
                </Link>
              </li>
              <li>
                <Link href="/features" className="hover:text-deep">
                  All features
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="text-xs font-semibold text-deep">Portals</h3>
            <ul className="space-y-2.5 text-sm text-body">
              <li>
                <Link href="/login" className="hover:text-deep">
                  Sign in
                </Link>
              </li>
              <li>
                <Link href="/register" className="hover:text-deep">
                  Create account
                </Link>
              </li>
              <li>
                <Link href="/community" className="hover:text-deep">
                  Alumni community
                </Link>
              </li>
              <li>
                <Link href="/officer" className="hover:text-deep inline-flex items-center gap-1">
                  <span>Officer portal</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-body/70" aria-hidden="true" />
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-body/80">
          <p>&copy; {new Date().getFullYear()} Alma Alumni Mentorship Network.</p>
          <div className="flex items-center gap-5">
            <Link href="/how-it-works" className="hover:text-deep">
              How it works
            </Link>
            <Link href="/resources" className="hover:text-deep">
              Guidelines
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
