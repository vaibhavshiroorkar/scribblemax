// Game rules. Pure logic: no sockets, no storage, no real clock.
//
// Every action takes the current time (`now`, ms) and, where it needs
// randomness, an `rng` returning [0, 1). The Durable Object passes Date.now and
// Math.random; tests pass fixed values. Actions mutate the state in place and
// return `Effects` that tell the server what to broadcast.
//
// Phase flow (see docs/ARCHITECTURE.md for the diagram):
//   lobby -> choosing -> drawing -> turnEnd -> choosing ... -> gameOver -> lobby

import { upgradeAvatar, type Avatar } from "./avatar";
import { DIFFICULTY_LEVELS, type DifficultyLevel, type DifficultySetting } from "./difficulty";
import { NAME_MAX_LENGTH } from "./protocol";
import type { VoiceState } from "./protocol";
import type { ChatLine, Phase, PublicPlayer, RoomView, SettingsPatch, WordMode } from "./protocol";
import type { TurnEndReason } from "./protocol";
import {
  buildWordPool,
  MIN_WORDS_TO_START,
  offeredDifficulty,
  parseCustomWords,
  type PackId,
} from "./words";

export const CHOOSE_SECONDS = 15;
export const TURN_END_SECONDS = 6;
// Phones drop their connection whenever the screen locks or another app
// takes over. Being away is normal, so every consequence waits a while:
/** An away player keeps their seat and score this long. */
export const SEAT_KEEP_MS = 30 * 60_000;
/** An away host keeps the host role this long before it passes on. */
export const HOST_GRACE_MS = 30_000;
/** An away drawer's turn waits this long before it ends. */
export const DRAWER_GRACE_MS = 20_000;
/** "X stepped away" waits this long, so a quick refresh says nothing. */
export const AWAY_NOTICE_MS = 5_000;
/** A game with fewer than MIN_PLAYERS connected ends after this long. */
export const SHORT_HANDED_GRACE_MS = 30_000;
/** A room with nobody connected is deleted after this long. */
export const EMPTY_ROOM_TTL_MS = 30 * 60_000;
export const MIN_PLAYERS = 2;

export type Rng = () => number;

export interface Player {
  id: string;
  /** Secret, never sent to other players. Proves "this is my seat" on reconnect. */
  token: string;
  name: string;
  avatar: Avatar;
  score: number;
  connected: boolean;
  disconnectedAt: number | null;
  /** Voice chat state; the audio itself never passes through the server. */
  voice: VoiceState;
  /** Whether chat has said this player stepped away (see AWAY_NOTICE_MS). */
  awayAnnounced: boolean;
}

export interface Settings {
  rounds: number;
  drawTime: number;
  maxPlayers: number;
  wordChoices: number;
  hints: number;
  wordMode: WordMode;
  difficulties: DifficultyLevel[];
  difficulty?: DifficultySetting;
  packs: PackId[];
  customWordsText: string;
  customWords: string[];
  customOnly: boolean;
}

export interface GameState {
  code: string;
  hostId: string | null;
  /**
   * Who should be host whenever they are here: the room's creator, until
   * they leave on purpose. If they step away the role passes on after
   * HOST_GRACE_MS, and comes back to them when they return.
   */
  ownerId: string | null;
  /** In join order, which is also draw order. */
  players: Player[];
  settings: Settings;
  phase: Phase;
  /** 1-based during a game, 0 in the lobby. */
  round: number;
  /** Player ids who draw this round, fixed when the round starts. */
  turnOrder: string[];
  turnIndex: number;
  drawerId: string | null;
  wordChoices: string[];
  word: string | null;
  phaseEndsAt: number | null;
  /** Indexes into `word` of letters shown to guessers. */
  revealed: number[];
  /** When the next letters get revealed, ascending. */
  hintTimes: number[];
  /** Player id -> points earned by guessing this turn. */
  guessed: Record<string, number>;
  turnPoints: Record<string, number> | null;
  turnEndReason: TurnEndReason | null;
  usedWords: string[];
  /** When the last player disconnected; null while anyone is connected. */
  emptySince: number | null;
}

