import { beforeEach, describe, expect, it } from "vitest";
import {
  CHOOSE_SECONDS,
  EMPTY_ROOM_TTL_MS,
  GameError,
  AWAY_NOTICE_MS,
  DRAWER_GRACE_MS,
  HOST_GRACE_MS,
  SEAT_KEEP_MS,
  SHORT_HANDED_GRACE_MS,
  TURN_END_SECONDS,
  chat,
  chooseWord,
  createGame,
  disconnect,
  drawerPoints,
  guesserPoints,
  orderBonus,
  hintMask,
  hintSchedule,
  isCloseGuess,
  isCorrectGuess,
  join,
  kick,
  setVoice,
  leave,
  knowerIds,
  nextDeadline,
  playAgain,
  startGame,
  tick,
  updateSettings,
  upgradeState,
  viewFor,
  type GameState,
} from "../../src/shared/game";
import { offeredDifficulty } from "../../src/shared/words";

const T0 = 1_000_000;
const rng0 = () => 0; // always picks the first option
const avatar = { color: 0, eyes: 0, mouth: 0, extra: 0 };

function setup(names = ["Ana", "Ben", "Cy"]) {
  const s = createGame("ABC123", T0);
  let n = 0;
  const ids = names.map(
    (name) =>
      join(s, { token: `token-${name}-xxxxxxxxxx`, name, avatar }, T0, () => `p${++n}`).playerId,
  );
  return { s, ids };
}

/** Start a game and have the first drawer pick a word. */
function startDrawing(s: GameState, host: string) {
  startGame(s, host, T0, rng0);
  chooseWord(s, s.drawerId!, 0, T0);
  return s.word!;
}

describe("joining", () => {
  it("makes the first player host and seats players in order", () => {
    const { s, ids } = setup();
    expect(s.hostId).toBe(ids[0]);
    expect(s.players.map((p) => p.name)).toEqual(["Ana", "Ben", "Cy"]);
  });

  it("gives a reconnecting token its old seat and score", () => {
    const { s, ids } = setup();
    s.players[1]!.score = 120;
    disconnect(s, ids[1]!, T0);
    const again = join(
      s,
      { token: "token-Ben-xxxxxxxxxx", name: "Ben", avatar },
      T0 + 5,
      () => "new",
    );
    expect(again.playerId).toBe(ids[1]);
    expect(s.players).toHaveLength(3);
    expect(s.players[1]!.score).toBe(120);
  });

  it("refuses players beyond maxPlayers", () => {
    const { s, ids } = setup(["A", "B"]);
    updateSettings(s, ids[0]!, { maxPlayers: 2 });
    expect(() =>
      join(s, { token: "token-C-xxxxxxxxxxxx", name: "C", avatar }, T0, () => "p9"),
    ).toThrow(GameError);
  });

  it("keeps the host role through a short absence", () => {
    const { s, ids } = setup();
    disconnect(s, ids[0]!, T0);
    tick(s, T0 + HOST_GRACE_MS - 1, rng0);
    expect(s.hostId).toBe(ids[0]);
    join(s, { token: "token-Ana-xxxxxxxxxx", name: "Ana", avatar }, T0 + 5_000, () => "x");
    tick(s, T0 + HOST_GRACE_MS, rng0);
    expect(s.hostId).toBe(ids[0]);
  });

  it("passes the host role on when the host stays away", () => {
    const { s, ids } = setup();
    disconnect(s, ids[0]!, T0);
    expect(nextDeadline(s)).toBe(T0 + AWAY_NOTICE_MS); // first: "Ana stepped away."
    tick(s, T0 + AWAY_NOTICE_MS, rng0);
    expect(nextDeadline(s)).toBe(T0 + HOST_GRACE_MS); // then: the host hand-over
    tick(s, T0 + HOST_GRACE_MS, rng0);
    expect(s.hostId).toBe(ids[1]);
  });
});

