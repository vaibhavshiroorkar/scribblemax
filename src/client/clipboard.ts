// Copying the invite link. In-app browsers (WhatsApp, Instagram, the Claude
// app's own pane) often refuse navigator.clipboard and also block
// window.prompt, so neither can be the only way.

export type CopyResult = "copied" | "selected";

/**
 * Copy `text`. Tries the clipboard API, then the older execCommand("copy")
 * on `input` (which must hold `text`), which many in-app browsers still
 * allow. If both fail, the text is left selected in `input` so the user can
 * copy it by hand, and the result is "selected".
 */
export async function copyText(text: string, input: HTMLInputElement): Promise<CopyResult> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return "copied";
    }
  } catch (err) {
    console.warn("clipboard API refused; trying execCommand", err);
  }
  input.focus();
  input.select();
  input.setSelectionRange(0, text.length);
  try {
    if (document.execCommand("copy")) return "copied";
  } catch (err) {
    console.warn("execCommand copy failed; leaving the link selected", err);
  }
  return "selected";
}