export type Audience = "all" | "knowers" | { player: string };

export interface Effects {
  chat: Array<{ line: ChatLine; to: Audience }>;
  /** A new turn started: every client should wipe its canvas. */
  clearCanvas: boolean;
}

/** An action the rules do not allow. The server reports `message` to the sender. */
export class GameError extends Error {
  override name = "GameError";
}

export const DEFAULT_SETTINGS: Settings = {
  rounds: 3,
  drawTime: 80,
  maxPlayers: 8,
  wordChoices: 3,
  hints: 3,
  wordMode: "normal",
  difficulties: [...DIFFICULTY_LEVELS],
  packs: ["general"],
  customWordsText: "",
  customWords: [],
  customOnly: false,
};

/**
 * Bring a state saved by an older version up to date. Rooms live in storage
 * across deploys, so a room created before a setting existed must still
 * load. Missing settings take their defaults.
 */
export function upgradeState(s: GameState): GameState {
  s.settings = { ...structuredClone(DEFAULT_SETTINGS), ...s.settings };
  if (
    !s.settings.difficulties ||
    !Array.isArray(s.settings.difficulties) ||
    s.settings.difficulties.length === 0
  ) {
    const legacy = (s.settings as { difficulty?: string }).difficulty;
    if (legacy === "easy") s.settings.difficulties = ["easy"];
    else if (legacy === "medium") s.settings.difficulties = ["medium"];
    else if (legacy === "hard") s.settings.difficulties = ["hard"];
    else s.settings.difficulties = [...DIFFICULTY_LEVELS];
  }
  for (const p of s.players) {
    p.avatar = upgradeAvatar(p.avatar);
    p.voice ??= "off";
    p.awayAnnounced ??= !p.connected;
  }
  s.ownerId ??= s.hostId;
  return s;
}

export function createGame(code: string, now: number): GameState {
  return {
    code,
    hostId: null,
    ownerId: null,
    players: [],
    settings: structuredClone(DEFAULT_SETTINGS),
    phase: "lobby",
    round: 0,
    turnOrder: [],
    turnIndex: 0,
    drawerId: null,
    wordChoices: [],
    word: null,
    phaseEndsAt: null,
    revealed: [],
    hintTimes: [],
    guessed: {},
    turnPoints: null,
    turnEndReason: null,
    usedWords: [],
    emptySince: now,
  };
}

// Players

export function join(
  s: GameState,
  input: { token: string; name: string; avatar: Avatar },
  now: number,
  newId: () => string,
): { playerId: string; fx: Effects } {
  const fx = noEffects();
  const existing = s.players.find((p) => p.token === input.token);
  if (existing) {
    if (!existing.connected && existing.awayAnnounced) system(fx, `${input.name} is back.`);
    existing.awayAnnounced = false;
    existing.connected = true;
    existing.disconnectedAt = null;
    existing.name = input.name;
    existing.avatar = input.avatar;
    s.hostId ??= existing.id;
    if (existing.id === s.ownerId && s.hostId !== existing.id) {
      s.hostId = existing.id;
      system(fx, `${existing.name} is the host again.`);
    }
    s.emptySince = null;
    return { playerId: existing.id, fx };
  }
  if (s.players.length >= s.settings.maxPlayers) throw new GameError("This room is full.");
  const player: Player = {
    id: newId(),
    token: input.token,
    name: uniqueName(s, input.name),
    avatar: input.avatar,
    score: 0,
    connected: true,
    disconnectedAt: null,
    voice: "off",
    awayAnnounced: false,
  };
  s.players.push(player);
  s.hostId ??= player.id;
  s.ownerId ??= player.id;
  s.emptySince = null;
  system(fx, `${player.name} joined.`);
  return { playerId: player.id, fx };
}

/**
 * A name nobody else in the room has, so scores and chat stay readable:
 * a second "Ben" becomes "Ben 2". Case-insensitive; stays within the limit.
 */
