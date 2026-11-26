import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "../../src/client/clipboard";

/** A stand-in for the invite link's <input>, recording what was done to it. */
function fakeInput() {
  return { focus: vi.fn(), select: vi.fn(), setSelectionRange: vi.fn() };
}

function stubBrowser(opts: { writeText?: () => Promise<void>; execCommand?: () => boolean }) {
  vi.stubGlobal("navigator", opts.writeText ? { clipboard: { writeText: opts.writeText } } : {});
  vi.stubGlobal("document", { execCommand: vi.fn(opts.execCommand ?? (() => false)) });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("copyText", () => {
  it("uses the clipboard API when the browser allows it", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubBrowser({ writeText });
    expect(await copyText("https://x/r/ABC", fakeInput() as never)).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("https://x/r/ABC");
  });

  // Regression: in-app browsers (WhatsApp, Instagram, the Claude app's own
  // pane) refuse the clipboard API and also block window.prompt, so the old
  // fallback did nothing visible and "Copy link" looked broken.
  it("falls back to copying the selected input when the clipboard API is refused", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    stubBrowser({
      writeText: () => Promise.reject(new Error("NotAllowedError")),
      execCommand: () => true,
    });
    const input = fakeInput();
    expect(await copyText("https://x/r/ABC", input as never)).toBe("copied");
    expect(input.select).toHaveBeenCalled();
    expect(document.execCommand).toHaveBeenCalledWith("copy");
  });

  it("works without any clipboard API (plain http)", async () => {
    stubBrowser({ execCommand: () => true });
    expect(await copyText("https://x/r/ABC", fakeInput() as never)).toBe("copied");
  });

  it("leaves the link selected for a manual copy when both ways fail", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    stubBrowser({ writeText: () => Promise.reject(new Error("NotAllowedError")) });
    const input = fakeInput();
    expect(await copyText("https://x/r/ABC", input as never)).toBe("selected");
    expect(input.select).toHaveBeenCalled();
  });
});
