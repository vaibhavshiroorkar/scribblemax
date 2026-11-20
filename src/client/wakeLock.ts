// Keeps the phone screen on while `active`. Watching someone draw involves
// no touches, so without this the screen dims and locks mid-turn, which also
// drops the connection. Supported on Android Chrome and iOS 16.4+; elsewhere
// it quietly does nothing. The OS releases the lock whenever the page is
// hidden, so it is requested again each time the page becomes visible.
import { useEffect } from "preact/hooks";

export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (document.visibilityState !== "visible" || sentinel) return;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (cancelled) {
          await lock.release();
          return;
        }
        sentinel = lock;
        lock.addEventListener("release", () => {
          if (sentinel === lock) sentinel = null;
        });
      } catch (err) {
        // Refused (battery saver, no user gesture yet): the game still works.
        console.info("screen wake lock not granted", err);
      }
    };

    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release().catch((err) => console.warn("wake lock release failed", err));
      sentinel = null;
    };
  }, [active]);
}
