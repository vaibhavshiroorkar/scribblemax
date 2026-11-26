// Paints drawing ops onto a 2D canvas. Every client replays the same ops in
// the same order, so every screen shows the same picture.
import { visibleOps } from "../shared/drawing";
import { WORLD, type DrawOp } from "../shared/protocol";

export const PAPER = "#ffffff";

/**
 * Backing-store pixels per drawing unit. The canvas holds the whole world
 * (1600x1280 units, see WORLD), so at 1.5x it is 2400x1920 pixels: enough
 * for a 3x phone screen showing the board about 370 CSS pixels wide, without
 * blur. Higher would slow the bucket fill, which reads every pixel.
 */
export const RES = 1.5;

/** Canvas size in pixels. */
export const CANVAS_PX_W = WORLD.w * RES;
export const CANVAS_PX_H = WORLD.h * RES;

/** All drawing code works in world units; this maps them onto the pixels. */
export function setBoardUnits(ctx: CanvasRenderingContext2D): void {
  ctx.setTransform(RES, 0, 0, RES, -WORLD.x0 * RES, -WORLD.y0 * RES);
}

/** How far (per RGB channel, 0-255) a pixel may differ and still be filled. */
const FILL_TOLERANCE = 40;

/**
 * Past the filled area, a fill also paints up to EDGE_PASSES pixels of a
 * stroke's soft edge, where the stroke color blends into the paper. Without
 * this, filling inside a black outline with black leaves a pale ring.
 * A pixel counts as edge if it is close to the paper (within EDGE_MAX per
 * channel) or a blend of the paper and the fill color. That stops it at the
 * solid core of a stroke in another color, so an outline stays.
 */
const EDGE_PASSES = 2;
const EDGE_MAX = 140;

