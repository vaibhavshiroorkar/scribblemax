import { describe, expect, it } from "vitest";
import { applyOps, visibleOps, splitOps } from "../../src/shared/drawing";
import { clientMessageSchema, MAX_MESSAGE_BYTES, type DrawOp } from "../../src/shared/protocol";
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

  it("clear hides everything before it, and undo brings it back", () => {
    const cleared = applyOps([line("a", 0, 0)], [{ k: "clear" }]);
    expect(visibleOps(cleared)).toEqual([]);
    expect(visibleOps(applyOps(cleared, [{ k: "undo" }]))).toEqual([line("a", 0, 0)]);
    const drawn = applyOps(cleared, [line("b", 5, 5), { k: "undo" }, { k: "undo" }]);
    expect(visibleOps(drawn)).toEqual([line("a", 0, 0)]);
  });

  it("keeps only the last clear undoable, so history stays bounded", () => {
    const out = applyOps([], [line("a", 0, 0), { k: "clear" }, line("b", 1, 1), { k: "clear" }]);
    expect(out).toEqual([line("b", 1, 1), { k: "clear" }]);
    expect(visibleOps(applyOps(out, [{ k: "undo" }]))).toEqual([line("b", 1, 1)]);
  });

  it("replaying a history gives the same history", () => {
    const h = applyOps([], [line("a", 0, 0), { k: "clear" }, line("b", 1, 1)]);
    expect(applyOps([], h)).toEqual(h);
  });

  it("counts the cap on the visible board, so a full board can be cleared and redrawn", () => {
    const full = applyOps([], [line("a", 0, 0), line("b", 1, 1), { k: "clear" }], 2);
    expect(visibleOps(applyOps(full, [line("c", 2, 2)], 2))).toEqual([line("c", 2, 2)]);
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

describe("splitOps", () => {
  const accepted = (ops: DrawOp[]) => {
    const msg = { t: "draw", ops };
    return (
      JSON.stringify(msg).length <= MAX_MESSAGE_BYTES && clientMessageSchema.safeParse(msg).success
    );
  };

  it("splits a long stroke into messages the server accepts, in order", () => {
    const ops = Array.from({ length: 95 }, (_, i) => line("a", i, i, i + 1, i + 1));
    const batches = splitOps(ops);
    expect(batches.every(accepted)).toBe(true);
    expect(batches.flat()).toEqual(ops);
  });

  it("also splits on message size", () => {
    const points = Array.from({ length: 1_000 }, () => 700);
    const ops = Array.from({ length: 20 }, () => line("a", ...points));
    const batches = splitOps(ops);
    expect(batches.every(accepted)).toBe(true);
    expect(batches.flat()).toEqual(ops);
  });

  it("keeps a small message whole", () => {
    expect(splitOps([line("a", 0, 0), { k: "undo" }])).toHaveLength(1);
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
