import { describe, expect, it } from "vitest";
import { AVATAR_PARTS, randomAvatar, upgradeAvatar } from "../../src/shared/avatar";
import { createGame, join, upgradeState } from "../../src/shared/game";
import { clientMessageSchema } from "../../src/shared/protocol";

describe("avatars", () => {
  it("maps old fixed faces onto eyes and mouth", () => {
    expect(upgradeAvatar({ color: 3, face: 2 })).toEqual({ color: 3, eyes: 2, mouth: 0, extra: 0 });
    expect(upgradeAvatar({ color: 0, face: 5 })).toEqual({ color: 0, eyes: 0, mouth: 4, extra: 0 });
  });

  it("falls back to the first choice for out-of-range or missing parts", () => {
    expect(upgradeAvatar({ color: 99, eyes: -1, mouth: 1.5 })).toEqual({
      color: 0,
      eyes: 0,
      mouth: 0,
      extra: 0,
    });
  });

  it("keeps random avatars in range", () => {
    for (let i = 0; i < 200; i++) {
      const a = randomAvatar();
      for (const part of Object.keys(AVATAR_PARTS) as (keyof typeof AVATAR_PARTS)[]) {
        expect(a[part]).toBeGreaterThanOrEqual(0);
        expect(a[part]).toBeLessThan(AVATAR_PARTS[part]);
      }
    }
  });

  const join_ = (avatar: unknown) =>
    clientMessageSchema.safeParse({ t: "join", token: "x".repeat(20), name: "Ana", avatar });

  it("accepts the new shape and the old one, always yielding the new shape", () => {
    const fresh = join_({ color: 1, eyes: 7, mouth: 6, extra: 7 });
    expect(fresh.success && fresh.data.t === "join" && fresh.data.avatar).toEqual({
      color: 1,
      eyes: 7,
      mouth: 6,
      extra: 7,
    });
    const legacy = join_({ color: 1, face: 3 });
    expect(legacy.success && legacy.data.t === "join" && legacy.data.avatar).toEqual({
      color: 1,
      eyes: 3,
      mouth: 2,
      extra: 0,
    });
  });

  it("rejects out-of-range parts in a join", () => {
    expect(join_({ color: 1, eyes: 99, mouth: 0, extra: 0 }).success).toBe(false);
    expect(join_({ color: "red", eyes: 0, mouth: 0, extra: 0 }).success).toBe(false);
  });

  it("upgrades avatars of players in a room saved by version 0.1", () => {
    const s = createGame("ABC123", 0);
    join(
      s,
      { token: "t".repeat(20), name: "Old", avatar: { color: 2, eyes: 0, mouth: 0, extra: 0 } },
      0,
      () => "p1",
    );
    (s.players[0] as unknown as { avatar: unknown }).avatar = { color: 2, face: 1 };
    expect(upgradeState(s).players[0]!.avatar).toEqual({ color: 2, eyes: 0, mouth: 1, extra: 0 });
  });
});
