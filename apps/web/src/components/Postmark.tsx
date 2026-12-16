import { useId } from "react";
import { stampDate } from "../lib/format";

interface PostmarkProps {
  /** Curved text along the top ring, e.g. "FRESH" or "APPLIED". */
  label: string;
  date: string | Date;
  /** "postmark" (violet) for time facts; "cancel" (red-orange, with wavy bars) for no reply / closed. */
  tone?: "postmark" | "cancel";
  size?: number;
  animate?: boolean;
  /** Accessible text; the stamp itself is decorative. */
  title?: string;
}

/**
 * The circular date stamp a post office cancels a letter with. Used only for time-based state:
 * when a posting was first seen, when you applied, and when silence or a closed posting cancels it.
 */
export function Postmark({ label, date, tone = "postmark", size = 64, animate = false, title }: PostmarkProps) {
  const id = useId().replace(/:/g, "");
  const ink = tone === "cancel" ? "var(--color-fail)" : "var(--color-postmark)";
  const text = stampDate(date);
  return (
    <span className={`inline-flex shrink-0 items-center ${animate ? "stamp-in" : ""}`} style={{ transform: "rotate(-8deg)" }} role="img" aria-label={title ?? `${label} ${text}`}>
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <path id={`top-${id}`} d="M 11 32 A 21 21 0 0 1 53 32" />
          <path id={`bot-${id}`} d="M 9 32 A 23 23 0 0 0 55 32" />
          <filter id={`ink-${id}`} x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="3" result="n" />
            <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -0.7 1.2" result="speck" />
            <feComposite in="SourceGraphic" in2="speck" operator="in" />
          </filter>
        </defs>
        <g filter={`url(#ink-${id})`} fill="none" stroke={ink}>
          <circle cx="32" cy="32" r="30" strokeWidth="2" />
          <circle cx="32" cy="32" r="16.5" strokeWidth="1.2" />
          <text fill={ink} stroke="none" fontSize="8.2" fontWeight="700" letterSpacing="1.4" fontFamily="Mukta, sans-serif">
            <textPath href={`#top-${id}`} startOffset="50%" textAnchor="middle">
              {label.toUpperCase()}
            </textPath>
          </text>
          <text fill={ink} stroke="none" fontSize="6.4" fontWeight="600" letterSpacing="1.6" fontFamily="Mukta, sans-serif" dominantBaseline="hanging">
            <textPath href={`#bot-${id}`} startOffset="50%" textAnchor="middle">
              JOB RADAR
            </textPath>
          </text>
          <text x="32" y="34.6" fill={ink} stroke="none" fontSize="6.3" fontWeight="700" letterSpacing="-0.1" textAnchor="middle" fontFamily="Mukta, sans-serif" style={{ fontVariantNumeric: "tabular-nums" }}>
            {text}
          </text>
        </g>
      </svg>
      {tone === "cancel" && (
        <svg width={size * 0.7} height={size * 0.5} viewBox="0 0 44 32" aria-hidden="true" className="-ml-2" style={{ opacity: 0.85 }}>
          {[8, 16, 24].map((y) => (
            <path key={y} d={`M0 ${y} q 5.5 -4 11 0 t 11 0 t 11 0 t 11 0`} fill="none" stroke={ink} strokeWidth="1.6" />
          ))}
        </svg>
      )}
    </span>
  );
}
