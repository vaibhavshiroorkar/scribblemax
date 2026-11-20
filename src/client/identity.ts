// Who this browser is. All of it lives in localStorage, so it survives what
// phones do to tabs: refreshing, discarding a background tab, reopening the
// invite link (a new tab), launching from the home screen.
//   - the profile (name, avatar), prefilled next time;
//   - a seat token per room: the same browser always gets the same seat
//     back, host role included. Two tabs share one seat; the newer wins.
//     (It used to be per tab, in localStorage, and a phone that reopened
//     the link joined as a stranger, "Ana 2", leaving the host seat empty.)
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
  const existing = read(localStorage, key);
  if (existing) return existing;
  const token = crypto.randomUUID();
  write(localStorage, key, token);
  return token;
}

/** Whether this tab already passed the join screen for `code`. */
export function hasEntered(code: string): boolean {
  return read(localStorage, `smx.entered.${code}`) === "1";
}

/** After leaving on purpose: the next visit shows the join card and takes a new seat. */
export function forgetRoom(code: string): void {
  for (const key of [`smx.entered.${code}`, `smx.seat.${code}`]) {
    try {
      localStorage.removeItem(key);
    } catch (err) {
      console.warn(`storage remove failed for ${key}`, err);
    }
  }
}

export function markEntered(code: string): void {
  write(localStorage, `smx.entered.${code}`, "1");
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
