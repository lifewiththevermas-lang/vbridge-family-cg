import React, { useState } from 'react';

/**
 * Subtle, non-distracting watermarked granny & grandfather line-art painting backdrop.
 * - Uses local /family-elders-watermark.svg with a zero-dependency inline SVG fallback.
 * - Low opacity + soft radial vignette fade so transcripts, buttons, and error banners
 *   keep full WCAG contrast across both dark and light themes.
 */
export const FamilyBackdrop: React.FC = () => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      aria-hidden="true"
      className="vb-elders-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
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
      {/* Soft radial vignette so the center reading stage stays calm & high-contrast */}
      <div className="vb-elders-vignette absolute inset-0" />
    </div>
  );
};
