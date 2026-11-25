// Light/Dark theme manager with localStorage persistence.

export type Theme = "light" | "dark" | "system";

const STORAGE_KEY = "smx.theme";
type Listener = (theme: Theme) => void;
const listeners = new Set<Listener>();

export function getTheme(): Theme {
  if (typeof localStorage === "undefined") return "system";
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "light" || stored === "dark") return stored;
  return "system";
}

export function isDark(): boolean {
  const theme = getTheme();
  if (theme === "dark") return true;
  if (theme === "light") return false;
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function setTheme(theme: Theme): void {
  try {
    if (theme === "system") {
      localStorage.removeItem(STORAGE_KEY);
      document.documentElement.removeAttribute("data-theme");
    } else {
      localStorage.setItem(STORAGE_KEY, theme);
      document.documentElement.setAttribute("data-theme", theme);
    }
  } catch (err) {
    console.warn("theme setting storage failed", err);
  }
  listeners.forEach((fn) => fn(theme));
}

export function toggleTheme(): Theme {
  const dark = isDark();
  const next: Theme = dark ? "light" : "dark";
  setTheme(next);
  return next;
}

export function onThemeChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

// Initialise theme on module load
if (typeof document !== "undefined") {
  const initial = getTheme();
  if (initial !== "system") {
    document.documentElement.setAttribute("data-theme", initial);
  }
}
