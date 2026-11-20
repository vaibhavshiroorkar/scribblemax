import { describe, expect, it } from "vitest";
import { applyOps } from "../../src/shared/drawing";
import type { DrawOp } from "../../src/shared/protocol";
import { isRoomCode, makeRoomCode, normalizeRoomCode } from "../../src/shared/roomCode";

const line = (s: string, ...p: number[]): DrawOp => ({ k: "line", s, c: "#000000", w: 4, p });

describe("applyOps", () => {
  it("undo removes every batch of the last stroke, not just the last batch", () => {
    const history = applyOps(
      [],
      [line("a", 0, 0, 1, 1), line("b", 1, 1, 2, 2), line("b", 2, 2, 3, 3)],
    );
    expect(applyOps(history, [{ k: "undo" }])).toEqual([line("a", 0, 0, 1, 1)]);
  });

  it("undo twice walks back two strokes; undo on empty is a no-op", () => {
    const history = applyOps([], [line("a", 0, 0), line("b", 1, 1)]);
    expect(applyOps(history, [{ k: "undo" }, { k: "undo" }, { k: "undo" }])).toEqual([]);
  });

  it("clear wipes everything before it, and cannot be undone", () => {
    const out = applyOps([line("a", 0, 0)], [{ k: "clear" }, line("b", 5, 5), { k: "undo" }]);
    expect(out).toEqual([]);
  });

  it("drops new strokes beyond the cap but still undoes", () => {
    const full = applyOps([], [line("a", 0, 0), line("b", 1, 1)], 2);
    expect(applyOps(full, [line("c", 2, 2)], 2)).toHaveLength(2);
    expect(applyOps(full, [{ k: "undo" }], 2)).toHaveLength(1);
  });

  it("does not mutate the input history", () => {
    const history = [line("a", 0, 0)];
    applyOps(history, [line("b", 1, 1)]);
    expect(history).toHaveLength(1);
  });
});

describe("room codes", () => {
  it("makes valid 6-character codes without look-alike characters", () => {
    const code = makeRoomCode(new Uint32Array([0, 1, 2, 3, 30, 31]));
    expect(code).toBe("ABCD9A");
    expect(isRoomCode(code)).toBe(true);
  });

  it("rejects look-alikes and wrong lengths", () => {
    for (const bad of ["ABCDE0", "ABCDEO", "ABCDEI", "ABCDEL", "ABC", "ABCDEFG"]) {
      expect(isRoomCode(bad)).toBe(false);
    }
  });

  it("normalizes what people type on phones", () => {
    expect(normalizeRoomCode(" ks2 326 ")).toBe("KS2326");
  });
});