function uniqueName(s: GameState, name: string): string {
  const taken = new Set(s.players.map((p) => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const candidate = name.slice(0, NAME_MAX_LENGTH - suffix.length).trimEnd() + suffix;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** Join, mute or leave voice chat. */
export function setVoice(s: GameState, playerId: string, state: VoiceState): void {
  const p = findPlayer(s, playerId);
  if (!p) throw new GameError("You are not in this room.");
  p.voice = state;
}

/** The player chose to leave: free the seat now, unlike stepping away. */
export function leave(s: GameState, playerId: string, now: number, rng: Rng): Effects {
  const p = findPlayer(s, playerId);
  const fx = noEffects();
  if (!p) return fx;
  system(fx, `${p.name} left.`);
  removePlayer(s, playerId, now, rng, fx);
  return fx;
}

/**
 * The player's socket closed: they are away, not gone. Nothing is taken from
 * them right away; `tick` applies the grace periods above.
 */
export function disconnect(s: GameState, playerId: string, now: number): Effects {
  const fx = noEffects();
  const p = findPlayer(s, playerId);
  if (!p || !p.connected) return fx;
  p.connected = false;
  p.disconnectedAt = now;
  // Their audio connections died with the socket; they rejoin voice on return.
  p.voice = "off";
  // No chat line yet: a refresh is back within a second or two. `tick`
  // announces it if they are still away after AWAY_NOTICE_MS.
  p.awayAnnounced = false;
  if (connectedPlayers(s).length === 0) s.emptySince = now;
  // The one immediate effect: if everyone still here has guessed, the turn
  // has nothing left to wait for.
  if (s.phase === "drawing" && s.drawerId !== playerId && everyoneGuessed(s)) {
    endTurn(s, now, "allGuessed", fx);
  }
  return fx;
}

export function kick(s: GameState, byId: string, targetId: string, now: number, rng: Rng): Effects {
  requireHost(s, byId);
  if (targetId === byId) throw new GameError("You cannot kick yourself.");
  const target = findPlayer(s, targetId);
  if (!target) throw new GameError("That player is not in the room.");
  const fx = noEffects();
  system(fx, `${target.name} was kicked.`);
  removePlayer(s, targetId, now, rng, fx);
  return fx;
}

function removePlayer(s: GameState, playerId: string, now: number, rng: Rng, fx: Effects): void {
  const wasConnected = findPlayer(s, playerId)?.connected ?? false;
  s.players = s.players.filter((p) => p.id !== playerId);
  delete s.guessed[playerId];
  if (wasConnected) afterPlayerGone(s, playerId, now, rng, fx);
  // Never leave the host role with someone who is gone for good.
  if (s.hostId === playerId) s.hostId = connectedPlayers(s)[0]?.id ?? s.players[0]?.id ?? null;
  // Gone for good: whoever is host now owns the room.
  if (s.ownerId === playerId) s.ownerId = s.hostId;
}

/** Follow-up when a player is removed for good (kicked, or away too long). */
function afterPlayerGone(s: GameState, playerId: string, now: number, rng: Rng, fx: Effects) {
  if (s.hostId === playerId) passHost(s, fx);
  if (connectedPlayers(s).length === 0) s.emptySince = now;
  if (!inGame(s)) return;
  if ((s.phase === "choosing" || s.phase === "drawing") && s.drawerId === playerId) {
    endTurn(s, now, "drawerLeft", fx);
  } else if (s.phase === "drawing" && everyoneGuessed(s)) {
    endTurn(s, now, "allGuessed", fx);
  }
}

function passHost(s: GameState, fx: Effects): void {
  const next = connectedPlayers(s).find((p) => p.id !== s.hostId);
  if (!next) return;
  s.hostId = next.id;
  system(fx, `${next.name} is now the host.`);
}

// Lobby

export function updateSettings(s: GameState, byId: string, patch: SettingsPatch): void {
  requireHost(s, byId);
  if (s.phase !== "lobby") throw new GameError("Settings can only change in the lobby.");
  const st = s.settings;
  if (patch.rounds !== undefined) st.rounds = patch.rounds;
  if (patch.drawTime !== undefined) st.drawTime = patch.drawTime;
  if (patch.maxPlayers !== undefined) st.maxPlayers = Math.max(patch.maxPlayers, s.players.length);
  if (patch.wordChoices !== undefined) st.wordChoices = patch.wordChoices;
  if (patch.hints !== undefined) st.hints = patch.hints;
  if (patch.wordMode !== undefined) st.wordMode = patch.wordMode;
  if (patch.difficulties !== undefined && patch.difficulties.length > 0) {
    st.difficulties = [...new Set(patch.difficulties)];
  } else if (patch.difficulty !== undefined) {
    if (patch.difficulty === "mixed") {
      st.difficulties = [...DIFFICULTY_LEVELS];
    } else {
      st.difficulties = [patch.difficulty];
    }
  }
  if (patch.packs !== undefined) st.packs = [...new Set(patch.packs)];
  if (patch.customOnly !== undefined) st.customOnly = patch.customOnly;
  if (patch.customWordsText !== undefined) {
    st.customWordsText = patch.customWordsText;
    st.customWords = parseCustomWords(patch.customWordsText);
  }
}

export function wordPool(s: GameState): string[] {
  return buildWordPool(s.settings);
}

export function startGame(s: GameState, byId: string, now: number, rng: Rng): Effects {
  requireHost(s, byId);
  if (s.phase !== "lobby") throw new GameError("The game has already started.");
  if (connectedPlayers(s).length < MIN_PLAYERS) {
    throw new GameError(`You need at least ${MIN_PLAYERS} players to start.`);
  }
  const pool = wordPool(s);
  if (pool.length < MIN_WORDS_TO_START) {
    throw new GameError(
      `Only ${pool.length} words selected. Pick more packs or add custom words (at least ${MIN_WORDS_TO_START}).`,
    );
  }
  for (const p of s.players) p.score = 0;
  s.round = 1;
  s.usedWords = [];
  s.turnOrder = connectedPlayers(s).map((p) => p.id);
  s.turnIndex = 0;
  const fx = noEffects();
  system(fx, `Round 1 of ${s.settings.rounds}.`);
  beginChoosing(s, now, rng, fx);
  return fx;
}

/** Back to the lobby after a game. Anyone may do it, so nobody waits on the host. */
export function playAgain(s: GameState, byId: string): void {
  if (!findPlayer(s, byId)) throw new GameError("You are not in this room.");
  if (s.phase !== "gameOver") throw new GameError("The game is still running.");
  s.phase = "lobby";
  s.round = 0;
  s.drawerId = null;
  s.word = null;
  s.turnPoints = null;
  s.turnEndReason = null;
  s.phaseEndsAt = null;
  for (const p of s.players) p.score = 0;
}

// Turns

function beginChoosing(s: GameState, now: number, rng: Rng, fx: Effects): void {
  s.phase = "choosing";
  s.drawerId = s.turnOrder[s.turnIndex] ?? null;
  s.wordChoices = pickWordChoices(s, rng);
  s.word = null;
  s.revealed = [];
  s.hintTimes = [];
  s.guessed = {};
  s.turnPoints = null;
  s.turnEndReason = null;
  s.phaseEndsAt = now + CHOOSE_SECONDS * 1000;
  fx.clearCanvas = true;
}

export function chooseWord(s: GameState, byId: string, index: number, now: number): Effects {
  if (s.phase !== "choosing") throw new GameError("It is not time to choose a word.");
  if (byId !== s.drawerId) throw new GameError("Only the drawer chooses the word.");
  const word = s.wordChoices[index];
  if (word === undefined) throw new GameError("No such word choice.");
  const fx = noEffects();
  beginDrawing(s, word, now);
  return fx;
}

function beginDrawing(s: GameState, word: string, now: number): void {
  s.phase = "drawing";
  s.word = word;
  s.wordChoices = [];
  s.usedWords.push(word);
  s.revealed = [];
  const maxHints = s.settings.wordMode === "hidden" ? 0 : s.settings.hints;
  s.hintTimes = hintSchedule(word, now, s.settings.drawTime, maxHints);
  s.phaseEndsAt = now + s.settings.drawTime * 1000;
}

function endTurn(s: GameState, now: number, reason: TurnEndReason, fx: Effects): void {
  const points: Record<string, number> = { ...s.guessed };
  if (s.phase === "drawing" && s.drawerId) {
    const drawer = findPlayer(s, s.drawerId);
    const dp = drawerPoints(Object.values(s.guessed), eligibleGuessers(s));
    if (drawer) drawer.score += dp;
    points[s.drawerId] = dp;
  }
  if (s.word) system(fx, `The word was "${s.word}".`);
  s.phase = "turnEnd";
  s.turnPoints = points;
  s.turnEndReason = reason;
  s.hintTimes = [];
  s.phaseEndsAt = now + TURN_END_SECONDS * 1000;
}

/** Move to the next drawer, the next round, or the end of the game. */
function advance(s: GameState, now: number, rng: Rng, fx: Effects): void {
  const isActive = (id: string) => findPlayer(s, id)?.connected === true;
  s.turnIndex++;
  while (s.turnIndex < s.turnOrder.length && !isActive(s.turnOrder[s.turnIndex]!)) {
    s.turnIndex++;
  }
  if (s.turnIndex >= s.turnOrder.length) {
    s.round++;
    if (s.round > s.settings.rounds) {
      endGame(s);
      return;
    }
    // New players who joined mid-round get a turn from the next round on.
    s.turnOrder = connectedPlayers(s).map((p) => p.id);
    s.turnIndex = 0;
    system(fx, `Round ${s.round} of ${s.settings.rounds}.`);
  }
  beginChoosing(s, now, rng, fx);
}

function endGame(s: GameState): void {
  s.phase = "gameOver";
  s.drawerId = null;
  s.word = null;
  s.wordChoices = [];
  s.hintTimes = [];
  s.phaseEndsAt = null;
  s.turnPoints = null;
}

// Chat and guessing

export function chat(s: GameState, byId: string, text: string, now: number): Effects {
  const p = findPlayer(s, byId);
  if (!p) throw new GameError("You are not in this room.");
  const fx = noEffects();
  const line = (kind: ChatLine["kind"]): ChatLine => ({
    kind,
    text,
    fromId: p.id,
    fromName: p.name,
  });

  if (s.phase !== "drawing" || !s.word) {
    fx.chat.push({ line: line("chat"), to: "all" });
    return fx;
  }
  // People who know the word talk in a private channel, so they cannot leak it.
  if (byId === s.drawerId || byId in s.guessed) {
    fx.chat.push({ line: line("guessed"), to: "knowers" });
    return fx;
  }
  if (isCorrectGuess(text, s.word)) {
    const difficulty = offeredDifficulty(s.word, s.settings);
    const pts =
      guesserPoints(now, s.phaseEndsAt ?? now, s.settings.drawTime, difficulty) +
      orderBonus(Object.keys(s.guessed).length);
    s.guessed[byId] = pts;
    p.score += pts;
    fx.chat.push({
      line: {
        kind: "correct",
        text: `${p.name} guessed the word!`,
        fromId: p.id,
        fromName: p.name,
      },
      to: "all",
    });
    if (everyoneGuessed(s)) endTurn(s, now, "allGuessed", fx);
    return fx;
  }
  fx.chat.push({ line: line("chat"), to: "all" });
  if (isCloseGuess(text, s.word)) {
    fx.chat.push({
      line: { kind: "close", text: `"${text}" is close!`, fromId: null, fromName: null },
      to: { player: byId },
    });
  }
  return fx;
}

export function normalizeGuess(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "") // strip accents: "cafe" matches "café"
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ") // "ice-cream" matches "ice cream"
    .trim();
}

export function isCorrectGuess(text: string, word: string): boolean {
  return normalizeGuess(text) === normalizeGuess(word);
}

/** One typo away, for words long enough that this is not a giveaway. */
export function isCloseGuess(text: string, word: string): boolean {
  const a = normalizeGuess(text);
  const b = normalizeGuess(word);
  return b.length >= 3 && a !== b && levenshtein(a, b) === 1;
}

export function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[b.length]!;
}

// Scoring

/** Harder words are worth more, to the guessers and the drawer alike. */
const DIFFICULTY_MULTIPLIER: Record<DifficultyLevel, number> = {
  easy: 1,
  medium: 1.25,
  hard: 1.5,
};

/** Bonus for the 1st, 2nd and 3rd correct guess, so being quick beats being lucky. */
const ORDER_BONUS = [50, 25, 10];

/**
 * 300 for an instant guess down to 50 at the buzzer, times the word's
 * difficulty multiplier, in steps of 5.
 */
export function guesserPoints(
  now: number,
  endsAt: number,
  drawTimeSec: number,
  difficulty: DifficultyLevel = "easy",
): number {
  const left = Math.min(1, Math.max(0, (endsAt - now) / (drawTimeSec * 1000)));
  return roundTo5((50 + 250 * left) * DIFFICULTY_MULTIPLIER[difficulty]);
}

/** `rank` is how many players guessed before this one. */
export function orderBonus(rank: number): number {
  return ORDER_BONUS[rank] ?? 0;
}

/**
 * The average of the guess points over everyone who could guess, counting a
 * miss as 0. A drawing that many people get fast pays the drawer the most.
 */
export function drawerPoints(guessPoints: readonly number[], eligible: number): number {
  if (guessPoints.length === 0 || eligible === 0) return 0;
  return roundTo5(guessPoints.reduce((a, b) => a + b, 0) / eligible);
}

const roundTo5 = (n: number) => Math.round(n / 5) * 5;

// Hints

/** Count of letters/digits, the characters a hint can hide. */
function hideableIndexes(word: string): number[] {
  return [...word].flatMap((ch, i) => (/[\p{L}\p{N}]/u.test(ch) ? [i] : []));
}

/**
 * Evenly spaced reveal times, at most `maxHints`. Short words get fewer, so
 * hints never give away more than about half the letters.
 */
export function hintSchedule(
  word: string,
  start: number,
  drawTimeSec: number,
  maxHints = DEFAULT_SETTINGS.hints,
): number[] {
  const n = hideableIndexes(word).length;
  const hints = Math.min(maxHints, Math.floor((n - 1) / 2));
  const total = drawTimeSec * 1000;
  return Array.from({ length: Math.max(0, hints) }, (_, i) =>
    Math.round(start + (total * (i + 1)) / (hints + 1)),
  );
}

export function hintMask(word: string, revealed: readonly number[]): string {
  return [...word]
    .map((ch, i) => (/[\p{L}\p{N}]/u.test(ch) && !revealed.includes(i) ? "_" : ch))
    .join("");
}

function revealLetter(s: GameState, rng: Rng): void {
  if (!s.word) return;
  const hidden = hideableIndexes(s.word).filter((i) => !s.revealed.includes(i));
  if (hidden.length <= 1) return; // never give the whole word away
  s.revealed.push(hidden[Math.floor(rng() * hidden.length)]!);
}

// Words

function pickWordChoices(s: GameState, rng: Rng): string[] {
  const pool = wordPool(s);
  const used = new Set(s.usedWords.map((w) => w.toLowerCase()));
  let candidates = pool.filter((w) => !used.has(w.toLowerCase()));
  const count = s.settings.wordChoices;
  if (candidates.length < count) candidates = pool; // long game: allow repeats
  const picks: string[] = [];
  const bag = [...candidates];
  while (picks.length < count && bag.length > 0) {
    picks.push(bag.splice(Math.floor(rng() * bag.length), 1)[0]!);
  }
  return picks;
}

// Time

/**
 * Handle everything that is due at `now`: phase timers, letter reveals and
 * expired reconnect windows. The server calls this from its alarm.
 * `expired` means the room has been empty long enough to delete.
 */
export function tick(s: GameState, now: number, rng: Rng): { fx: Effects; expired: boolean } {
  const fx = noEffects();

  for (const p of [...s.players]) {
    if (awayFor(p, now) >= SEAT_KEEP_MS) {
      removePlayer(s, p.id, now, rng, fx);
    } else if (!p.awayAnnounced && awayFor(p, now) >= AWAY_NOTICE_MS) {
      p.awayAnnounced = true;
      system(fx, `${p.name} stepped away.`);
    }
  }

  const host = s.hostId ? findPlayer(s, s.hostId) : undefined;
  if (host && awayFor(host, now) >= HOST_GRACE_MS) passHost(s, fx);

  const shortSince = shortHandedSince(s);
  if (shortSince !== null && now - shortSince >= SHORT_HANDED_GRACE_MS) {
    system(fx, "Not enough players. Game over.");
    endGame(s);
  }

  const drawer = s.drawerId ? findPlayer(s, s.drawerId) : undefined;
  if (
    (s.phase === "choosing" || s.phase === "drawing") &&
    drawer &&
    awayFor(drawer, now) >= DRAWER_GRACE_MS
  ) {
    endTurn(s, now, "drawerLeft", fx);
  }

  while (s.phase === "drawing" && s.hintTimes.length > 0 && s.hintTimes[0]! <= now) {
    s.hintTimes.shift();
    revealLetter(s, rng);
  }

  if (s.phaseEndsAt !== null && now >= s.phaseEndsAt) {
    if (s.phase === "choosing") {
      // Drawer took too long: pick for them.
      const index = Math.floor(rng() * s.wordChoices.length);
      beginDrawing(s, s.wordChoices[index]!, now);
    } else if (s.phase === "drawing") {
      endTurn(s, now, "time", fx);
    } else if (s.phase === "turnEnd") {
      advance(s, now, rng, fx);
    }
  }

  const expired = s.emptySince !== null && now - s.emptySince >= EMPTY_ROOM_TTL_MS;
  return { fx, expired };
}

/** The next time `tick` has work to do, or null if nothing is scheduled. */
export function nextDeadline(s: GameState): number | null {
  const times: number[] = [];
  if (s.phaseEndsAt !== null) times.push(s.phaseEndsAt);
  if (s.phase === "drawing" && s.hintTimes[0] !== undefined) times.push(s.hintTimes[0]);
  for (const p of s.players) {
    if (p.disconnectedAt === null) continue;
    times.push(p.disconnectedAt + SEAT_KEEP_MS);
    if (!p.awayAnnounced) times.push(p.disconnectedAt + AWAY_NOTICE_MS);
  }
  // Only deadlines that can still change something, or the alarm would
  // fire again and again for a condition it cannot act on.
  const host = s.hostId ? findPlayer(s, s.hostId) : undefined;
  if (host?.disconnectedAt != null && connectedPlayers(s).length > 0) {
    times.push(host.disconnectedAt + HOST_GRACE_MS);
  }
  const drawer = s.drawerId ? findPlayer(s, s.drawerId) : undefined;
  if ((s.phase === "choosing" || s.phase === "drawing") && drawer?.disconnectedAt != null) {
    times.push(drawer.disconnectedAt + DRAWER_GRACE_MS);
  }
  const shortSince = shortHandedSince(s);
  if (shortSince !== null) times.push(shortSince + SHORT_HANDED_GRACE_MS);
  if (s.emptySince !== null) times.push(s.emptySince + EMPTY_ROOM_TTL_MS);
  return times.length > 0 ? Math.min(...times) : null;
}

// Views

/** What one player is allowed to see. Secrets never leave through here. */
export function viewFor(s: GameState, viewerId: string, now: number): RoomView {
  const isDrawer = viewerId === s.drawerId;
  const knows = isDrawer || viewerId in s.guessed;
  const players: PublicPlayer[] = s.players.map((p) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    score: p.score,
    connected: p.connected,
    guessed: p.id in s.guessed,
    voice: p.voice,
  }));
  const st = s.settings;
  let word: string | null = null;
  let hint: string | null = null;
  if (s.phase === "drawing" && s.word) {
    // Hidden mode: guessers get no blanks at all, so not even the length.
    hint = st.wordMode === "hidden" && !knows ? null : hintMask(s.word, s.revealed);
    if (knows) word = s.word;
  } else if (s.phase === "turnEnd" && s.word) {
    hint = s.word;
    word = s.word;
  }
  return {
    code: s.code,
    you: viewerId,
    hostId: s.hostId,
    phase: s.phase,
    round: s.round,
    settings: {
      rounds: st.rounds,
      drawTime: st.drawTime,
      maxPlayers: st.maxPlayers,
      wordChoices: st.wordChoices,
      hints: st.hints,
      wordMode: st.wordMode,
      difficulties: st.difficulties,
      difficulty: st.difficulties.length === 1 ? st.difficulties[0]! : "mixed",
      packs: st.packs,
      customOnly: st.customOnly,
      customWordCount: st.customWords.length,
      ...(viewerId === s.hostId ? { customWordsText: st.customWordsText } : {}),
    },
    players,
    drawerId: s.drawerId,
    serverNow: now,
    phaseEndsAt: s.phaseEndsAt,
    hint,
    word,
    wordChoices: s.phase === "choosing" && isDrawer ? s.wordChoices : null,
    turnPoints: s.turnPoints,
    turnEndReason: s.turnEndReason,
  };
}

