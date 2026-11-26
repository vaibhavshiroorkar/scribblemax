// Camera math: which part of the world a board viewport shows. Pure
// functions, so the drawer's screen and every follower agree on the same
// view whatever their screen size.
//
// The canvas element holds the whole world. At zoom z it is drawn 2z times
// the viewport's width, so the viewport shows CANVAS_WIDTH / z world units
// across, and the scroll position picks which part.
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  MAX_ZOOM,
  MIN_ZOOM,
  WORLD,
  type Camera,
} from "../shared/protocol";

export type Point = [number, number];

/** The board, whole and centred: how every turn starts. */
export const DEFAULT_CAMERA: Camera = { z: 1, x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };

/** CSS pixels per world unit in a viewport `vw` pixels wide. */
export function unitPx(z: number, vw: number): number {
  return (vw * z) / CANVAS_WIDTH;
}

/** Keep the zoom in range and the view inside the world. */
export function clampCamera(c: Camera): Camera {
  const z = clamp(c.z, MIN_ZOOM, MAX_ZOOM);
  const hw = CANVAS_WIDTH / (2 * z);
  const hh = CANVAS_HEIGHT / (2 * z);
  return {
    z,
    x: clamp(c.x, WORLD.x0 + hw, WORLD.x0 + WORLD.w - hw),
    y: clamp(c.y, WORLD.y0 + hh, WORLD.y0 + WORLD.h - hh),
  };
}

/** The scroll position that puts the camera's centre in the middle of the viewport. */
export function scrollFor(c: Camera, vw: number, vh: number): Point {
  const s = unitPx(c.z, vw);
  return [(c.x - WORLD.x0) * s - vw / 2, (c.y - WORLD.y0) * s - vh / 2];
}

/** The camera a viewport shows at this scroll position and zoom. */
export function cameraAt(scroll: Point, z: number, vw: number, vh: number): Camera {
  const s = unitPx(z, vw);
  return { z, x: WORLD.x0 + (scroll[0] + vw / 2) / s, y: WORLD.y0 + (scroll[1] + vh / 2) / s };
}

/** The world point under `screen` (viewport-relative CSS pixels). */
export function worldAt(c: Camera, screen: Point, vw: number, vh: number): Point {
  const s = unitPx(c.z, vw);
  return [c.x + (screen[0] - vw / 2) / s, c.y + (screen[1] - vh / 2) / s];
}

/**
 * Zoom to `z` keeping the world point `anchor` under `screen`. With the
 * anchor taken from the same screen point, this zooms around the cursor;
 * with a fixed anchor and a moving screen point, it also pans (a pinch).
 */
export function zoomAround(
  z: number,
  anchor: Point,
  screen: Point,
  vw: number,
  vh: number,
): Camera {
  const zz = clamp(z, MIN_ZOOM, MAX_ZOOM);
  const s = unitPx(zz, vw);
  return clampCamera({
    z: zz,
    x: anchor[0] - (screen[0] - vw / 2) / s,
    y: anchor[1] - (screen[1] - vh / 2) / s,
  });
}

/** Short numbers for the wire: two decimals of zoom, a tenth of a unit of position. */
export function roundCamera(c: Camera): Camera {
  return clampCamera({
    z: Math.round(c.z * 100) / 100,
    x: Math.round(c.x * 10) / 10,
    y: Math.round(c.y * 10) / 10,
  });
}

export function sameCamera(a: Camera, b: Camera): boolean {
  return a.z === b.z && a.x === b.x && a.y === b.y;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