describe("settings and start", () => {
  it("only lets the host change settings", () => {
    const { s, ids } = setup();
    expect(() => updateSettings(s, ids[1]!, { rounds: 5 })).toThrow("Only the host");
    updateSettings(s, ids[0]!, { rounds: 5 });
    expect(s.settings.rounds).toBe(5);
  });

  it("never lowers maxPlayers below the players already seated", () => {
    const { s, ids } = setup();
    updateSettings(s, ids[0]!, { maxPlayers: 2 });
    expect(s.settings.maxPlayers).toBe(3);
  });

  it("needs two connected players", () => {
    const { s, ids } = setup(["Solo"]);
    expect(() => startGame(s, ids[0]!, T0, rng0)).toThrow("at least 2");
  });

  it("refuses to start with too few words and says why", () => {
    const { s, ids } = setup();
    updateSettings(s, ids[0]!, { customOnly: true, customWordsText: "cat, dog" });
    expect(() => startGame(s, ids[0]!, T0, rng0)).toThrow(/Only 2 words/);
  });

  it("plays custom words only when customOnly is set", () => {
    const { s, ids } = setup();
    const custom = Array.from({ length: 10 }, (_, i) => `custom${i}`).join(",");
    updateSettings(s, ids[0]!, { customOnly: true, customWordsText: custom });
    startGame(s, ids[0]!, T0, Math.random);
    for (const w of s.wordChoices) expect(w).toMatch(/^custom\d$/);
  });

  it("starts round 1 with the first player choosing from 3 words", () => {
    const { s, ids } = setup();
    const fx = startGame(s, ids[0]!, T0, rng0);
    expect(s.phase).toBe("choosing");
    expect(s.round).toBe(1);
    expect(s.drawerId).toBe(ids[0]);
    expect(s.wordChoices).toHaveLength(3);
    expect(fx.clearCanvas).toBe(true);
  });
});