/** Ids allowed to see "knowers" chat: the drawer and everyone who guessed. */
export function knowerIds(s: GameState): Set<string> {
  const ids = new Set(Object.keys(s.guessed));
  if (s.drawerId) ids.add(s.drawerId);
  return ids;
}

export function canDraw(s: GameState, playerId: string): boolean {
  return s.phase === "drawing" && s.drawerId === playerId;
}

/** The drawer does not rate their own drawing. */
export function canReact(s: GameState, playerId: string): boolean {
  return s.phase === "drawing" && s.drawerId !== playerId && !!findPlayer(s, playerId);
}

// Helpers

export function findPlayer(s: GameState, id: string): Player | undefined {
  return s.players.find((p) => p.id === id);
}

export function connectedPlayers(s: GameState): Player[] {
  return s.players.filter((p) => p.connected);
}

/** How long `p` has been away; 0 while connected. */
function awayFor(p: Player, now: number): number {
  return !p.connected && p.disconnectedAt !== null ? now - p.disconnectedAt : 0;
}

/**
 * During a game with fewer than MIN_PLAYERS connected: when that started,
 * taken as the latest departure. Null otherwise.
 */
function shortHandedSince(s: GameState): number | null {
  if (!inGame(s) || connectedPlayers(s).length >= MIN_PLAYERS) return null;
  const times = s.players.flatMap((p) => (p.disconnectedAt !== null ? [p.disconnectedAt] : []));
  return times.length > 0 ? Math.max(...times) : null;
}

function inGame(s: GameState): boolean {
  return s.phase === "choosing" || s.phase === "drawing" || s.phase === "turnEnd";
}

/** Everyone who could guess: connected non-drawers, plus anyone who already did. */
function eligibleGuessers(s: GameState): number {
  const ids = new Set(Object.keys(s.guessed));
  for (const p of connectedPlayers(s)) if (p.id !== s.drawerId) ids.add(p.id);
  return ids.size;
}

function everyoneGuessed(s: GameState): boolean {
  const guessers = connectedPlayers(s).filter((p) => p.id !== s.drawerId);
  return guessers.length > 0 && guessers.every((p) => p.id in s.guessed);
}

function requireHost(s: GameState, byId: string): void {
  if (s.hostId !== byId) throw new GameError("Only the host can do that.");
}

function noEffects(): Effects {
  return { chat: [], clearCanvas: false };
}

function system(fx: Effects, text: string): void {
  fx.chat.push({ line: { kind: "system", text, fromId: null, fromName: null }, to: "all" });
}

/** Room info for the join page. */
export function isAdult(s: GameState): boolean {
  return !s.settings.customOnly && s.settings.packs.includes("nsfw");
}
