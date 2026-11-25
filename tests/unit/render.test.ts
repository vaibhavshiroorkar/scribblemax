import { describe, expect, it } from "vitest";
import { floodFill, RES } from "../../src/client/render";

/** A fake 2D context over a plain RGBA buffer, enough for floodFill. */
function fakeCtx(w: number, h: number, paint: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = paint(x, y);
      data.set([v, v, v, 255], (y * w + x) * 4);
    }
  }
  const ctx = {
    canvas: { width: w, height: h },
    getImageData: () => ({ data }),
    putImageData: () => {},
  };
  const grey = (x: number, y: number) => data[(y * w + x) * 4]!;
  return { ctx: ctx as unknown as CanvasRenderingContext2D, grey };
}

describe("bucket fill", () => {
  it("covers the soft edge of a stroke, leaving no pale ring", () => {
    // White paper, a black line down column 10, and grey antialiased edges
    // either side of it (column 9 is a half blend, column 8 a light one).
    const edge: Record<number, number> = { 8: 200, 9: 128, 10: 0, 11: 128, 12: 200 };
    const { ctx, grey } = fakeCtx(20, 6, (x) => edge[x] ?? 255);
    floodFill(ctx, 1 / RES, 1 / RES, "#000000");
    for (let y = 0; y < 6; y++) {
      expect([grey(7, y), grey(8, y), grey(9, y), grey(10, y)]).toEqual([0, 0, 0, 0]);
      expect(grey(15, y)).toBe(255); // the other side of the line is untouched
    }
  });

  it("also covers dark edge pixels when the fill matches the stroke", () => {
    // A dark blend (60) between the paper and a black core: past the edge
    // limit, but it lies between paper and the fill color, so it is edge.
    const edge: Record<number, number> = { 9: 60, 10: 0, 11: 0 };
    const { ctx, grey } = fakeCtx(20, 4, (x) => edge[x] ?? 255);
    floodFill(ctx, 1 / RES, 1 / RES, "#000000");
    expect(grey(9, 0)).toBe(0);
  });

  it("keeps a dark outline when filling with a light color", () => {
    const edge: Record<number, number> = { 9: 60, 10: 0, 11: 0 };
    const { ctx, grey } = fakeCtx(20, 4, (x) => edge[x] ?? 255);
    floodFill(ctx, 1 / RES, 1 / RES, "#ffd166");
    expect(grey(10, 0)).toBe(0);
    expect(grey(11, 0)).toBe(0);
  });
});
