import { describe, expect, it } from "vitest";
import { DIFFICULTY_LEVELS, wordDifficulty } from "../../src/shared/difficulty";
import { createGame, join, startGame, updateSettings } from "../../src/shared/game";
import { clientMessageSchema } from "../../src/shared/protocol";
import { buildWordPool, PACKS, PACK_IDS } from "../../src/shared/words";

const avatar = { color: 0, eyes: 0, mouth: 0, extra: 0 };

describe("word difficulty", () => {
  it.each([
    ["cat", "general", "easy"],
    ["watermelon", "food", "easy"],
    ["ice cream", "food", "easy"],
    ["airport", "places", "medium"],
    ["alarm clock", "objects", "medium"],
    ["bow and arrow", "general", "hard"],
    ["walking the dog", "actions", "hard"],
    ["dew", "nature", "hard"],
  ])("%s (%s) is %s", (word, pack, level) => {
    expect(wordDifficulty(word, pack)).toBe(level);
  });

  it("has plenty of words at every level", () => {
    for (const level of DIFFICULTY_LEVELS) {
      const n = PACK_IDS.flatMap((id) =>
        PACKS[id].words.filter((w) => wordDifficulty(w, id) === level),
      ).length;
      expect(n, level).toBeGreaterThanOrEqual(100);
    }
  });

  it("lets a default room (General only) start at any difficulty", () => {
    for (const level of DIFFICULTY_LEVELS) {
      const pool = buildWordPool({
        packs: ["general"],
        customWords: [],
        customOnly: false,
        difficulty: level,
      });
      expect(pool.length, level).toBeGreaterThanOrEqual(10);
    }
  });

  it("filters pack words but always keeps the host's custom words", () => {
    const pool = buildWordPool({
      packs: ["general"],
      customWords: ["our dog Bruno"],
      customOnly: false,
      difficulty: "easy",
    });
    expect(pool).toContain("our dog Bruno");
    expect(pool).toContain("apple");
    expect(pool).not.toContain("bow and arrow");
  });

  it("offers only words of the chosen difficulty", () => {
    const s = createGame("ABC123", 0);
    let n = 0;
    const ids = ["A", "B"].map(
      (name) =>
        join(s, { token: `token-${name}-xxxxxxxxxxxx`, name, avatar }, 0, () => `p${++n}`).playerId,
    );
    updateSettings(s, ids[0]!, { difficulty: "hard", packs: ["general", "actions"] });
    for (let i = 0; i < 20; i++) {
      s.phase = "lobby";
      startGame(s, ids[0]!, 0, Math.random);
      for (const w of s.wordChoices) {
        const pack = PACKS.general.words.includes(w) ? "general" : "actions";
        expect(wordDifficulty(w, pack), w).toBe("hard");
      }
    }
  });

  it("rejects an unknown difficulty", () => {
    const msg = { t: "settings", patch: { difficulty: "extreme" } };
    expect(clientMessageSchema.safeParse(msg).success).toBe(false);
  });
});
