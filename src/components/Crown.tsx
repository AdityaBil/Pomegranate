export const CROWN_BODY =
  'M 23 56 C 21 46 15 32 9 22 C 19 26 28 34 35 43 C 38 32 41 23 46 15 C 51 25 56 33 61 42 C 64 27 67 15 70 5 C 73 15 76 27 79 42 C 84 33 89 25 94 15 C 99 23 102 32 105 43 C 112 34 121 26 131 22 C 125 32 119 46 117 56 Z';
export const CROWN_BAND =
  'M 23 55.5 Q 70 66.5 117 55.5 L 115.5 64.5 Q 70 75.5 24.5 64.5 Z';

export function Crown({ uid, className = '' }: { uid: string; className?: string }) {
  const gold = `crown-gold-${uid}`;
  const band = `crown-band-${uid}`;
  const ruby = `crown-ruby-${uid}`;
  const glint = `crown-glint-${uid}`;
  const clip = `crown-clip-${uid}`;
  return (
    <svg className={`crown ${className}`} viewBox="0 0 140 76" role="presentation" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f8e7c2" />
          <stop offset="0.35" stopColor="#e8cfa0" />
          <stop offset="0.68" stopColor="#c29555" />
          <stop offset="1" stopColor="#8e642f" />
        </linearGradient>
        <linearGradient id={band} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9cfa1" />
          <stop offset="0.55" stopColor="#b98a4b" />
          <stop offset="1" stopColor="#7b5227" />
        </linearGradient>
        <radialGradient id={ruby} cx="0.38" cy="0.32" r="0.78">
          <stop offset="0" stopColor="#ff8b97" />
          <stop offset="0.35" stopColor="#e31c3d" />
          <stop offset="0.78" stopColor="#8f0f22" />
          <stop offset="1" stopColor="#4b0912" />
        </radialGradient>
        <linearGradient id={glint} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="rgba(255,255,255,0)" />
          <stop offset="0.5" stopColor="rgba(255,252,240,0.95)" />
          <stop offset="1" stopColor="rgba(255,255,255,0)" />
        </linearGradient>
        <clipPath id={clip}>
          <path d={CROWN_BODY} />
          <path d={CROWN_BAND} />
        </clipPath>
      </defs>

      <g className="crown__shadow" transform="translate(0 1.6)" opacity="0.55">
        <path d={CROWN_BODY} fill="#1b0407" />
        <path d={CROWN_BAND} fill="#140305" />
      </g>

      {/* regal calyx points: five curved sepals flaring from a pomegranate crown */}
      <path d={CROWN_BODY} fill={`url(#${gold})`} stroke="#5e3d16" strokeWidth="0.8" strokeLinejoin="round" />
      <path d={CROWN_BAND} fill={`url(#${band})`} stroke="#5e3d16" strokeWidth="0.8" strokeLinejoin="round" />

      {/* engraved ridges and band rim */}
      <g fill="none" strokeLinecap="round">
        <path d="M 35 43 C 37 48 38.5 52 39.5 56" stroke="#6a461c" strokeWidth="1.1" opacity="0.7" />
        <path d="M 61 42 C 61.5 47 62 51 62.5 56.5" stroke="#6a461c" strokeWidth="1.1" opacity="0.7" />
        <path d="M 79 42 C 78.5 47 78 51 77.5 56.5" stroke="#6a461c" strokeWidth="1.1" opacity="0.7" />
        <path d="M 105 43 C 103 48 101.5 52 100.5 56" stroke="#6a461c" strokeWidth="1.1" opacity="0.7" />
        <path d="M 27 52.5 Q 70 62.5 113 52.5" stroke="#fff0cf" strokeWidth="1" opacity="0.75" />
        <path d="M 25.5 64.8 Q 70 75.2 114.5 64.8" stroke="#5a3914" strokeWidth="1" opacity="0.6" />
        <path d="M 34 41 C 37 31 40.5 23 45 17" stroke="#fff3da" strokeWidth="0.8" opacity="0.55" />
        <path d="M 70 8 C 68 20 65.5 31 62.5 41" stroke="#fff3da" strokeWidth="0.8" opacity="0.5" />
        <path d="M 106 41 C 103 31 99.5 23 95 17" stroke="#fff3da" strokeWidth="0.8" opacity="0.55" />
      </g>

      {/* ruby-tipped sepals */}
      <g stroke="#4d0a14" strokeWidth="0.7">
        <circle cx="9.4" cy="22.3" r="2.7" fill={`url(#${ruby})`} />
        <circle cx="46" cy="15.2" r="2.4" fill={`url(#${ruby})`} />
        <circle cx="70" cy="5.2" r="3.1" fill={`url(#${ruby})`} />
        <circle cx="94" cy="15.2" r="2.4" fill={`url(#${ruby})`} />
        <circle cx="130.6" cy="22.3" r="2.7" fill={`url(#${ruby})`} />
      </g>
      <g fill="#ffe7c2" opacity="0.85">
        <circle cx="8.6" cy="21.5" r="0.8" />
        <circle cx="45.2" cy="14.5" r="0.7" />
        <circle cx="69.1" cy="4.2" r="0.95" />
        <circle cx="93.2" cy="14.5" r="0.7" />
        <circle cx="129.8" cy="21.5" r="0.8" />
      </g>

      {/* central garnet cabochon + studs */}
      <circle cx="70" cy="60.3" r="4.8" fill={`url(#${ruby})`} stroke="#5c1a12" strokeWidth="0.9" />
      <circle cx="70" cy="60.3" r="6.1" fill="none" stroke="#f5e1ba" strokeWidth="0.8" opacity="0.7" />
      <ellipse cx="68.4" cy="58.7" rx="1.5" ry="0.9" fill="#ffe3dd" opacity="0.85" transform="rotate(-28 68.4 58.7)" />
      <g fill="#f6e3bd" stroke="#6b471b" strokeWidth="0.5">
        <path d="M 42 60.4 l 2 -2.1 2 2.1 -2 2.2 z" />
        <path d="M 94 60.4 l 2 -2.1 2 2.1 -2 2.2 z" />
        <circle cx="30.5" cy="60.6" r="1.1" />
        <circle cx="109.5" cy="60.6" r="1.1" />
      </g>

      {/* occasional sweeping specular glint */}
      <g clipPath={`url(#${clip})`} className="crown__glint" aria-hidden="true">
        <g className="crown__sweep">
          <rect x="-34" y="-8" width="30" height="94" transform="skewX(-22)" fill={`url(#${glint})`} />
        </g>
      </g>
    </svg>
  );
}
