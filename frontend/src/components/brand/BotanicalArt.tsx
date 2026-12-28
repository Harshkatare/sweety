export function SidebarLandscape({ className = "" }: { readonly className?: string }) {
  return (
    <svg
      viewBox="0 0 260 190"
      fill="none"
      preserveAspectRatio="xMidYMax meet"
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
    >
      <defs>
        <radialGradient id="sweety-sun" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#F9E3B4" stopOpacity="0.95" />
          <stop offset="65%" stopColor="#F5DBA6" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#F2F5F0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hill-back" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#DCE8DC" />
          <stop offset="100%" stopColor="#CFE0CF" />
        </linearGradient>
        <linearGradient id="hill-mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#C8DCCB" />
          <stop offset="100%" stopColor="#B8D2BC" />
        </linearGradient>
        <linearGradient id="hill-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#A9C9AF" />
          <stop offset="100%" stopColor="#92B99A" />
        </linearGradient>
      </defs>

      <circle cx="155" cy="72" r="46" fill="url(#sweety-sun)" />
      <circle cx="155" cy="72" r="22" fill="#FBE5B7" opacity="0.88" />

      <path
        d="M0 112 C48 86, 98 92, 146 112 C188 128, 224 108, 260 100 L260 190 L0 190 Z"
        fill="url(#hill-back)"
      />
      <path
        d="M0 128 C58 106, 114 140, 174 126 C210 117, 236 122, 260 130 L260 190 L0 190 Z"
        fill="url(#hill-mid)"
      />
      <path
        d="M0 152 C70 134, 138 148, 204 162 C226 167, 245 162, 260 156 L260 190 L0 190 Z"
        fill="url(#hill-front)"
      />

      {/* Small botanical sprouts on the hillside */}
      <g fill="#457853" opacity="0.9">
        <path d="M136 146c-5-4-7-10-4-15 5 3 7 9 4 15Z" />
        <path d="M136 146c4-3 9-4 13-1-3 4-8 5-13 1Z" />
      </g>
    </svg>
  );
}

export function HealthNoteSprout({ className = "" }: { readonly className?: string }) {
  return (
    <svg
      viewBox="0 0 110 110"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
    >
      <path
        d="M16 110 C22 72, 58 60, 110 66 L110 110 Z"
        fill="#DCECE0"
        opacity="0.7"
      />
      <path
        d="M66 108 C65 78, 70 50, 86 24"
        stroke="#4D8B5F"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M74 62 C58 58, 49 46, 52 33 C65 35, 74 47, 74 62Z"
        fill="#7FB28D"
        opacity="0.88"
      />
      <path
        d="M82 40 C93 33, 102 22, 99 11 C88 14, 79 25, 82 40Z"
        fill="#5D986E"
        opacity="0.9"
      />
      <path
        d="M71 84 C84 82, 96 74, 100 62 C88 62, 76 70, 71 84Z"
        fill="#99C4A4"
        opacity="0.85"
      />
    </svg>
  );
}
