// Who this browser is. Two stores with different lifetimes:
//   - localStorage holds the profile (name, avatar) so it is prefilled next time;
//   - sessionStorage holds the per-room seat token, scoped to this tab, so a
//     refresh keeps your seat but a second tab joins as a second player.
// Storage can be unavailable (private mode, blocked site data). Every access
// is wrapped: the game must still work, just without remembering anything.
import type { Avatar } from "../shared/avatar";
import { AVATAR_COLORS, AVATAR_FACES } from "../shared/avatar";

export interface Profile {
  name: string;
  avatar: Avatar;
}

const PROFILE_KEY = "skm.profile";

export function loadProfile(): Profile | null {
  const raw = read(localStorage, PROFILE_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Profile;
    return typeof p.name === "string" && p.avatar ? p : null;
  } catch {
    console.warn("ignoring unreadable saved profile");
    return null;
  }
}

export function saveProfile(p: Profile): void {
  write(localStorage, PROFILE_KEY, JSON.stringify(p));
}

export function randomAvatar(): Avatar {
  return {
    color: Math.floor(Math.random() * AVATAR_COLORS.length),
    face: Math.floor(Math.random() * AVATAR_FACES),
  };
}

/** The secret seat token for `code` in this tab, created on first use. */
export function seatToken(code: string): string {
  const key = `skm.seat.${code}`;
  const existing = read(sessionStorage, key);
  if (existing) return existing;
  const token = crypto.randomUUID();
  write(sessionStorage, key, token);
  return token;
}

/** Whether this tab already passed the join screen for `code`. */
export function hasEntered(code: string): boolean {
  return read(sessionStorage, `skm.entered.${code}`) === "1";
}

export function markEntered(code: string): void {
  write(sessionStorage, `skm.entered.${code}`, "1");
}

function read(store: Storage, key: string): string | null {
  try {
    return store.getItem(key);
  } catch (err) {
    console.warn(`storage read failed for ${key}`, err);
    return null;
  }
}

function write(store: Storage, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch (err) {
    console.warn(`storage write failed for ${key}`, err);
  }
}
