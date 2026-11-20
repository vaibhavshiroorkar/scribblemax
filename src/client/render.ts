// Paints drawing ops onto a 2D canvas. Every client replays the same ops in
// the same order, so every screen shows the same picture.
import type { DrawOp } from "../shared/protocol";

export const PAPER = "#ffffff";

/**
 * Backing-store pixels per drawing unit. The board is 800x640 units on every
 * device; at 1.5x the canvas holds 1200x960 pixels, enough for a 3x phone
 * screen showing the board about 370 CSS pixels wide, without blur. Higher
 * would slow the bucket fill, which reads every pixel.
 */
export const RES = 1.5;

/** All drawing code works in board units; this maps them onto the pixels. */
export function setBoardUnits(ctx: CanvasRenderingContext2D): void {
  ctx.setTransform(RES, 0, 0, RES, 0, 0);
}

/** How far (per RGB channel, 0-255) a pixel may differ and still be filled. */
const FILL_TOLERANCE = 40;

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
  for (const op of ops) renderOp(ctx, op);
}

export function renderOp(ctx: CanvasRenderingContext2D, op: DrawOp): void {
  if (op.k === "line") drawPolyline(ctx, op.p, op.c, op.w);
  else if (op.k === "fill") floodFill(ctx, op.x, op.y, op.c);
  // undo and clear never reach here: applyOps resolves them into the history.
}

/** A 2-number point list is a dot (a click without moving). */
export function drawPolyline(
  ctx: CanvasRenderingContext2D,
  p: readonly number[],
  color: string,
  width: number,
): void {
  if (p.length < 2) return;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (p.length === 2) {
    ctx.beginPath();
    ctx.arc(p[0]!, p[1]!, width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(p[0]!, p[1]!);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i]!, p[i + 1]!);
  ctx.stroke();
}

/**
 * Bucket fill from (x, y). An iterative 4-way fill over a Uint32 view of the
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
  const stack = [y * w + x];
  while (stack.length > 0) {
    const i = stack.pop()!;
    if (seen[i] || !similar(px[i]!, target)) continue;
    seen[i] = 1;
    px[i] = fill;
    const cx = i % w;
    if (cx > 0) stack.push(i - 1);
    if (cx < w - 1) stack.push(i + 1);
    if (i >= w) stack.push(i - w);
    if (i < w * (h - 1)) stack.push(i + w);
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

function similar(a: number, b: number): boolean {
  for (let shift = 0; shift < 24; shift += 8) {
    if (Math.abs(((a >>> shift) & 255) - ((b >>> shift) & 255)) > FILL_TOLERANCE) return false;
  }
  return true;
}