describe("a turn", () => {
  let s: GameState;
  let ids: string[];
  let word: string;
  beforeEach(() => {
    ({ s, ids } = setup());
    word = startDrawing(s, ids[0]!);
  });

  it("only the drawer may choose", () => {
    const { s: s2, ids: ids2 } = setup();
    startGame(s2, ids2[0]!, T0, rng0);
    expect(() => chooseWord(s2, ids2[1]!, 0, T0)).toThrow("Only the drawer");
  });

  it("hides the word from guessers but shows it to the drawer", () => {
    expect(viewFor(s, ids[0]!, T0).word).toBe(word);
    const guesserView = viewFor(s, ids[1]!, T0);
    expect(guesserView.word).toBeNull();
    expect(guesserView.hint).toBe(hintMask(word, []));
    expect(JSON.stringify(guesserView)).not.toContain(`"${word}"`);
  });

  it("scores a correct guess and announces it without revealing the word", () => {
    const fx = chat(s, ids[1]!, word.toUpperCase(), T0);
    // An instant guess on this word, plus the first-guess bonus.
    const diff = offeredDifficulty(word, s.settings);
    expect(s.players[1]!.score).toBe(guesserPoints(0, 1000, 1, diff) + 50);
    expect(fx.chat).toHaveLength(1);
    expect(fx.chat[0]!.line.kind).toBe("correct");
    expect(fx.chat[0]!.line.text).not.toContain(word);
  });

  it("sends chat from a player who knows the word only to other knowers", () => {
    chat(s, ids[1]!, word, T0);
    const fx = chat(s, ids[1]!, "so easy", T0);
    expect(fx.chat[0]!.to).toBe("knowers");
    expect(knowerIds(s)).toEqual(new Set([ids[0], ids[1]]));
  });

  it("ends early when everyone guessed, and pays the drawer", () => {
    chat(s, ids[1]!, word, T0);
    chat(s, ids[2]!, word, T0 + 40_000);
    expect(s.phase).toBe("turnEnd");
    expect(s.turnEndReason).toBe("allGuessed");
    const first = s.turnPoints![ids[1]!]!;
    const second = s.turnPoints![ids[2]!]!;
    expect(first).toBeGreaterThan(second);
    expect(s.turnPoints![ids[0]!]).toBe(drawerPoints([first, second], 2));
    expect(viewFor(s, ids[2]!, T0).word).toBe(word);
  });

  it("ends on time, then moves to the next drawer", () => {
    const end = s.phaseEndsAt!;
    tick(s, end, rng0);
    expect(s.phase).toBe("turnEnd");
    expect(s.turnEndReason).toBe("time");
    tick(s, end + TURN_END_SECONDS * 1000, rng0);
    expect(s.phase).toBe("choosing");
    expect(s.drawerId).toBe(ids[1]);
  });

  it("lets a drawer who steps away come back and keep drawing", () => {
    disconnect(s, ids[0]!, T0);
    expect(s.phase).toBe("drawing");
    join(s, { token: "token-Ana-xxxxxxxxxx", name: "Ana", avatar }, T0 + 10_000, () => "x");
    tick(s, T0 + DRAWER_GRACE_MS, rng0);
    expect(s.phase).toBe("drawing");
  });

  it("ends the turn when the drawer stays away", () => {
    disconnect(s, ids[0]!, T0);
    tick(s, T0 + DRAWER_GRACE_MS, rng0);
    expect(s.phase).toBe("turnEnd");
    expect(s.turnEndReason).toBe("drawerLeft");
  });

  it("skips an away player's turn, and they draw again once back", () => {
    disconnect(s, ids[1]!, T0);
    tick(s, s.phaseEndsAt!, rng0); // Ana's turn ends on time
    tick(s, s.phaseEndsAt!, rng0); // results screen ends
    expect(s.drawerId).toBe(ids[2]); // Ben, away, is skipped
  });

  it("reveals letters over time but never the whole word", () => {
    for (const t of [...s.hintTimes]) tick(s, t, Math.random);
    const hidden = [...hintMask(word, s.revealed)].filter((c) => c === "_").length;
    expect(hidden).toBeGreaterThanOrEqual(1);
  });
});

describe("timeouts", () => {
  it("auto-picks a word when the drawer does not choose in time", () => {
    const { s, ids } = setup();
    startGame(s, ids[0]!, T0, rng0);
    tick(s, T0 + CHOOSE_SECONDS * 1000, rng0);
    expect(s.phase).toBe("drawing");
    expect(s.word).not.toBeNull();
  });

  it("keeps an away player's seat and score for a long time", () => {
    const { s, ids } = setup();
    s.players[2]!.score = 500;
    disconnect(s, ids[2]!, T0);
    tick(s, T0 + SEAT_KEEP_MS - 1, rng0);
    expect(s.players.find((p) => p.id === ids[2])?.score).toBe(500);
    tick(s, T0 + SEAT_KEEP_MS, rng0);
    expect(s.players.map((p) => p.id)).not.toContain(ids[2]);
  });

  it("says nothing in chat for a quick refresh", () => {
    const { s, ids } = setup();
    const away = disconnect(s, ids[1]!, T0);
    expect(away.chat).toEqual([]);
    const back = join(
      s,
      { token: "token-Ben-xxxxxxxxxx", name: "Ben", avatar },
      T0 + 2_000,
      () => "x",
    );
    expect(back.fx.chat).toEqual([]);
  });

  it("announces a player away for a few seconds, and their return", () => {
    const { s, ids } = setup();
    disconnect(s, ids[1]!, T0);
    expect(nextDeadline(s)).toBe(T0 + AWAY_NOTICE_MS);
    const later = tick(s, T0 + AWAY_NOTICE_MS, rng0);
    expect(later.fx.chat.map((c) => c.line.text)).toEqual(["Ben stepped away."]);
    expect(tick(s, T0 + AWAY_NOTICE_MS + 1, rng0).fx.chat).toEqual([]); // only once
    const back = join(
      s,
      { token: "token-Ben-xxxxxxxxxx", name: "Ben", avatar },
      T0 + 9_000,
      () => "x",
    );
    expect(back.fx.chat.map((c) => c.line.text)).toEqual(["Ben is back."]);
  });

  it("gives the host role back when the room's owner returns", () => {
    const { s, ids } = setup();
    disconnect(s, ids[0]!, T0);
    tick(s, T0 + HOST_GRACE_MS, rng0);
    expect(s.hostId).toBe(ids[1]);
    const back = join(
      s,
      { token: "token-Ana-xxxxxxxxxx", name: "Ana", avatar },
      T0 + 60_000,
      () => "x",
    );
    expect(s.hostId).toBe(ids[0]);
    expect(back.fx.chat.map((c) => c.line.text)).toContain("Ana is the host again.");
  });

  it("moves ownership on when the owner leaves on purpose", () => {
    const { s, ids } = setup();
    leave(s, ids[0]!, T0, rng0);
    expect(s.hostId).toBe(ids[1]);
    expect(s.ownerId).toBe(ids[1]);
  });

  it("flags an empty room for deletion after the TTL", () => {
    const { s, ids } = setup(["A", "B"]);
    for (const id of ids) disconnect(s, id, T0);
    expect(tick(s, T0 + EMPTY_ROOM_TTL_MS - 1, rng0).expired).toBe(false);
    expect(tick(s, T0 + EMPTY_ROOM_TTL_MS, rng0).expired).toBe(true);
  });
});

