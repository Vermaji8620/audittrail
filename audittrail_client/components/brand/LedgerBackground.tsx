// Ledger blueprint workspace background: a ruled 12/96 px grid with control IDs pinned at intersections.
// Fades out above the page-title zone and gathers toward the lower right, away from primary actions.
export function LedgerBackground() {
  const pins: [number, number, string][] = [
    [192, 384, "CC6.1"], [480, 576, "A.8.24"], [864, 480, "CIS 2.1.1"], [672, 768, "CC7.2"], [1056, 672, "EVD-55120"], [288, 864, "CC8.1"], [1248, 864, "A.8.15"],
  ];
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden print:hidden" style={{ opacity: "var(--bg-strength)" }}>
      <svg className="absolute inset-0 h-full w-full text-brand-400 dark:text-brand-500" preserveAspectRatio="xMaxYMax slice" viewBox="0 0 1440 1000">
        <defs>
          <pattern id="at-ledger-minor" width="12" height="12" patternUnits="userSpaceOnUse">
            <path d="M12 0H0V12" fill="none" stroke="currentColor" strokeWidth="0.7" />
          </pattern>
          <pattern id="at-ledger-major" width="96" height="96" patternUnits="userSpaceOnUse">
            <rect width="96" height="96" fill="url(#at-ledger-minor)" />
            <path d="M96 0H0V96" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </pattern>
          <linearGradient id="at-ledger-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.22" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.55" stopColor="#fff" stopOpacity="1" />
          </linearGradient>
          <radialGradient id="at-ledger-corner" cx="1" cy="1" r="1.1">
            <stop offset="0" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0.35" />
          </radialGradient>
          <mask id="at-ledger-mask">
            <rect width="1440" height="1000" fill="url(#at-ledger-fade)" />
          </mask>
          <mask id="at-ledger-mask2">
            <rect width="1440" height="1000" fill="url(#at-ledger-corner)" />
          </mask>
        </defs>
        <g mask="url(#at-ledger-mask)">
          <g mask="url(#at-ledger-mask2)">
            <rect width="1440" height="1000" fill="url(#at-ledger-major)" opacity="0.16" />
          </g>
          <g opacity="0.55" fontFamily="IBM Plex Mono, monospace" fontSize="12" fill="currentColor">
            {pins.map(([x, y, t]) => (
              <g key={t}>
                <circle cx={x} cy={y} r="3" fill="rgb(var(--secondary-400))" />
                <text x={x + 8} y={y - 6}>{t}</text>
              </g>
            ))}
          </g>
        </g>
      </svg>
    </div>
  );
}
