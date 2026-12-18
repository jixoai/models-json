import { useId } from "react";
import { cn } from "@/lib/utils";

// macOS-style superellipse (n=5 squircle) sampled at 40 points. The mark is a
// layered liquid-glass squircle: tinted translucent body, blurred color
// blooms, top glass sheen, rim light, and a glass J glyph with a small orbit.
const SQUIRCLE =
  "M61.0 32.0L60.9 45.8L60.4 50.1L59.7 53.1L58.6 55.4L57.2 57.2L55.4 58.6L53.1 59.7L50.1 60.4L45.8 60.9L32.0 61.0L18.2 60.9L13.9 60.4L10.9 59.7L8.6 58.6L6.8 57.2L5.4 55.4L4.3 53.1L3.6 50.1L3.1 45.8L3.0 32.0L3.1 18.2L3.6 13.9L4.3 10.9L5.4 8.6L6.8 6.8L8.6 5.4L10.9 4.3L13.9 3.6L18.2 3.1L32.0 3.0L45.8 3.1L50.1 3.6L53.1 4.3L55.4 5.4L57.2 6.8L58.6 8.6L59.7 10.9L60.4 13.9L60.9 18.2Z";
const J_GLYPH = "M39 15.5v21.4c0 7.2-4.6 11.9-11.4 11.9-4.6 0-8.4-2.1-10.3-5.8";

export function LogoMark({
  size = 36,
  className,
  title,
}: {
  size?: number;
  className?: string;
  title?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const clip = "logo-clip-" + uid;
  const bg = "logo-bg-" + uid;
  const sheen = "logo-sheen-" + uid;
  const rim = "logo-rim-" + uid;
  const glyph = "logo-glyph-" + uid;
  const blur = "logo-blur-" + uid;
  const soft = "logo-soft-" + uid;
  const shadow = "logo-shadow-" + uid;
  const sheenGrad = "logo-sheengrad-" + uid;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={cn("logo-mark", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <defs>
        <clipPath id={clip}>
          <path d={SQUIRCLE} />
        </clipPath>
        <linearGradient id={bg} x1="8" y1="4" x2="56" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--logo-a)" />
          <stop offset="0.5" stopColor="var(--logo-b)" />
          <stop offset="1" stopColor="var(--logo-c)" />
        </linearGradient>
        <linearGradient id={sheenGrad} x1="32" y1="2" x2="32" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" />
          <stop offset="0.45" stopColor="#ffffff" stopOpacity="0.12" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={sheen} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(20 12) rotate(48) scale(34 22)">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.62" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={rim} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.92" />
          <stop offset="0.38" stopColor="#ffffff" stopOpacity="0.18" />
          <stop offset="0.72" stopColor="#ffffff" stopOpacity="0.1" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id={glyph} x1="20" y1="14" x2="42" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#eef6ff" />
          <stop offset="1" stopColor="#c7e6ff" />
        </linearGradient>
        <filter id={blur} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <filter id={soft} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="1.8" />
        </filter>
        <filter id={shadow} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="1.4" stdDeviation="1.4" floodColor="var(--logo-shadow)" floodOpacity="0.55" />
        </filter>
      </defs>
      <g clipPath={"url(#" + clip + ")"}>
        <path d={SQUIRCLE} fill={"url(#" + bg + ")"} />
        <g filter={"url(#" + blur + ")"} opacity="0.85">
          <circle cx="15" cy="15" r="18" fill="var(--logo-blob-a)" />
          <circle cx="51" cy="48" r="20" fill="var(--logo-blob-b)" />
          <circle cx="50" cy="11" r="11" fill="var(--logo-blob-c)" />
        </g>
        <path d={SQUIRCLE} fill={"url(#" + sheenGrad + ")"} />
        <path d={SQUIRCLE} fill={"url(#" + sheen + ")"} />
        <ellipse cx="27" cy="9.5" rx="21" ry="6.5" fill="#ffffff" opacity="0.5" filter={"url(#" + soft + ")"} />
        <path d={SQUIRCLE} fill="none" stroke={"url(#" + rim + ")"} strokeWidth="1.6" />
        <path
          d={SQUIRCLE}
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.25"
          strokeWidth="0.7"
          transform="translate(32 32) scale(0.91) translate(-32 -32)"
        />
        <g filter={"url(#" + shadow + ")"}>
          <path d={J_GLYPH} fill="none" stroke={"url(#" + glyph + ")"} strokeWidth="6.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="48.5" cy="16.5" r="2.7" fill="#ffffff" fillOpacity="0.96" />
          <path
            d="M42.8 10.8a14.2 14.2 0 0 1 6.9 9.6"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.62"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </g>
        <path
          d={J_GLYPH}
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.4"
          strokeWidth="1.15"
          strokeLinecap="round"
          strokeLinejoin="round"
          transform="translate(-1 -1.1)"
        />
      </g>
    </svg>
  );
}