describe("full game", () => {
  it("runs every turn of every round, then returns to the lobby on play again", () => {
    const { s, ids } = setup();
    updateSettings(s, ids[0]!, { rounds: 2 });
    startGame(s, ids[0]!, T0, rng0);
    const drawers: string[] = [];
    while (s.phase !== "gameOver") {
      if (s.phase === "choosing") drawers.push(s.drawerId!);
      tick(s, s.phaseEndsAt!, rng0);
    }
    expect(drawers).toEqual([...ids, ...ids]);
    playAgain(s, ids[0]!);
    expect(s.phase).toBe("lobby");
    expect(s.players.every((p) => p.score === 0)).toBe(true);
  });

  it("ends the game only when too few players stay connected for a while", () => {
    const { s, ids } = setup(["A", "B"]);
    startGame(s, ids[0]!, T0, rng0);
    disconnect(s, ids[1]!, T0);
    tick(s, T0 + SHORT_HANDED_GRACE_MS - 1, rng0);
    expect(s.phase).not.toBe("gameOver");
    tick(s, T0 + SHORT_HANDED_GRACE_MS, rng0);
    expect(s.phase).toBe("gameOver");
  });

  it("lets any player take the room back to the lobby after a game", () => {
    const { s, ids } = setup();
    startGame(s, ids[0]!, T0, rng0);
    while (s.phase !== "gameOver") tick(s, s.phaseEndsAt!, rng0);
    playAgain(s, ids[2]!);
    expect(s.phase).toBe("lobby");
  });

  it("lets the host kick a player", () => {
    const { s, ids } = setup();
    kick(s, ids[0]!, ids[2]!, T0, rng0);
    expect(s.players).toHaveLength(2);
    expect(() => kick(s, ids[1]!, ids[0]!, T0, rng0)).toThrow("Only the host");
  });
});

describe("guess matching", () => {
  it.each([
    ["Ice Cream", "ice cream"],
    ["ice-cream", "ice cream"],
    ["  ICE   cream ", "ice cream"],
    ["cafe", "café"],
  ])("%j matches %j", (guess, word) => {
    expect(isCorrectGuess(guess, word)).toBe(true);
  });

  it("spots guesses one letter off", () => {
    expect(isCloseGuess("pengiun", "penguin")).toBe(false); // a swap is two edits
    expect(isCloseGuess("penguim", "penguin")).toBe(true);
    expect(isCloseGuess("penguin", "penguin")).toBe(false);
    expect(isCloseGuess("ox", "ax")).toBe(false); // too short to hint
  });
});