export function clearCanvas(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

/** Wipe and replay a full history. Used after undo, clear and on join. */
export function renderAll(ctx: CanvasRenderingContext2D, ops: readonly DrawOp[]): void {
  clearCanvas(ctx);
  for (const op of visibleOps(ops)) renderOp(ctx, op);
}

export function renderOp(ctx: CanvasRenderingContext2D, op: DrawOp): void {
  if (op.k === "line") drawPolyline(ctx, op.p, op.c, op.w);
  else if (op.k === "fill") floodFill(ctx, op.x - WORLD.x0, op.y - WORLD.y0, op.c);
  // undo never reaches here, and a clear only shows through renderAll:
  // applyOps resolves both into the history.
}

/**
 * A 2-number point list is a dot (a click without moving). Longer lists are
 * drawn as a smooth curve: straight to the first midpoint, then a quadratic
 * curve through each midpoint with the real point as its control, then
 * straight to the last point. The curve still starts and ends on the real
 * end points, so the batches of one stroke join up.
 */
export function drawPolyline(
  ctx: CanvasRenderingContext2D,
  p: readonly number[],
  color: string,
  width: number,
): void {
  if (p.length < 2) return;
  setPen(ctx, color, width);
  if (p.length === 2) {
    ctx.beginPath();
    ctx.arc(p[0]!, p[1]!, width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const n = p.length / 2;
  ctx.beginPath();
  ctx.moveTo(p[0]!, p[1]!);
  ctx.lineTo((p[0]! + p[2]!) / 2, (p[1]! + p[3]!) / 2);
  for (let i = 1; i < n - 1; i++) {
    const x = p[2 * i]!;
    const y = p[2 * i + 1]!;
    ctx.quadraticCurveTo(x, y, (x + p[2 * i + 2]!) / 2, (y + p[2 * i + 3]!) / 2);
  }
  ctx.lineTo(p[2 * n - 2]!, p[2 * n - 1]!);
  ctx.stroke();
}

/**
 * One piece of a stroke while it is being drawn, matching what drawPolyline
 * paints for the whole stroke: from the midpoint before `ctrl` to the
 * midpoint after it, curving through `ctrl`. Pass `ctrl` = null for a
 * straight piece (the first and last piece of a stroke).
 */
export function drawStrokePiece(
  ctx: CanvasRenderingContext2D,
  from: readonly [number, number],
  ctrl: readonly [number, number] | null,
  to: readonly [number, number],
  color: string,
  width: number,
): void {
  setPen(ctx, color, width);
  ctx.beginPath();
  ctx.moveTo(from[0], from[1]);
  if (ctrl) ctx.quadraticCurveTo(ctrl[0], ctrl[1], to[0], to[1]);
  else ctx.lineTo(to[0], to[1]);
  ctx.stroke();
}

function setPen(ctx: CanvasRenderingContext2D, color: string, width: number): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
}

/**
 * Bucket fill from (x, y), in units from the canvas's top-left corner (not
 * world units: renderOp converts). An iterative 4-way fill over a Uint32 view of the
 * pixels: one array read per pixel, no recursion depth limit. The tolerance
 * swallows the soft antialiased edge of brush strokes, which would otherwise
 * leave a pale halo inside every outline.
 */
export function floodFill(
  ctx: CanvasRenderingContext2D,
  unitX: number,
  unitY: number,
  hex: string,
): void {
  // Pixel data is in backing-store pixels, not board units.
  const x = Math.min(ctx.canvas.width - 1, Math.floor(unitX * RES));
  const y = Math.min(ctx.canvas.height - 1, Math.floor(unitY * RES));
  const { width: w, height: h } = ctx.canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const px = new Uint32Array(img.data.buffer);
  const target = px[y * w + x];
  if (target === undefined) return;
  const fill = hexToPixel(hex);
  if (similar(target, fill)) return;

  const seen = new Uint8Array(w * h);
  /** Pixels next to the filled area that did not match: the stroke edges. */
  let edge: number[] = [];
  const stack = [y * w + x];
  while (stack.length > 0) {
    const i = stack.pop()!;
    if (seen[i]) continue;
    if (!similar(px[i]!, target)) {
      edge.push(i);
      continue;
    }
    seen[i] = 1;
    px[i] = fill;
    forNeighbors(i, w, h, (j) => stack.push(j));
  }
  for (let pass = 0; pass < EDGE_PASSES && edge.length > 0; pass++) {
    const next: number[] = [];
    for (const i of edge) {
      if (seen[i] || !isEdge(px[i]!, target, fill)) continue;
      seen[i] = 1;
      px[i] = fill;
      forNeighbors(i, w, h, (j) => {
        if (!seen[j]) next.push(j);
      });
    }
    edge = next;
  }
  ctx.putImageData(img, 0, 0);
}

/** ImageData is RGBA bytes; read as little-endian Uint32 that is 0xAABBGGRR. */
function hexToPixel(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

function forNeighbors(i: number, w: number, h: number, fn: (j: number) => void): void {
  const cx = i % w;
  if (cx > 0) fn(i - 1);
  if (cx < w - 1) fn(i + 1);
  if (i >= w) fn(i - w);
  if (i < w * (h - 1)) fn(i + w);
}

function isEdge(px: number, paper: number, fill: number): boolean {
  if (similar(px, paper, EDGE_MAX)) return true;
  for (let shift = 0; shift < 24; shift += 8) {
    const v = (px >>> shift) & 255;
    const a = (paper >>> shift) & 255;
    const b = (fill >>> shift) & 255;
    if (v < Math.min(a, b) - FILL_TOLERANCE || v > Math.max(a, b) + FILL_TOLERANCE) return false;
  }
  return true;
}

function similar(a: number, b: number, tolerance = FILL_TOLERANCE): boolean {
  for (let shift = 0; shift < 24; shift += 8) {
    if (Math.abs(((a >>> shift) & 255) - ((b >>> shift) & 255)) > tolerance) return false;
  }
  return true;
}
