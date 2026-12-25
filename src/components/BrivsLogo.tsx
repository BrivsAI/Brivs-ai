import React, { useId } from 'react';

export function BrivsLogo({ className = 'w-7 h-7' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `brivs-v3-bg-${uid}`;
  const auraId = `brivs-v3-aura-${uid}`;
  const edgeId = `brivs-v3-edge-${uid}`;
  const wingId = `brivs-v3-wing-${uid}`;
  const bladeId = `brivs-v3-blade-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="2" x2="58" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#141C2E" />
          <stop offset="55%" stopColor="#090D16" />
          <stop offset="100%" stopColor="#04070D" />
        </linearGradient>
        <radialGradient id={auraId} cx="0.62" cy="0.32" r="0.68">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.22" />
          <stop offset="55%" stopColor="#2563EB" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#090D16" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={edgeId} x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E2E8F0" stopOpacity="0.3" />
          <stop offset="42%" stopColor="#38BDF8" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#1E293B" stopOpacity="0.5" />
        </linearGradient>
        <linearGradient id={wingId} x1="12" y1="14" x2="38" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>
        <linearGradient id={bladeId} x1="22" y1="46" x2="52" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="52%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>

      {/* Deep obsidian squircle tile */}
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${auraId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="15.25"
        stroke={`url(#${edgeId})`}
        strokeWidth="1.15"
      />

      {/* Primary left sculptural chevron wing (precision & stability) */}
      <path
        d="M15 39.5L31.5 13.5H39.8L23.3 39.5L28.8 48.2H20.5L15 39.5Z"
        fill={`url(#${wingId})`}
      />

      {/* Interlocking ascending vector blade (signal momentum & edge) */}
      <path
        d="M27.6 50.5L44.2 24.4L38.7 15.8H47L52.5 24.4L35.9 50.5H27.6Z"
        fill={`url(#${bladeId})`}
      />

      {/* Crisp inner diamond glint representing market focus / aperture */}
      <path
        d="M32 28.4L35.6 32L32 35.6L28.4 32L32 28.4Z"
        fill="#E0F2FE"
        fillOpacity="0.92"
      />
    </svg>
  );
}
