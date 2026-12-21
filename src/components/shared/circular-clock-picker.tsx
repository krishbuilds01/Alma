"use client";

import React, { useRef, useState } from "react";

interface CircularClockPickerProps {
  /** 24-hour "HH:MM" string, e.g. "15:00" */
  value: string;
  onChange: (hhmm: string) => void;
  durationMinutes: number;
  onDurationChange: (minutes: number) => void;
}

const CLOCK_HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const CLOCK_MINUTES_MAJOR = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const DURATION_OPTIONS = [15, 30, 45, 60, 90];

const DIAL_SIZE = 232;
const CENTER = DIAL_SIZE / 2;
const NUMBER_RADIUS = 86;

function parseTime24(hhmm: string): {
  hour12: number;
  minute: number;
  period: "AM" | "PM";
} {
  const [hRaw, mRaw] = (hhmm || "15:00").split(":").map((v) => parseInt(v, 10));
  const h24 = Number.isFinite(hRaw) ? Math.min(23, Math.max(0, hRaw)) : 15;
  const minute = Number.isFinite(mRaw) ? Math.min(59, Math.max(0, mRaw)) : 0;
  const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12, minute, period };
}

function toTime24(hour12: number, minute: number, period: "AM" | "PM"): string {
  let h24 = hour12 % 12;
  if (period === "PM") h24 += 12;
  return `${String(h24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function formatEndTime(hhmm: string, durationMinutes: number): string {
  const [hRaw, mRaw] = (hhmm || "15:00").split(":").map((v) => parseInt(v, 10));
  const startTotal =
    (Number.isFinite(hRaw) ? hRaw : 15) * 60 +
    (Number.isFinite(mRaw) ? mRaw : 0);
  const endTotal = (startTotal + durationMinutes) % (24 * 60);
  const h24 = Math.floor(endTotal / 60);
  const mins = endTotal % 60;
  const p = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, "0")} ${p}`;
}

