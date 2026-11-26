import { describe, expect, it } from "vitest";
import {
  cameraAt,
  clampCamera,
  DEFAULT_CAMERA,
  roundCamera,
  scrollFor,
  worldAt,
  zoomAround,
} from "../../src/client/camera";
import { cameraSchema, WORLD } from "../../src/shared/protocol";

// A phone-sized and a desktop-sized viewport, both 5:4 like the board.
const PHONE = [360, 288] as const;
const DESKTOP = [1000, 800] as const;

describe("camera", () => {
  it("at 100% shows exactly the old board, on any screen", () => {
    for (const [vw, vh] of [PHONE, DESKTOP]) {
      expect(worldAt(DEFAULT_CAMERA, [0, 0], vw, vh)).toEqual([0, 0]);
      expect(worldAt(DEFAULT_CAMERA, [vw, vh], vw, vh)).toEqual([800, 640]);
    }
  });

  it("at 50% shows the whole world", () => {
    const c = clampCamera({ z: 0.5, x: 0, y: 0 });
    const [vw, vh] = DESKTOP;
    expect(worldAt(c, [0, 0], vw, vh)).toEqual([WORLD.x0, WORLD.y0]);
    expect(worldAt(c, [vw, vh], vw, vh)).toEqual([WORLD.x0 + WORLD.w, WORLD.y0 + WORLD.h]);
    expect(scrollFor(c, vw, vh)).toEqual([0, 0]);
  });

  it("scroll and camera convert both ways", () => {
    const c = { z: 2, x: 123, y: 456 };
    const [vw, vh] = PHONE;
    const back = cameraAt(scrollFor(c, vw, vh), c.z, vw, vh);
    expect(back.x).toBeCloseTo(123);
    expect(back.y).toBeCloseTo(456);
  });

  it("the drawer's view shows the same world area on a follower's smaller screen", () => {
    const drawer = clampCamera({ z: 1.5, x: 900, y: -100 });
    const corner = worldAt(drawer, [DESKTOP[0], 0], ...DESKTOP);
    const onPhone = worldAt(drawer, [PHONE[0], 0], ...PHONE);
    expect(onPhone[0]).toBeCloseTo(corner[0]);
    expect(onPhone[1]).toBeCloseTo(corner[1]);
  });

  it("zooming around a point keeps that point under the cursor", () => {
    const [vw, vh] = DESKTOP;
    const cursor: [number, number] = [700, 200];
    const anchor = worldAt(DEFAULT_CAMERA, cursor, vw, vh);
    const zoomed = zoomAround(2, anchor, cursor, vw, vh);
    const after = worldAt(zoomed, cursor, vw, vh);
    expect(after[0]).toBeCloseTo(anchor[0]);
    expect(after[1]).toBeCloseTo(anchor[1]);
  });

  it("never lets the view leave the world", () => {
    const c = clampCamera({ z: 1, x: 5000, y: -5000 });
    expect(worldAt(c, [DESKTOP[0], 0], ...DESKTOP)).toEqual([WORLD.x0 + WORLD.w, WORLD.y0]);
  });

  it("rounded cameras pass the server's check", () => {
    const c = roundCamera(zoomAround(0.5123, [1199.99, 959.99], [0, 0], ...PHONE));
    expect(cameraSchema.safeParse(c).success).toBe(true);
  });
});
