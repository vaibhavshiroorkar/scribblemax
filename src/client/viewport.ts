// Keeps the CSS variable --app-h equal to the height the user can actually
// see. On phones the on-screen keyboard shrinks that height without changing
// 100vh, so a layout sized by vh gets pushed up and the drawing scrolls out
// of view while you type a guess. Sizing the game to --app-h instead makes
// the board shrink to stay visible above the keyboard.
//
// Chrome on Android can do this natively (viewport meta
// `interactive-widget=resizes-content`, set in index.html); iOS Safari
// cannot, so this hook covers both.
import { useEffect } from "preact/hooks";

export function useAppHeight(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const update = () => {
      const h = vv?.height ?? window.innerHeight;
      root.style.setProperty("--app-h", `${Math.round(h)}px`);
      // iOS scrolls the page to keep the focused input in view; with the
      // layout already fitted to the visible area, scrolling only hides the
      // top bar, so undo it.
      if (vv && vv.offsetTop > 0) window.scrollTo(0, 0);
    };
    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
}