describe("scoring and hints", () => {
  it("pays 300 for an instant guess and 50 at the buzzer", () => {
    expect(guesserPoints(0, 80_000, 80)).toBe(300);
    expect(guesserPoints(80_000, 80_000, 80)).toBe(50);
    expect(guesserPoints(40_000, 80_000, 80)).toBe(175);
  });

  it("pays more for harder words", () => {
    expect(guesserPoints(0, 80_000, 80, "medium")).toBe(375);
    expect(guesserPoints(0, 80_000, 80, "hard")).toBe(450);
    expect(guesserPoints(80_000, 80_000, 80, "hard")).toBe(75);
  });

  it("gives the first three guessers a bonus", () => {
    expect([0, 1, 2, 3].map(orderBonus)).toEqual([50, 25, 10, 0]);
  });

  it("pays the drawer the average guess across all guessers", () => {
    expect(drawerPoints([], 4)).toBe(0);
    expect(drawerPoints([300, 100], 4)).toBe(100);
    expect(drawerPoints([300, 300, 300, 300], 4)).toBe(300);
    expect(drawerPoints([200], 0)).toBe(0);
  });

  it("masks letters but keeps spaces and punctuation", () => {
    expect(hintMask("ice cream", [])).toBe("___ _____");
    expect(hintMask("ice cream", [0])).toBe("i__ _____");
  });

  it("gives short words fewer hints", () => {
    expect(hintSchedule("ox", 0, 80)).toHaveLength(0);
    expect(hintSchedule("cat", 0, 80)).toHaveLength(1);
    expect(hintSchedule("ice cream", 0, 80)).toEqual([20_000, 40_000, 60_000]);
  });
});

describe("lobby options", () => {
  it("offers as many word choices as the host sets, from 1 to 5", () => {
    for (const n of [1, 5]) {
      const { s, ids } = setup();
      updateSettings(s, ids[0]!, { wordChoices: n });
      startGame(s, ids[0]!, T0, Math.random);
      expect(s.wordChoices).toHaveLength(n);
      expect(new Set(s.wordChoices).size).toBe(n);
    }
  });

  it("accepts the fifth choice when there are five", () => {
    const { s, ids } = setup();
    updateSettings(s, ids[0]!, { wordChoices: 5 });
    startGame(s, ids[0]!, T0, rng0);
    chooseWord(s, ids[0]!, 4, T0);
    expect(s.word).toBe(s.usedWords[0]);
  });

  it("reveals at most the number of hints the host sets", () => {
    const { s, ids } = setup();
    updateSettings(s, ids[0]!, { hints: 1, customOnly: true, customWordsText: words("ice cream") });
    startDrawing(s, ids[0]!);
    expect(s.hintTimes).toHaveLength(1);
  });

  it("reveals nothing with hints set to 0", () => {
    const { s, ids } = setup();
    updateSettings(s, ids[0]!, { hints: 0 });
    startDrawing(s, ids[0]!);
    expect(s.hintTimes).toEqual([]);
  });

  it("hidden mode shows guessers no blanks or letter count, and no hints", () => {
    const { s, ids } = setup();
    updateSettings(s, ids[0]!, { wordMode: "hidden" });
    const word = startDrawing(s, ids[0]!);
    expect(s.hintTimes).toEqual([]);
    expect(viewFor(s, ids[1]!, T0).hint).toBeNull();
    expect(viewFor(s, ids[0]!, T0).word).toBe(word);
    chat(s, ids[1]!, word, T0);
    expect(viewFor(s, ids[1]!, T0).word).toBe(word);
  });

  it("shows every player the options", () => {
    const { s, ids } = setup();
    updateSettings(s, ids[0]!, { wordChoices: 4, hints: 2, wordMode: "hidden" });
    const st = viewFor(s, ids[1]!, T0).settings;
    expect([st.wordChoices, st.hints, st.wordMode]).toEqual([4, 2, "hidden"]);
  });
});

