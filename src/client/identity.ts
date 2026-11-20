// Who this browser is. Two stores with different lifetimes:
//   - localStorage holds the profile (name, avatar) so it is prefilled next time;
//   - sessionStorage holds the per-room seat token, scoped to this tab, so a
//     refresh keeps your seat but a second tab joins as a second player.
// Storage can be unavailable (private mode, blocked site data). Every access
// is wrapped: the game must still work, just without remembering anything.
import { upgradeAvatar, type Avatar } from "../shared/avatar";

export interface Profile {
  name: string;
  avatar: Avatar;
}

const PROFILE_KEY = "smx.profile";

export function loadProfile(): Profile | null {
  const raw = read(localStorage, PROFILE_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Profile;
    if (typeof p.name !== "string" || !p.avatar) return null;
    // Profiles saved by version 0.1 have the old { color, face } avatar.
    return { name: p.name, avatar: upgradeAvatar(p.avatar) };
  } catch {
    console.warn("ignoring unreadable saved profile");
    return null;
  }
}

export function saveProfile(p: Profile): void {
  write(localStorage, PROFILE_KEY, JSON.stringify(p));
}

/** The secret seat token for `code` in this tab, created on first use. */
export function seatToken(code: string): string {
  const key = `smx.seat.${code}`;
  const existing = read(sessionStorage, key);
  if (existing) return existing;
  const token = crypto.randomUUID();
  write(sessionStorage, key, token);
  return token;
}

/** Whether this tab already passed the join screen for `code`. */
export function hasEntered(code: string): boolean {
  return read(sessionStorage, `smx.entered.${code}`) === "1";
}

/** After leaving on purpose: the next visit shows the join card and takes a new seat. */
export function forgetRoom(code: string): void {
  for (const key of [`smx.entered.${code}`, `smx.seat.${code}`]) {
    try {
      sessionStorage.removeItem(key);
    } catch (err) {
      console.warn(`storage remove failed for ${key}`, err);
    }
  }
}

export function markEntered(code: string): void {
  write(sessionStorage, `smx.entered.${code}`, "1");
}

const COLORS_KEY = "smx.colors";
export const MAX_RECENT_COLORS = 7;

/** Custom colors this browser picked before, newest first. */
export function loadRecentColors(): string[] {
  const raw = read(localStorage, COLORS_KEY);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list)
      ? list.filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c))
      : [];
  } catch {
    console.warn("ignoring unreadable saved colors");
    return [];
  }
}

export function saveRecentColors(colors: string[]): void {
  write(localStorage, COLORS_KEY, JSON.stringify(colors.slice(0, MAX_RECENT_COLORS)));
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
