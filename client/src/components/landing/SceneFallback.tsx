import React from 'react';

interface SceneFallbackProps {
  reason?: 'loading' | 'unsupported';
}

/**
 * Lightweight architectural SVG/CSS isometric fallback when WebGL is loading or unsupported.
 */
export const SceneFallback: React.FC<SceneFallbackProps> = ({ reason = 'loading' }) => {
  return (
    <div className="sv-fallback" aria-hidden="true">
      <svg
        viewBox="0 0 1200 760"
        preserveAspectRatio="xMidYMid slice"
        className="sv-fallback-svg"
      >
        <defs>
          <linearGradient id="svFloor" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F5F9FD" />
            <stop offset="100%" stopColor="#E4EEF7" />
          </linearGradient>
          <linearGradient id="svBlueGlass" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#409EFF" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#007BFF" stopOpacity="0.65" />
          </linearGradient>
          <linearGradient id="svCyanBeam" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#007BFF" />
            <stop offset="50%" stopColor="#00C8FF" />
            <stop offset="100%" stopColor="#409EFF" />
          </linearGradient>
        </defs>

        <rect width="1200" height="760" fill="url(#svFloor)" />

        {/* Isometric architectural grid */}
        <g stroke="#C5D3E0" strokeWidth="1" opacity="0.55">
          {Array.from({ length: 14 }, (_, i) => (
            <line key={`a-${i}`} x1={-200 + i * 130} y1="760" x2={560 + i * 130} y2="0" />
          ))}
          {Array.from({ length: 14 }, (_, i) => (
            <line key={`b-${i}`} x1={-200 + i * 130} y1="0" x2={560 + i * 130} y2="760" />
          ))}
        </g>

        {/* Illuminated pathways */}
        <path
          d="M 140 530 L 470 340 L 660 445 L 980 265"
          fill="none"
          stroke="url(#svCyanBeam)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M 240 280 L 580 475 L 870 305"
          fill="none"
          stroke="#409EFF"
          strokeWidth="3"
          strokeDasharray="10 8"
          opacity="0.7"
        />

        {/* Isometric server tower silhouettes */}
        <g transform="translate(460,180)">
          <polygon points="0,40 70,0 140,40 70,80" fill="#FFFFFF" stroke="#C5D3E0" />
          <polygon points="0,40 70,80 70,300 0,260" fill="#F6FAFE" stroke="#C5D3E0" />
          <polygon points="70,80 140,40 140,260 70,300" fill="#E6EFF8" stroke="#C5D3E0" />
          <rect x="26" y="95" width="16" height="120" rx="8" fill="url(#svBlueGlass)" transform="skewY(29)" />
        </g>

        <g transform="translate(700,250)">
          <polygon points="0,35 60,0 120,35 60,70" fill="#FFFFFF" stroke="#C5D3E0" />
          <polygon points="0,35 60,70 60,240 0,205" fill="#F6FAFE" stroke="#C5D3E0" />
          <polygon points="60,70 120,35 120,205 60,240" fill="#E6EFF8" stroke="#C5D3E0" />
          <ellipse cx="60" cy="35" rx="22" ry="12" fill="url(#svBlueGlass)" />
        </g>

        {/* Glass Cloud Accent */}
        <g transform="translate(820,170)">
          <path
            d="M 40 70 C 18 70 8 54 18 39 C 24 28 38 24 48 27 C 56 10 84 8 98 24 C 115 22 128 36 126 52 C 125 65 112 70 98 70 Z"
            fill="url(#svBlueGlass)"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
        </g>
      </svg>

      {reason === 'loading' && (
        <div className="sv-fallback-badge">Initializing 3D Cloud City…</div>
      )}
    </div>
  );
};
