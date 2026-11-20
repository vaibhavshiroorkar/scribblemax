import { describe, expect, it } from "vitest";
import { clientMessageSchema } from "../../src/shared/protocol";
import {
  CUSTOM_WORDS_MAX_COUNT,
  MIN_WORDS_TO_START,
  PACKS,
  PACK_IDS,
  buildWordPool,
  parseCustomWords,
  parsePack,
} from "../../src/shared/words";

describe("word packs", () => {
  it.each(PACK_IDS)("pack %s has enough unique words to play alone", (id) => {
    const words = PACKS[id].words;
    expect(words.length).toBeGreaterThanOrEqual(MIN_WORDS_TO_START);
    expect(new Set(words.map((w) => w.toLowerCase())).size).toBe(words.length);
    for (const w of words) expect(w).toBe(w.trim());
  });

  it("marks only the NSFW pack as adult", () => {
    expect(PACK_IDS.filter((id) => PACKS[id].adult)).toEqual(["nsfw"]);
  });

  it("skips comments and blank lines", () => {
    expect(parsePack("# title\n\ncat\n  dog  \n# note\n")).toEqual(["cat", "dog"]);
  });
});

describe("custom words", () => {
  it("splits on commas and new lines, trims and dedupes", () => {
    expect(parseCustomWords("Cat, dog\n  hot   dog ,cat,,")).toEqual(["Cat", "dog", "hot dog"]);
  });

  it("drops words longer than 30 characters and caps the count", () => {
    expect(parseCustomWords("x".repeat(31))).toEqual([]);
    const many = Array.from({ length: 600 }, (_, i) => `w${i}`).join(",");
    expect(parseCustomWords(many)).toHaveLength(CUSTOM_WORDS_MAX_COUNT);
  });

  it("combines packs and custom words, or uses custom only", () => {
    const both = buildWordPool({ packs: ["places"], customWords: ["zz"], customOnly: false });
    expect(both).toContain("zz");
    expect(both).toContain("igloo");
    const only = buildWordPool({ packs: ["places"], customWords: ["zz"], customOnly: true });
    expect(only).toEqual(["zz"]);
  });
});

describe("protocol validation", () => {
  it("accepts a well-formed stroke", () => {
    const msg = { t: "draw", ops: [{ k: "line", s: "a1", c: "#112233", w: 10, p: [1, 2, 3, 4] }] };
    expect(clientMessageSchema.safeParse(msg).success).toBe(true);
  });

  it.each([
    [
      "odd point count",
      { t: "draw", ops: [{ k: "line", s: "a", c: "#000000", w: 4, p: [1, 2, 3] }] },
    ],
    [
      "off-canvas point",
      { t: "draw", ops: [{ k: "line", s: "a", c: "#000000", w: 4, p: [1, 9999] }] },
    ],
    ["script as color", { t: "draw", ops: [{ k: "fill", s: "a", c: "<script>", x: 1, y: 1 }] }],
    ["empty chat", { t: "chat", text: "   " }],
    [
      "long name",
      {
        t: "join",
        token: "x".repeat(20),
        name: "n".repeat(21),
        avatar: { color: 0, eyes: 0, mouth: 0, extra: 0 },
      },
    ],
    ["unknown type", { t: "hack" }],
  ])("rejects %s", (_label, msg) => {
    expect(clientMessageSchema.safeParse(msg).success).toBe(false);
  });
});

describe("lobby option validation", () => {
  it.each([
    [{ wordChoices: 0 }],
    [{ wordChoices: 6 }],
    [{ hints: -1 }],
    [{ hints: 6 }],
    [{ wordMode: "mystery" }],
  ])("rejects %j", (patch) => {
    expect(clientMessageSchema.safeParse({ t: "settings", patch }).success).toBe(false);
  });

  it("accepts choosing the fifth word", () => {
    expect(clientMessageSchema.safeParse({ t: "choose", index: 4 }).success).toBe(true);
  });
});

describe("voice message validation", () => {
  const ok = (msg: unknown) => clientMessageSchema.safeParse(msg).success;
  it("accepts voice state changes and the three signal kinds", () => {
    expect(ok({ t: "voice", state: "muted" })).toBe(true);
    expect(ok({ t: "rtc", to: "p2", signal: { kind: "offer", sdp: "v=0..." } })).toBe(true);
    expect(ok({ t: "rtc", to: "p2", signal: { kind: "answer", sdp: "v=0..." } })).toBe(true);
    expect(
      ok({
        t: "rtc",
        to: "p2",
        signal: { kind: "ice", candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 },
      }),
    ).toBe(true);
  });
  it("rejects bad states, unknown kinds and oversized descriptions", () => {
    expect(ok({ t: "voice", state: "shouting" })).toBe(false);
    expect(ok({ t: "rtc", to: "p2", signal: { kind: "video", sdp: "x" } })).toBe(false);
    expect(ok({ t: "rtc", to: "p2", signal: { kind: "offer", sdp: "x".repeat(15_000) } })).toBe(
      false,
    );
  });
});
