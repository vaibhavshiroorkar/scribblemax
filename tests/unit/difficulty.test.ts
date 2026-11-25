import { describe, expect, it } from "vitest";
import { DIFFICULTY_LEVELS, wordDifficulty } from "../../src/shared/difficulty";
import { createGame, join, startGame, updateSettings } from "../../src/shared/game";
import { clientMessageSchema } from "../../src/shared/protocol";
import { buildWordPool, offeredDifficulty, PACKS, PACK_IDS } from "../../src/shared/words";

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

  it("supports multiple difficulties selection (e.g. easy + medium)", () => {
    const pool = buildWordPool({
      packs: ["general", "actions"],
      customWords: [],
      customOnly: false,
      difficulties: ["easy", "medium"],
    });
    expect(pool.length).toBeGreaterThan(50);
    for (const w of pool) {
      const pack = PACKS.general.words.includes(w) ? "general" : "actions";
      const diff = wordDifficulty(w, pack);
      expect(["easy", "medium"]).toContain(diff);
      expect(diff).not.toBe("hard");
    }
  });

  it("offers only words from selected difficulties in a game", () => {
    const s = createGame("DEF456", 0);
    let n = 0;
    const ids = ["A", "B"].map(
      (name) =>
        join(s, { token: `token-${name}-xxxxxxxxxxxx`, name, avatar }, 0, () => `p${++n}`).playerId,
    );
    updateSettings(s, ids[0]!, { difficulties: ["easy", "medium"], packs: ["general", "actions"] });
    for (let i = 0; i < 20; i++) {
      s.phase = "lobby";
      startGame(s, ids[0]!, 0, Math.random);
      for (const w of s.wordChoices) {
        const pack = PACKS.general.words.includes(w) ? "general" : "actions";
        expect(["easy", "medium"]).toContain(wordDifficulty(w, pack));
        expect(wordDifficulty(w, pack)).not.toBe("hard");
      }
    }
  });

  it("validates difficulties array in protocol schema", () => {
    expect(
      clientMessageSchema.safeParse({ t: "settings", patch: { difficulties: ["easy", "hard"] } })
        .success,
    ).toBe(true);
    expect(
      clientMessageSchema.safeParse({ t: "settings", patch: { difficulties: [] } }).success,
    ).toBe(false);
    expect(
      clientMessageSchema.safeParse({ t: "settings", patch: { difficulties: ["superhard"] } })
        .success,
    ).toBe(false);
  });

  it("rates an offered word by the pack it came from", () => {
    const all = ["easy", "medium", "hard"] as const;
    for (const id of ["actions", "places", "animals"] as const) {
      for (const w of PACKS[id].words) {
        expect(offeredDifficulty(w, { packs: [id], customOnly: false, difficulties: all })).toBe(
          wordDifficulty(w, id),
        );
      }
    }
    // A custom word is in no pack.
    expect(
      offeredDifficulty("zzz", { packs: ["actions"], customOnly: false, difficulties: all }),
    ).toBe("easy");
  });

  it("gives a word shared by two packs the rating that let it in", () => {
    const shared = PACKS.general.words.find((w) =>
      PACK_IDS.some(
        (id) =>
          PACKS[id].words.includes(w) && wordDifficulty(w, id) !== wordDifficulty(w, "general"),
      ),
    )!;
    const other = PACK_IDS.find(
      (id) =>
        PACKS[id].words.includes(shared) &&
        wordDifficulty(shared, id) !== wordDifficulty(shared, "general"),
    )!;
    const level = wordDifficulty(shared, other);
    expect(
      offeredDifficulty(shared, {
        packs: ["general", other],
        customOnly: false,
        difficulties: [level],
      }),
    ).toBe(level);
  });

  it("ensures no Hindi words are in any word pack", () => {
    const indianTerms = new Set([
      "saree",
      "kurta",
      "samosa",
      "biryani",
      "curry",
      "dosa",
      "jalebi",
      "naan",
      "pani puri",
      "paratha",
      "roti",
      "vada pav",
      "idli",
      "chai",
      "tabla",
      "dhol",
      "diya",
      "rakhi",
      "rangoli",
      "kabaddi",
    ]);
    for (const id of PACK_IDS) {
      for (const w of PACKS[id].words) {
        expect(indianTerms.has(w.toLowerCase()), `${id} contains ${w}`).toBe(false);
      }
    }
  });
});
