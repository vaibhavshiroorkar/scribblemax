// Avatars are built from parts: a body color, eyes, a mouth and an optional
// extra (hat, glasses...). Each part is a small number, so join messages stay
// tiny and nothing is uploaded. client/Avatar.tsx draws them in SVG.
//
// Version 0.1 avatars were { color, face } with 6 fixed faces; see
// upgradeAvatar, which maps them onto the parts.

export const AVATAR_COLORS = [
  "#ef476f",
  "#f78c6b",
  "#ffd166",
  "#83d483",
  "#06d6a0",
  "#0cb0a9",
  "#118ab2",
  "#4f6dd8",
  "#8e6bd8",
  "#d36bd8",
  "#a0785a",
  "#6c757d",
  "#ff9ebb",
  "#b5e48c",
  "#90e0ef",
  "#f4f1de",
] as const;

export const AVATAR_EYES = [
  "Dots",
  "Googly",
  "Wink",
  "Sleepy",
  "Happy",
  "Grumpy",
  "Dizzy",
  "Hearts",
] as const;

export const AVATAR_MOUTHS = ["Smile", "Wow", "Flat", "Grin", "Tongue", "Frown", "Smirk"] as const;

export const AVATAR_EXTRAS = [
  "None",
  "Party hat",
  "Crown",
  "Glasses",
  "Shades",
  "Bow",
  "Headphones",
  "Moustache",
] as const;

export interface Avatar {
  color: number;
  eyes: number;
  mouth: number;
  extra: number;
}

/** The parts and how many choices each has, for pickers and validation. */
export const AVATAR_PARTS = {
  color: AVATAR_COLORS.length,
  eyes: AVATAR_EYES.length,
  mouth: AVATAR_MOUTHS.length,
  extra: AVATAR_EXTRAS.length,
} as const;

export type AvatarPart = keyof typeof AVATAR_PARTS;

/** Old fixed faces as [eyes, mouth]: happy, surprised, wink, sleepy, googly, cheeky. */
const LEGACY_FACES: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, 1],
  [2, 0],
  [3, 2],
  [1, 0],
  [0, 4],
];

/**
 * Accept either avatar shape. Saved profiles and rooms from version 0.1 use
 * { color, face }; a phone with the old page still open sends it too.
 * Out-of-range parts fall back to the first choice.
 */
export function upgradeAvatar(raw: {
  color: number;
  face?: number;
  eyes?: number;
  mouth?: number;
  extra?: number;
}): Avatar {
  const legacy = raw.face !== undefined ? LEGACY_FACES[raw.face] : undefined;
  const pick = (value: number | undefined, part: AvatarPart) =>
    value !== undefined && Number.isInteger(value) && value >= 0 && value < AVATAR_PARTS[part]
      ? value
      : 0;
  return {
    color: pick(raw.color, "color"),
    eyes: pick(raw.eyes ?? legacy?.[0], "eyes"),
    mouth: pick(raw.mouth ?? legacy?.[1], "mouth"),
    extra: pick(raw.extra, "extra"),
  };
}

export function randomAvatar(rng: () => number = Math.random): Avatar {
  const r = (n: number) => Math.floor(rng() * n);
  return {
    color: r(AVATAR_PARTS.color),
    eyes: r(AVATAR_PARTS.eyes),
    mouth: r(AVATAR_PARTS.mouth),
    // Most random avatars go without an extra, so extras stay special.
    extra: rng() < 0.5 ? 0 : r(AVATAR_PARTS.extra),
  };
}
