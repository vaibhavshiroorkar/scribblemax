// Keeps the CSS variable --app-h equal to the height the user can actually
// see. On phones the on-screen keyboard shrinks that height without changing
// 100vh, so a layout sized by vh gets pushed up and the drawing scrolls out
// of view while you type a guess. Sizing the game to --app-h instead makes
// the board shrink to stay visible above the keyboard.
//
// Chrome on Android can do this natively (viewport meta
// `interactive-widget=resizes-content`, set in index.html); iOS Safari
// cannot, so this hook covers both.
//
// It also sets `data-kb` on <html> while the keyboard is open, so the CSS can
// hide what does not fit (players strip, drawing tools). Neither browser
// reports the keyboard directly. The sign used here works on both: a text
// field has focus and the visible height dropped well below the tallest
// height seen at this width (a rotation changes the width and starts over).
import { useEffect } from "preact/hooks";

/** The visible height must drop below this share of the full height. */
const KEYBOARD_RATIO = 0.8;

export function useAppHeight(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    let fullWidth = 0;
    let fullHeight = 0;

    const update = () => {
      const h = vv?.height ?? window.innerHeight;
      const w = Math.round(vv?.width ?? window.innerWidth);
      if (w !== fullWidth) {
        fullWidth = w;
        fullHeight = h;
      }
      fullHeight = Math.max(fullHeight, h);
      root.style.setProperty("--app-h", `${Math.round(h)}px`);
      const kb = isTyping() && h < fullHeight * KEYBOARD_RATIO;
      if (kb) root.dataset.kb = "open";
      else delete root.dataset.kb;
      // iOS scrolls the page to keep the focused input in view; with the
      // layout already fitted to the visible area, scrolling only hides the
      // top bar, so undo it.
      if (vv && vv.offsetTop > 0) window.scrollTo(0, 0);
    };
    // Focus changes come before the resize on some phones and after it on
    // others, so check on both.
    const onFocus = () => requestAnimationFrame(update);

    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onFocus);
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onFocus);
      delete root.dataset.kb;
    };
  }, []);
}

function isTyping(): boolean {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
  return (
    el.tagName === "INPUT" &&
    !["checkbox", "radio", "color", "range", "button"].includes((el as HTMLInputElement).type)
  );
}
