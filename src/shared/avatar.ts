// Avatars are a color plus a face drawn in SVG (see client/Avatar.tsx).
// Storing two small numbers keeps join messages tiny and needs no uploads.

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
] as const;

/** Number of face variants the client knows how to draw. */
export const AVATAR_FACES = 6;

export interface Avatar {
  color: number;
  face: number;
}
