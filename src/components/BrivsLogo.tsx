import React from 'react';

export function BrivsLogo({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="brivs-logo-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="55%" stopColor="#172554" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
        <linearGradient id="brivs-logo-facet" x1="18" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="65%" stopColor="#dbeafe" />
          <stop offset="100%" stopColor="#60a5fa" />
        </linearGradient>
        <linearGradient id="brivs-logo-spark" x1="32" y1="16" x2="50" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#brivs-logo-bg)" />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="15.25"
        stroke="#60a5fa"
        strokeOpacity="0.35"
        strokeWidth="1.5"
      />
      <path
        d="M19 15H35.5C41.8 15 46 18.7 46 24C46 27.6 43.9 30.3 40.8 31.6C44.7 32.8 47.2 36 47.2 40.3C47.2 46.1 42.5 49.5 35.8 49.5H19V15ZM26.5 28.8H34.4C37.2 28.8 38.8 27.4 38.8 25.1C38.8 22.8 37.2 21.4 34.4 21.4H26.5V28.8ZM26.5 43.1H35.1C38.2 43.1 40 41.6 40 39.1C40 36.6 38.2 35.1 35.1 35.1H26.5V43.1Z"
        fill="url(#brivs-logo-facet)"
      />
      <path
        d="M49 12L50.4 15.6L54 17L50.4 18.4L49 22L47.6 18.4L44 17L47.6 15.6L49 12Z"
        fill="url(#brivs-logo-spark)"
      />
    </svg>
  );
}
