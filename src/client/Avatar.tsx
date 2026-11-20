// A round blob with a face, drawn in SVG from two small numbers.
import { AVATAR_COLORS, type Avatar as AvatarData } from "../shared/avatar";

const INK = "#1d1d2b";

const FACES = [
  // 0 happy
  <>
    <circle cx="13" cy="15" r="2.2" fill={INK} />
    <circle cx="27" cy="15" r="2.2" fill={INK} />
    <path d="M12 24 q8 7 16 0" stroke={INK} stroke-width="2.4" fill="none" stroke-linecap="round" />
  </>,
  // 1 surprised
  <>
    <circle cx="13" cy="15" r="2.2" fill={INK} />
    <circle cx="27" cy="15" r="2.2" fill={INK} />
    <ellipse cx="20" cy="26" rx="3.5" ry="4.2" fill={INK} />
  </>,
  // 2 wink
  <>
    <path d="M10 15 h6" stroke={INK} stroke-width="2.4" stroke-linecap="round" />
    <circle cx="27" cy="15" r="2.2" fill={INK} />
    <path d="M12 23 q8 7 16 0" stroke={INK} stroke-width="2.4" fill="none" stroke-linecap="round" />
  </>,
  // 3 sleepy
  <>
    <path
      d="M10 16 q3 2 6 0 M24 16 q3 2 6 0"
      stroke={INK}
      stroke-width="2.2"
      fill="none"
      stroke-linecap="round"
    />
    <path d="M15 26 h10" stroke={INK} stroke-width="2.4" stroke-linecap="round" />
  </>,
  // 4 googly
  <>
    <circle cx="13" cy="15" r="5" fill="#fff" />
    <circle cx="27" cy="15" r="5" fill="#fff" />
    <circle cx="14.5" cy="16" r="2.2" fill={INK} />
    <circle cx="25.5" cy="14" r="2.2" fill={INK} />
    <path d="M14 26 q6 4 12 0" stroke={INK} stroke-width="2.4" fill="none" stroke-linecap="round" />
  </>,
  // 5 cheeky
  <>
    <circle cx="13" cy="15" r="2.2" fill={INK} />
    <circle cx="27" cy="15" r="2.2" fill={INK} />
    <path d="M12 23 q8 6 16 0" stroke={INK} stroke-width="2.4" fill="none" stroke-linecap="round" />
    <path d="M19 26 q2 6 5 0" fill="#ef476f" />
  </>,
];

export function Avatar({ avatar, size = 40 }: { avatar: AvatarData; size?: number }) {
  const fill = AVATAR_COLORS[avatar.color] ?? AVATAR_COLORS[0];
  return (
    <svg class="avatar" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <path
        d="M20 2 C31 2 38 9 38 20 C38 31 31 38 20 38 C9 38 2 31 2 20 C2 9 9 2 20 2 Z"
        fill={fill}
        stroke={INK}
        stroke-width="1.5"
      />
      {FACES[avatar.face] ?? FACES[0]}
    </svg>
  );
}
