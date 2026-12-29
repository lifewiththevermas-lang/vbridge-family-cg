import React, { useState } from 'react';

/**
 * Subtle, non-distracting code-only visual craft backdrop:
 * 1. Crisp grandparents line-art watermark (/family-elders-watermark.svg + inline fallback).
 * 2. Faint decorative architectural layer (soft veranda arch, hanging lamps, and jali lattice)
 *    masked with a radial vignette so the center reading stage stays calm and high-contrast
 *    across both dark and light themes.
 * 3. Strictly pointer-events-none and respects prefers-reduced-motion.
 */
export const FamilyBackdrop: React.FC = () => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      aria-hidden="true"
      className="vb-elders-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Layer 1: Crisp, subtle grandparents watermark */}
      {!imgFailed ? (
        <img
          src="/family-elders-watermark.svg"
          alt=""
          loading="eager"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="vb-elders-art w-full h-full object-cover object-center"
        />
      ) : (
        /* Graceful zero-asset inline SVG fallback */
        <svg
          viewBox="0 0 1200 900"
          fill="none"
          className="vb-elders-art w-full h-full object-cover object-center"
        >
          <circle cx="340" cy="425" r="190" stroke="#f59e0b" strokeWidth="2" strokeDasharray="12 8" opacity="0.45" />
          <circle cx="860" cy="425" r="190" stroke="#14b8a6" strokeWidth="2" strokeDasharray="12 8" opacity="0.45" />
          <path d="M 380 265 Q 600 175 820 265" stroke="#94a3b8" strokeWidth="2" strokeDasharray="6 10" opacity="0.35" />
        </svg>
      )}

      {/* Layer 2: Faint architectural arch, hanging veranda lamps & jali lattice (radial-masked) */}
      <svg
        viewBox="0 0 1200 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        className="vb-decorative-layer respect-motion absolute inset-0 w-full h-full"
      >
        <defs>
          <pattern id="vbJaliLattice" width="44" height="44" patternUnits="userSpaceOnUse">
            <path
              d="M 22 4 L 40 22 L 22 40 L 4 22 Z"
              stroke="currentColor"
              strokeWidth="0.7"
              opacity="0.45"
            />
            <circle cx="22" cy="22" r="2.2" stroke="currentColor" strokeWidth="0.65" opacity="0.35" />
          </pattern>
          <radialGradient id="vbLampGlowWarm" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.42" />
            <stop offset="60%" stopColor="#f59e0b" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="vbLampGlowCool" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.36" />
            <stop offset="60%" stopColor="#14b8a6" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Faint jali lattice bands along the outer corners */}
        <rect x="0" y="0" width="210" height="900" fill="url(#vbJaliLattice)" opacity="0.35" />
        <rect x="990" y="0" width="210" height="900" fill="url(#vbJaliLattice)" opacity="0.35" />

        {/* Soft veranda cusped arch framing the top & sides */}
        <path
          d="M 76 860 L 76 230 C 76 120, 175 64, 320 64 C 445 64, 520 34, 600 18 C 680 34, 755 64, 880 64 C 1025 64, 1124 120, 1124 230 L 1124 860"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.52"
        />
        <path
          d="M 96 860 L 96 242 C 96 144, 190 86, 330 86 C 450 86, 525 56, 600 42 C 675 56, 750 86, 870 86 C 1010 86, 1104 144, 1104 242 L 1104 860"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeDasharray="6 8"
          strokeLinecap="round"
          opacity="0.36"
        />

        {/* Subtle hanging lantern (left margin — warm amber glow) */}
        <g transform="translate(132, 0)" className="vb-lamp-glow respect-motion">
          <line x1="0" y1="0" x2="0" y2="128" stroke="currentColor" strokeWidth="1.1" opacity="0.55" />
          <circle cx="0" cy="166" r="46" fill="url(#vbLampGlowWarm)" />
          <path
            d="M -11 132 Q 0 124 11 132 L 15 162 Q 0 176 -15 162 Z"
            stroke="currentColor"
            strokeWidth="1.2"
            opacity="0.65"
          />
          <path d="M 0 170 L 0 182" stroke="currentColor" strokeWidth="1" opacity="0.45" />
        </g>

        {/* Subtle hanging lantern (right margin — soft teal glow) */}
        <g transform="translate(1068, 0)" className="vb-lamp-glow respect-motion">
          <line x1="0" y1="0" x2="0" y2="128" stroke="currentColor" strokeWidth="1.1" opacity="0.55" />
          <circle cx="0" cy="166" r="46" fill="url(#vbLampGlowCool)" />
          <path
            d="M -11 132 Q 0 124 11 132 L 15 162 Q 0 176 -15 162 Z"
            stroke="currentColor"
            strokeWidth="1.2"
            opacity="0.65"
          />
          <path d="M 0 170 L 0 182" stroke="currentColor" strokeWidth="1" opacity="0.45" />
        </g>
      </svg>

      {/* Layer 3: Soft radial vignette so the center reading stage stays calm & high-contrast */}
      <div className="vb-elders-vignette absolute inset-0" />
    </div>
  );
};
