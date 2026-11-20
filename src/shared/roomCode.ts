// Room codes: 6 characters from an alphabet without look-alikes
// (no I, L, O, 0, 1), so a code read aloud or off a phone is typed right.
// 31^6 is about 887 million codes, far more than a free tier will ever hold.

export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

export function isRoomCode(code: string): boolean {
  return CODE_RE.test(code);
}

/** Uppercase and strip spaces, so "abc 123" typed on a phone still works. */
export function normalizeRoomCode(input: string): string {
  return input.replace(/\s+/g, "").toUpperCase();
}

/** `randomInts` must return CODE_LENGTH uniform values in [0, 2^32). */
export function makeRoomCode(randomInts: Uint32Array): string {
  return Array.from(randomInts, (n) => CODE_ALPHABET[n % CODE_ALPHABET.length]).join("");
}
