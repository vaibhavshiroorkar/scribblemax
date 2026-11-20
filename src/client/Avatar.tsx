// A round blob built from parts: body color, eyes, mouth and an optional
// extra. 40-unit grid; the body sits low enough that hats fit above it.
import type { JSX } from "preact";
import { AVATAR_COLORS, type Avatar as AvatarData } from "../shared/avatar";

const INK = "#1d1d2b";
const line = { stroke: INK, "stroke-width": 2.2, fill: "none", "stroke-linecap": "round" } as const;

const heart = (x: number, y: number) =>
  `M${x} ${y + 2.6} l-3 -3 a1.7 1.7 0 0 1 3 -2 a1.7 1.7 0 0 1 3 2 z`;

/** Indexed like AVATAR_EYES in shared/avatar.ts. */
const EYES: JSX.Element[] = [
  <>
    <circle cx="15" cy="20" r="2.1" fill={INK} />
    <circle cx="25" cy="20" r="2.1" fill={INK} />
  </>,
  <>
    <circle cx="15" cy="20" r="4.2" fill="#fff" stroke={INK} stroke-width="1" />
    <circle cx="25" cy="20" r="4.2" fill="#fff" stroke={INK} stroke-width="1" />
    <circle cx="16.4" cy="21" r="1.9" fill={INK} />
    <circle cx="23.8" cy="19" r="1.9" fill={INK} />
  </>,
  <>
    <path d="M12.5 20 h5" {...line} />
    <circle cx="25" cy="20" r="2.1" fill={INK} />
  </>,
  <path d="M12 19.5 q3 2.2 6 0 M22 19.5 q3 2.2 6 0" {...line} />,
  <path d="M12 21 q3 -3.2 6 0 M22 21 q3 -3.2 6 0" {...line} />,
  <>
    <circle cx="15" cy="21" r="2" fill={INK} />
    <circle cx="25" cy="21" r="2" fill={INK} />
    <path d="M11.5 16 l6 2 M28.5 16 l-6 2" {...line} />
  </>,
  <path d="M13 18 l4 4 M17 18 l-4 4 M23 18 l4 4 M27 18 l-4 4" {...line} stroke-width="1.9" />,
  <>
    <path d={heart(15, 18)} fill="#ef233c" />
    <path d={heart(25, 18)} fill="#ef233c" />
  </>,
];

/** Indexed like AVATAR_MOUTHS. */
const MOUTHS: JSX.Element[] = [
  <path d="M14 27 q6 5 12 0" {...line} />,
  <ellipse cx="20" cy="29" rx="2.8" ry="3.3" fill={INK} />,
  <path d="M15.5 28.5 h9" {...line} />,
  <path
    d="M13.5 26.5 h13 q0 6 -6.5 6 q-6.5 0 -6.5 -6 z"
    fill="#fff"
    stroke={INK}
    stroke-width="1.8"
    stroke-linejoin="round"
  />,
  <>
    <path d="M18.4 29.4 q1.9 5.2 4 0" fill="#ef476f" stroke={INK} stroke-width="1" />
    <path d="M14 27 q6 5 12 0" {...line} />
  </>,
  <path d="M14 31 q6 -5 12 0" {...line} />,
  <path d="M15 29.5 q6 2 11 -3.5" {...line} />,
];

/** Indexed like AVATAR_EXTRAS; 0 is "none". */
const EXTRAS: (JSX.Element | null)[] = [
  null,
  <g transform="rotate(-12 20 9)">
    <path
      d="M14 11 L20 -1 L26 11 Z"
      fill="#118ab2"
      stroke={INK}
      stroke-width="1.5"
      stroke-linejoin="round"
    />
    <path d="M16.5 6 L23.5 6 M15.2 8.6 L24.8 8.6" stroke="#ffd166" stroke-width="1.5" />
    <circle cx="20" cy="-1" r="1.8" fill="#ef476f" stroke={INK} stroke-width="1" />
  </g>,
  <path
    d="M12 11 l1.5 -8 l4 4.5 l2.5 -6 l2.5 6 l4 -4.5 l1.5 8 z"
    fill="#ffd166"
    stroke={INK}
    stroke-width="1.5"
    stroke-linejoin="round"
  />,
  <>
    <circle cx="15" cy="20" r="4.6" fill="none" stroke={INK} stroke-width="1.6" />
    <circle cx="25" cy="20" r="4.6" fill="none" stroke={INK} stroke-width="1.6" />
    <path d="M19.6 19.5 h0.8 M10.4 19 l-3 -1.5 M29.6 19 l3 -1.5" stroke={INK} stroke-width="1.6" />
  </>,
  <>
    <rect x="10" y="17" width="9" height="6" rx="2.5" fill={INK} />
    <rect x="21" y="17" width="9" height="6" rx="2.5" fill={INK} />
    <path d="M19 19 h2 M10 19 l-2.5 -1.5 M30 19 l2.5 -1.5" stroke={INK} stroke-width="1.6" />
    <path d="M12 18.5 l2.5 0" stroke="#fff" stroke-width="1" stroke-linecap="round" />
  </>,
  <g transform="translate(29 10) rotate(20)">
    <path
      d="M0 0 l-6 -4 v8 z M0 0 l6 -4 v8 z"
      fill="#ef476f"
      stroke={INK}
      stroke-width="1.3"
      stroke-linejoin="round"
    />
    <circle r="1.8" fill="#ef476f" stroke={INK} stroke-width="1.3" />
  </g>,
  <>
    <path d="M6 24 a14 14 0 0 1 28 0" fill="none" stroke={INK} stroke-width="2.6" />
    <rect
      x="3.5"
      y="20"
      width="5"
      height="9"
      rx="2"
      fill="#ef476f"
      stroke={INK}
      stroke-width="1.4"
    />
    <rect
      x="31.5"
      y="20"
      width="5"
      height="9"
      rx="2"
      fill="#ef476f"
      stroke={INK}
      stroke-width="1.4"
    />
  </>,
  <path d="M13 27 q3.5 -3.4 7 -0.6 q3.5 -2.8 7 0.6 q-3.6 1.8 -7 0 q-3.4 1.8 -7 0 z" fill={INK} />,
];

export function Avatar({ avatar, size = 40 }: { avatar: AvatarData; size?: number }) {
  const fill = AVATAR_COLORS[avatar.color] ?? AVATAR_COLORS[0];
  return (
    <svg class="avatar" width={size} height={size} viewBox="0 -2 40 42" aria-hidden="true">
      <path
        d="M20 8.5 C29 8.5 34.5 14 34.5 23 C34.5 32 29 37.5 20 37.5 C11 37.5 5.5 32 5.5 23 C5.5 14 11 8.5 20 8.5 Z"
        fill={fill}
        stroke={INK}
        stroke-width="1.5"
      />
      {EYES[avatar.eyes] ?? EYES[0]}
      {MOUTHS[avatar.mouth] ?? MOUTHS[0]}
      {EXTRAS[avatar.extra] ?? null}
    </svg>
  );
}