/** Ten custom words, the first being `w`, so a game can start and rng0 picks `w`. */
function words(w: string): string {
  return [w, ...Array.from({ length: 9 }, (_, i) => `${w} ${"abcdefghi"[i]}`)].join(",");
}

describe("stored state from an older version", () => {
  it("fills in settings added later, so old rooms still start", () => {
    const { s, ids } = setup();
    const old = JSON.parse(JSON.stringify(s)) as GameState;
    const legacy = old.settings as Partial<GameState["settings"]>;
    delete legacy.wordChoices;
    delete legacy.hints;
    delete legacy.wordMode;
    const upgraded = upgradeState(old);
    startGame(upgraded, ids[0]!, T0, rng0);
    expect(upgraded.wordChoices).toHaveLength(3);
    expect(upgraded.settings.wordMode).toBe("normal");
  });
});

describe("gap fixes", () => {
  it("numbers a second player with a name already taken", () => {
    const { s } = setup(["Ben"]);
    join(s, { token: "token-other-xxxxxxxxx", name: "ben", avatar }, T0, () => "p9");
    expect(s.players.map((p) => p.name)).toEqual(["Ben", "ben 2"]);
  });

  it("keeps a numbered name within the length limit", () => {
    const long = "A".repeat(20);
    const { s } = setup([long]);
    join(s, { token: "token-other-xxxxxxxxx", name: long, avatar }, T0, () => "p9");
    expect(s.players[1]!.name).toBe(`${"A".repeat(18)} 2`);
  });

  it("does not renumber a player who reconnects under their own name", () => {
    const { s, ids } = setup(["Ana", "Ben"]);
    disconnect(s, ids[1]!, T0);
    join(s, { token: "token-Ben-xxxxxxxxxx", name: "Ben", avatar }, T0, () => "x");
    expect(s.players[1]!.name).toBe("Ben");
  });

  it("frees the seat at once when a player leaves on purpose", () => {
    const { s, ids } = setup();
    const fx = leave(s, ids[2]!, T0, rng0);
    expect(s.players.map((p) => p.id)).not.toContain(ids[2]);
    expect(fx.chat[0]!.line.text).toBe("Cy left.");
  });

  it("passes the host role on at once when the host leaves on purpose", () => {
    const { s, ids } = setup();
    leave(s, ids[0]!, T0, rng0);
    expect(s.hostId).toBe(ids[1]);
  });
});

describe("voice chat state", () => {
  it("starts everyone out of voice and shows the state to all", () => {
    const { s, ids } = setup();
    expect(viewFor(s, ids[1]!, T0).players.map((p) => p.voice)).toEqual(["off", "off", "off"]);
    setVoice(s, ids[0]!, "on");
    setVoice(s, ids[1]!, "muted");
    expect(viewFor(s, ids[2]!, T0).players.map((p) => p.voice)).toEqual(["on", "muted", "off"]);
  });

  it("takes a player out of voice when their connection drops", () => {
    const { s, ids } = setup();
    setVoice(s, ids[1]!, "on");
    disconnect(s, ids[1]!, T0);
    expect(s.players[1]!.voice).toBe("off");
  });

  it("gives players from older saved rooms a voice state", () => {
    const { s } = setup();
    const old = JSON.parse(JSON.stringify(s)) as GameState;
    for (const p of old.players) delete (p as Partial<typeof p>).voice;
    expect(upgradeState(old).players.every((p) => p.voice === "off")).toBe(true);
  });
});

describe("owner in older saved rooms", () => {
  it("treats the current host as the owner", () => {
    const { s, ids } = setup();
    const old = JSON.parse(JSON.stringify(s)) as GameState;
    delete (old as Partial<GameState>).ownerId;
    expect(upgradeState(old).ownerId).toBe(ids[0]);
  });
});
