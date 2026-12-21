import React from "react";

interface StationeryBackdropProps {
  subtle?: boolean;
}

/**
 * Editorial stationery backdrop: prominent warm terracotta top-right and
 * plum-amber bottom-left ambient washes plus animated silk contour ribbons
 * masked strictly to both opposite corners so center copy stays clear.
 */
export function StationeryBackdrop({ subtle = false }: StationeryBackdropProps) {
  const baseLineOpacity = subtle ? 0.16 : 0.24;
  const streamOpacity = subtle ? 0.34 : 0.48;
  const plumOpacity = subtle ? 0.13 : 0.19;
  const dotOpacity = subtle ? 0.035 : 0.05;

  const washTerracotta = subtle ? "0.15" : "0.22";
  const washTerracottaMid = subtle ? "0.06" : "0.09";
  const washPlum = subtle ? "0.14" : "0.21";
  const washBottomWarm = subtle ? "0.09" : "0.14";

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* 1. Top-right prominent warm terracotta & apricot glow */}
      <div
        className="alma-ambient-drift absolute -top-44 -right-28 w-[840px] h-[840px] rounded-full"
        style={{
          background: `radial-gradient(circle at center, rgba(229, 106, 19, ${washTerracotta}) 0%, rgba(249, 115, 22, ${washTerracottaMid}) 42%, transparent 72%)`,
        }}
      />

      {/* 2. Bottom-left prominent deep plum & warm ember wash */}
      <div
        className="alma-ambient-drift-reverse absolute -bottom-52 -left-36 w-[840px] h-[840px] rounded-full"
        style={{
          background: `radial-gradient(circle at center, rgba(59, 38, 77, ${washPlum}) 0%, rgba(229, 106, 19, ${washBottomWarm}) 38%, rgba(34, 20, 43, 0.04) 58%, transparent 74%)`,
        }}
      />

      {/* 3. Subtle lower-right apricot balance */}
      <div
        className="alma-ambient-drift-wide absolute -bottom-72 -right-44 w-[580px] h-[440px] rounded-full"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(251, 146, 60, 0.06) 0%, transparent 70%)",
        }}
      />

      <svg
        viewBox="0 0 1440 960"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full"
      >
        <defs>
          <pattern
            id="alma-stationery-dots"
            width="28"
            height="28"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="2" cy="2" r="1" fill="#22142B" fillOpacity={dotOpacity} />
          </pattern>

          <radialGradient id="alma-dot-vignette" cx="50%" cy="48%" r="60%">
            <stop offset="0%" stopColor="white" stopOpacity="0.14" />
            <stop offset="72%" stopColor="white" stopOpacity="0.58" />
            <stop offset="100%" stopColor="white" stopOpacity="0.24" />
          </radialGradient>

          <mask id="alma-dot-mask">
            <rect x="0" y="0" width="1440" height="960" fill="url(#alma-dot-vignette)" />
          </mask>

          {/* Illuminate both Top-Right and Bottom-Left corners brightly while keeping center clear */}
          <radialGradient id="alma-tr-fade" cx="94%" cy="10%" r="44%">
            <stop offset="0%" stopColor="white" stopOpacity="1" />
            <stop offset="65%" stopColor="white" stopOpacity="0.55" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="alma-bl-fade" cx="6%" cy="92%" r="44%">
            <stop offset="0%" stopColor="white" stopOpacity="1" />
            <stop offset="65%" stopColor="white" stopOpacity="0.55" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </radialGradient>

          <mask id="alma-ribbon-edge-mask">
            <rect x="0" y="0" width="1440" height="960" fill="black" />
            <rect x="0" y="0" width="1440" height="960" fill="url(#alma-tr-fade)" />
            <rect x="0" y="0" width="1440" height="960" fill="url(#alma-bl-fade)" />
          </mask>

          <linearGradient id="alma-ribbon-warm" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#A84E15" stopOpacity="0" />
            <stop offset="25%" stopColor="#A84E15" stopOpacity={baseLineOpacity} />
            <stop offset="78%" stopColor="#E56A13" stopOpacity={baseLineOpacity * 0.92} />
            <stop offset="100%" stopColor="#A84E15" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="alma-ribbon-plum" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#3B264D" stopOpacity="0" />
            <stop offset="28%" stopColor="#3B264D" stopOpacity={plumOpacity} />
            <stop offset="78%" stopColor="#22142B" stopOpacity={plumOpacity * 0.88} />
            <stop offset="100%" stopColor="#3B264D" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="alma-stream-warm" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F97316" stopOpacity="0" />
            <stop offset="50%" stopColor="#E56A13" stopOpacity={streamOpacity} />
            <stop offset="100%" stopColor="#A84E15" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="alma-stream-plum" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#3B264D" stopOpacity="0" />
            <stop offset="50%" stopColor="#3B264D" stopOpacity={streamOpacity * 0.8} />
            <stop offset="100%" stopColor="#22142B" stopOpacity="0" />
          </linearGradient>
        </defs>

        <rect
          x="0"
          y="0"
          width="1440"
          height="960"
          fill="url(#alma-stationery-dots)"
          mask="url(#alma-dot-mask)"
        />

        {/* Prominent dual-corner silk contour ribbons (top-right & bottom-left) */}
        <g mask="url(#alma-ribbon-edge-mask)">
          {/* Top-right sweeping contour ribbons */}
          <g className="alma-ribbon-sway">
            <path
              d="M860 -35 C1030 110, 1200 80, 1345 200 C1415 260, 1470 280, 1530 255"
              stroke="url(#alma-ribbon-warm)"
              strokeWidth="1.75"
            />
            <path
              d="M860 -35 C1030 110, 1200 80, 1345 200 C1415 260, 1470 280, 1530 255"
              stroke="url(#alma-stream-warm)"
              strokeWidth="2.25"
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray="0.24 0.76"
              className="alma-silk-flow"
            />
            <path
              d="M950 -40 C1105 135, 1255 110, 1390 235 C1445 288, 1490 310, 1545 290"
              stroke="url(#alma-ribbon-plum)"
              strokeWidth="1.45"
            />
            <path
              d="M1040 -40 C1185 160, 1315 140, 1435 270 C1480 320, 1520 340, 1560 325"
              stroke="url(#alma-ribbon-warm)"
              strokeWidth="1.25"
            />
          </g>

          {/* Bottom-left sweeping contour ribbons */}
          <g className="alma-ribbon-sway-reverse">
            <path
              d="M-90 705 C65 730, 175 820, 295 925 C360 980, 405 1010, 445 1035"
              stroke="url(#alma-ribbon-plum)"
              strokeWidth="1.75"
            />
            <path
              d="M-90 705 C65 730, 175 820, 295 925 C360 980, 405 1010, 445 1035"
              stroke="url(#alma-stream-plum)"
              strokeWidth="2.25"
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray="0.22 0.78"
              className="alma-silk-flow-reverse"
            />
            <path
              d="M-90 780 C50 805, 150 880, 255 975 C315 1020, 355 1040, 390 1055"
              stroke="url(#alma-ribbon-warm)"
              strokeWidth="1.5"
            />
            <path
              d="M-90 780 C50 805, 150 880, 255 975 C315 1020, 355 1040, 390 1055"
              stroke="url(#alma-stream-warm)"
              strokeWidth="2"
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray="0.2 0.8"
              className="alma-silk-flow-slow"
            />
            <path
              d="M-90 640 C40 670, 130 760, 235 870 C295 935, 340 970, 380 1005"
              stroke="url(#alma-ribbon-warm)"
              strokeWidth="1.2"
            />
          </g>
        </g>
      </svg>
    </div>
  );
}
