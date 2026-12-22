import { useId } from "react";

/** Waypoint mark: a trail of checkpoints ending in a verified point. 32-unit grid. */
export function LogoMark({ size = 32, animated = false, className = "" }: { size?: number; animated?: boolean; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={`block shrink-0 ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1a73d5" />
          <stop offset=".62" stopColor="#004896" />
          <stop offset="1" stopColor="#02264e" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#g${id})`} />
      <path
        className={animated ? "at-draw" : undefined}
        d="M7.5 24.5c4 0 4.5-5 8.5-6.2s4.8-6.3 8.6-7"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray={animated ? undefined : "0.1 4.2"}
      />
      <g className={animated ? "at-drawfade" : undefined}>
        <circle cx="7.5" cy="24.5" r="2.4" fill="#fff" />
        <circle cx="16" cy="18.3" r="1.9" fill="#45cab1" />
        <circle cx="24" cy="10.5" r="5" fill="#fff" />
        <path d="M21.7 10.6l1.6 1.6 3-3.2" fill="none" stroke="#004896" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-semibold tracking-tight text-ink-900 ${className}`}>
      Audit<span className="text-accent-text">Trail</span>
    </span>
  );
}

export function Logo({ size = 28, text = "text-[18px]", animated = false }: { size?: number; text?: string; animated?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5" aria-label="AuditTrail">
      <LogoMark size={size} animated={animated} />
      <Wordmark className={text} />
    </span>
  );
}