export function CircularClockPicker({
  value,
  onChange,
  durationMinutes,
  onDurationChange,
}: CircularClockPickerProps) {
  const [mode, setMode] = useState<"hour" | "minute">("hour");
  const [isDragging, setIsDragging] = useState(false);
  const dialRef = useRef<HTMLDivElement>(null);

  const { hour12, minute, period } = parseTime24(value);

  const handAngle =
    mode === "hour" ? (hour12 % 12) * 30 : minute * 6;

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = dialRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;

    if (mode === "hour") {
      const idx = Math.round(deg / 30) % 12;
      const nextHour = idx === 0 ? 12 : idx;
      onChange(toTime24(nextHour, minute, period));
    } else {
      const nextMin = Math.round(deg / 6) % 60;
      onChange(toTime24(hour12, nextMin, period));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture already released
    }
    if (mode === "hour") {
      setMode("minute");
    }
  };

  const handleNumberClick = (val: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (mode === "hour") {
      onChange(toTime24(val, minute, period));
      setMode("minute");
    } else {
      onChange(toTime24(hour12, val, period));
    }
  };

  const numbers = mode === "hour" ? CLOCK_HOURS : CLOCK_MINUTES_MAJOR;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
      {/* Left: Interactive Circular Analog Clock Face */}
      <div className="sm:col-span-6 flex flex-col items-center">
        <div
          ref={dialRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          role="application"
          aria-label={
            mode === "hour"
              ? "Interactive hour clock dial"
              : "Interactive minute clock dial"
          }
          style={{ width: DIAL_SIZE, height: DIAL_SIZE }}
          className="relative rounded-full bg-[#FAF6F0] border border-[#E6DDD0] shadow-[inset_0_1px_4px_rgba(34,20,43,0.04)] select-none touch-none cursor-grab active:cursor-grabbing"
        >
          {/* Inner subtle tick markers */}
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              aria-hidden="true"
              style={{
                transform: `rotate(${i * 30}deg)`,
              }}
              className="pointer-events-none absolute inset-2.5 flex justify-center"
            >
              <span className="w-px h-1.5 bg-[#D8CEC0]" />
            </div>
          ))}

          {/* Rotating Clock Hand */}
          <div
            aria-hidden="true"
            style={{
              transform: `rotate(${handAngle}deg)`,
              transition: isDragging
                ? "none"
                : "transform 180ms cubic-bezier(0.23, 1, 0.32, 1)",
            }}
            className="pointer-events-none absolute inset-0"
          >
            {/* Hand stem from center outward */}
            <div
              style={{
                height: NUMBER_RADIUS,
                top: CENTER - NUMBER_RADIUS,
              }}
              className="absolute left-1/2 -translate-x-1/2 w-[2px] bg-primary-600 origin-bottom"
            />
            {/* Hand tip selector ring */}
            <div
              style={{
                top: CENTER - NUMBER_RADIUS - 17,
              }}
              className="absolute left-1/2 -translate-x-1/2 w-[34px] h-[34px] rounded-full bg-primary-600 shadow-xs flex items-center justify-center"
            >
              {mode === "minute" && minute % 5 !== 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-white" />
              )}
            </div>
          </div>

          {/* Center Pivot Dot */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-deep ring-2 ring-[#FAF6F0] z-20"
          />

          {/* Perimeter Numbers */}
          {numbers.map((num, idx) => {
            const angleRad = ((idx * 30 - 90) * Math.PI) / 180;
            const x = CENTER + NUMBER_RADIUS * Math.cos(angleRad);
            const y = CENTER + NUMBER_RADIUS * Math.sin(angleRad);
            const isSelected =
              mode === "hour" ? hour12 === num : minute === num;
            const label =
              mode === "hour"
                ? String(num)
                : String(num).padStart(2, "0");

            return (
              <button
                key={num}
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => handleNumberClick(num, e)}
                style={{ left: x, top: y }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full text-xs font-medium flex items-center justify-center z-10 transition-colors cursor-pointer tabular-nums ${
                  isSelected
                    ? "text-white font-semibold"
                    : "text-deep/80 hover:text-deep"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Digital Time Readout, AM/PM Switch & Duration */}
      <div className="sm:col-span-6 space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted">
            {mode === "hour"
              ? "Drag or tap an hour"
              : "Drag or tap minutes"}
          </p>

          <div className="flex items-center gap-3">
            {/* Clickable Hour : Minute Display */}
            <div className="inline-flex items-baseline gap-1 font-serif text-4xl font-semibold text-deep tabular-nums">
              <button
                type="button"
                onClick={() => setMode("hour")}
                className={`px-2 py-0.5 rounded-xl transition-colors cursor-pointer ${
                  mode === "hour"
                    ? "bg-[#FAF4EC] text-primary-700"
                    : "hover:bg-[#FAF6F0] text-deep"
                }`}
                title="Adjust hour"
              >
                {String(hour12).padStart(2, "0")}
              </button>
              <span className="text-muted text-3xl">:</span>
              <button
                type="button"
                onClick={() => setMode("minute")}
                className={`px-2 py-0.5 rounded-xl transition-colors cursor-pointer ${
                  mode === "minute"
                    ? "bg-[#FAF4EC] text-primary-700"
                    : "hover:bg-[#FAF6F0] text-deep"
                }`}
                title="Adjust minutes"
              >
                {String(minute).padStart(2, "0")}
              </button>
            </div>

            {/* AM / PM Switch */}
            <div className="inline-flex flex-col rounded-xl border border-[#E6DDD0] bg-[#FAF6F0] p-0.5">
              {(["AM", "PM"] as const).map((p) => {
                const active = period === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onChange(toTime24(hour12, minute, p))}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? "bg-deep text-parchment"
                        : "text-muted hover:text-deep"
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-xs text-body tabular-nums">
            Ends at{" "}
            <span className="font-medium text-deep">
              {formatEndTime(value, durationMinutes)}
            </span>{" "}
            ({durationMinutes} min)
          </p>
        </div>

        {/* Duration Selector */}
        <div className="space-y-2 pt-3 border-t border-[#EFE7DA]">
          <span className="text-xs font-medium text-deep block">Duration</span>
          <div className="flex flex-wrap gap-1.5">
            {DURATION_OPTIONS.map((mins) => {
              const active = durationMinutes === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={() => onDurationChange(mins)}
                  className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                    active
                      ? "bg-deep text-parchment border-deep"
                      : "bg-[#FAF6F0] border-[#E6DDD0] text-body hover:text-deep hover:bg-white"
                  }`}
                >
                  {mins}m
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
