"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ChevronDown, Loader2, LogOut, User } from "lucide-react";
import { performClientLogout } from "@/lib/client-logout";

interface UserAccountMenuProps {
  name: string;
  avatarUrl?: string;
  profileHref: string;
  profileLabel?: string;
  fallbackInitials?: string;
}

export function UserAccountMenu({
  name,
  avatarUrl,
  profileHref,
  profileLabel = "Profile & settings",
  fallbackInitials = "AL",
}: UserAccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const initials = name
    ? name
        .split(/\s+/)
        .map((p) => p[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : fallbackInitials;

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleLogout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    const result = await performClientLogout("/login");
    if (!result.ok) {
      setIsLoggingOut(false);
      if (result.error) window.alert(result.error);
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${name} account menu`}
        className="min-h-[44px] flex items-center gap-2 pl-2 pr-1 sm:px-2.5 py-1.5 rounded-xl hover:bg-parchment-strong/70 transition-colors cursor-pointer"
      >
        {avatarUrl ? (
          <div className="relative w-8 h-8 rounded-lg overflow-hidden border border-[#DED4C5] shrink-0">
            <Image
              src={avatarUrl}
              alt={`${name} avatar`}
              fill
              className="object-cover"
              sizes="32px"
            />
          </div>
        ) : (
          <div className="w-8 h-8 rounded-lg bg-parchment-strong border border-[#DED4C5] text-deep font-serif font-semibold text-xs flex items-center justify-center shrink-0">
            {initials}
          </div>
        )}
        <span className="hidden sm:inline text-sm font-medium text-deep max-w-[140px] truncate">
          {name}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-body/70 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account actions"
          className="alma-step-enter absolute right-0 mt-2 w-56 rounded-2xl border border-[#E6DDD0] bg-white py-1.5 shadow-[0_18px_40px_-14px_rgba(34,20,43,0.18)] z-50"
        >
          <div className="px-4 py-2 border-b border-[#EFE7DA]">
            <p className="text-xs font-semibold text-deep truncate">{name}</p>
          </div>

          <Link
            href={profileHref}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="min-h-[44px] px-4 py-2.5 flex items-center gap-2.5 text-sm font-medium text-deep hover:bg-[#FAF6F0] transition-colors"
          >
            <User className="w-4 h-4 text-body" aria-hidden="true" />
            <span>{profileLabel}</span>
          </Link>

          <div className="my-1 border-t border-[#EFE7DA]" />

          <form action="/api/v1/auth/logout" method="POST" onSubmit={handleLogout}>
            <button
              type="submit"
              role="menuitem"
              disabled={isLoggingOut}
              className="w-full min-h-[44px] px-4 py-2.5 flex items-center gap-2.5 text-sm font-medium text-rose-700 hover:bg-rose-50/70 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isLoggingOut ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{isLoggingOut ? "Signing out..." : "Sign out"}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
