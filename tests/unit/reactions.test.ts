import { describe, expect, it } from "vitest";
import { canReact, chooseWord, createGame, join, startGame } from "../../src/shared/game";
import { clientMessageSchema, REACTIONS } from "../../src/shared/protocol";

const avatar = { color: 0, eyes: 0, mouth: 0, extra: 0 };

describe("reactions", () => {
  it("accepts only the known emoji, so they cannot carry the word", () => {
    for (const emoji of REACTIONS) {
      expect(clientMessageSchema.safeParse({ t: "react", emoji }).success).toBe(true);
    }
    for (const emoji of ["cat", "c a t", ""]) {
      expect(clientMessageSchema.safeParse({ t: "react", emoji }).success).toBe(false);
    }
  });

  it("only non-drawers react, and only while someone is drawing", () => {
    const s = createGame("ABC234", 0);
    let n = 0;
    const seat = (name: string) =>
      join(s, { token: `token-${name}-xxxxxxxxxxxx`, name, avatar }, 0, () => `p${++n}`).playerId;
    const a = seat("A");
    const b = seat("B");
    expect(canReact(s, b)).toBe(false);
    startGame(s, a, 0, () => 0);
    expect(canReact(s, b)).toBe(false);
    const drawer = s.drawerId!;
    chooseWord(s, drawer, 0, 0);
    expect(canReact(s, drawer === a ? b : a)).toBe(true);
    expect(canReact(s, drawer)).toBe(false);
    expect(canReact(s, "stranger")).toBe(false);
  });
});
