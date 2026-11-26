// The WebSocket protocol between browser and room server.
//
// Client -> server messages come from untrusted browsers, so each one is
// checked against a zod schema before the server acts on it. Server -> client
// messages are plain TypeScript types: the server is trusted.
import { z } from "zod";
import { AVATAR_PARTS, upgradeAvatar, type Avatar } from "./avatar";
import { DIFFICULTY_LEVELS, type DifficultyLevel, type DifficultySetting } from "./difficulty";
import { PACK_IDS, type PackId } from "./words";

/** Canvas size in drawing units. Every client scales this to its screen. */
export const CANVAS_WIDTH = 800;
/**
 * 5:4, a little taller than 4:3, so portrait phones (where the board is
 * width-limited) get a bigger board. The CSS mirrors these numbers in
 * --board-w and --board-h (client/styles.css); change both together.
 */
export const CANVAS_HEIGHT = 640;

/**
 * The whole drawable area: twice the board each way, with the board in the
 * middle. At 100% zoom the screen shows the board (0..800, 0..640), as
 * before; zooming out to 50% shows all of this. Drawings from before the
 * world grew keep their coordinates and land in the middle.
 */
export const WORLD = {
  x0: -CANVAS_WIDTH / 2,
  y0: -CANVAS_HEIGHT / 2,
  w: CANVAS_WIDTH * 2,
  h: CANVAS_HEIGHT * 2,
} as const;

/** 0.5 shows the whole world; 1 shows the board; higher looks closer. */
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3;

export const NAME_MAX_LENGTH = 20;
export const CHAT_MAX_LENGTH = 120;
/** Bytes. Bigger frames are dropped before parsing. */
export const MAX_MESSAGE_BYTES = 16_000;
export const MAX_POINTS_PER_OP = 1_000;
export const MAX_OPS_PER_MESSAGE = 40;

/** The only reactions allowed. Free text here could leak the word. */
export const VOTES = ["👍", "👎"] as const;
export const REACTION_EMOJIS = ["😂", "🔥", "❤️", "😮"] as const;
export const REACTIONS = [...VOTES, ...REACTION_EMOJIS] as const;
export type Reaction = (typeof REACTIONS)[number];

export const BRUSH_SIZES = [4, 10, 20, 36] as const;

// Settings limits. The lobby UI offers values inside these bounds.
export const LIMITS = {
  rounds: { min: 1, max: 10 },
  drawTime: { min: 20, max: 240 },
  maxPlayers: { min: 2, max: 12 },
  /** How many words the drawer picks from. */
  wordChoices: { min: 1, max: 5 },
  /** Most letters revealed during a turn. */
  hints: { min: 0, max: 5 },
} as const;

/** Voice chat: not in it, in it, or in it with the microphone muted. */
export const VOICE_STATES = ["off", "on", "muted"] as const;
export type VoiceState = (typeof VOICE_STATES)[number];

/** Session descriptions run 2-6 KB for audio; anything near this is not real. */
export const MAX_SDP_LENGTH = 12_000;

/**
 * WebRTC set-up messages, passed by the server between two players who are
 * both in voice. The audio itself goes directly between phones (or through
 * the TURN relay), never through the game server.
 */
export const rtcSignalSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("offer"), sdp: z.string().max(MAX_SDP_LENGTH) }),
  z.object({ kind: z.literal("answer"), sdp: z.string().max(MAX_SDP_LENGTH) }),
  z.object({
    kind: z.literal("ice"),
    candidate: z.string().max(1_000),
    sdpMid: z.string().max(64).nullable(),
    sdpMLineIndex: z.number().int().min(0).max(64).nullable(),
  }),
]);
export type RtcSignal = z.infer<typeof rtcSignalSchema>;

/** One entry of RTCConfiguration.iceServers, as sent to the browser. */
export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/** "hidden": guessers see no blanks, no letter count and no hints. */
export const WORD_MODES = ["normal", "hidden"] as const;
export type WordMode = (typeof WORD_MODES)[number];

const intIn = (min: number, max: number) => z.number().int().min(min).max(max);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const size = z.number().int().min(1).max(64);
const strokeId = z.string().min(1).max(16);

/**
 * Takes the current avatar shape or the version 0.1 one ({ color, face }),
 * and always yields the current shape. See upgradeAvatar.
 */
export const avatarSchema = z
  .object({
    color: intIn(0, AVATAR_PARTS.color - 1),
    eyes: intIn(0, AVATAR_PARTS.eyes - 1).optional(),
    mouth: intIn(0, AVATAR_PARTS.mouth - 1).optional(),
    extra: intIn(0, AVATAR_PARTS.extra - 1).optional(),
    face: intIn(0, 5).optional(),
  })
  .transform(upgradeAvatar);

/**
 * One drawing operation. A stroke arrives as several `line` ops that share an
 * id `s`, because the drawer streams it in small batches while the pen moves.
 * `undo` removes every op of the most recent stroke id.
 */
export const drawOpSchema = z.discriminatedUnion("k", [
  z.object({
    k: z.literal("line"),
    s: strokeId,
    c: color,
    w: size,
    // Flat [x0, y0, x1, y1, ...] in world units. One range for both axes
    // keeps the check simple; a point just past the world's top or bottom
    // only paints off the canvas.
    p: z
      .array(
        z
          .number()
          .int()
          .min(WORLD.x0)
          .max(WORLD.x0 + WORLD.w),
      )
      .min(2)
      .max(MAX_POINTS_PER_OP * 2)
      .refine((p) => p.length % 2 === 0, "points must be x,y pairs"),
  }),
  z.object({
    k: z.literal("fill"),
    s: strokeId,
    c: color,
    x: intIn(WORLD.x0, WORLD.x0 + WORLD.w - 1),
    y: intIn(WORLD.y0, WORLD.y0 + WORLD.h - 1),
  }),
  z.object({ k: z.literal("undo") }),
  z.object({ k: z.literal("clear") }),
]);
export type DrawOp = z.infer<typeof drawOpSchema>;

/**
 * What the drawer's screen shows: zoom `z` and the world point (x, y) at
 * the middle. Everyone else follows it, so zooming out shows them the
 * extra canvas too.
 */
export const cameraSchema = z.object({
  z: z.number().min(MIN_ZOOM).max(MAX_ZOOM),
  x: z
    .number()
    .min(WORLD.x0)
    .max(WORLD.x0 + WORLD.w),
  y: z
    .number()
    .min(WORLD.y0)
    .max(WORLD.y0 + WORLD.h),
});
export type Camera = z.infer<typeof cameraSchema>;

export const settingsPatchSchema = z
  .object({
    rounds: intIn(LIMITS.rounds.min, LIMITS.rounds.max),
    drawTime: intIn(LIMITS.drawTime.min, LIMITS.drawTime.max),
    maxPlayers: intIn(LIMITS.maxPlayers.min, LIMITS.maxPlayers.max),
    wordChoices: intIn(LIMITS.wordChoices.min, LIMITS.wordChoices.max),
    hints: intIn(LIMITS.hints.min, LIMITS.hints.max),
    wordMode: z.enum(WORD_MODES),
    difficulties: z.array(z.enum(DIFFICULTY_LEVELS)).min(1).max(DIFFICULTY_LEVELS.length),
    difficulty: z.enum(["mixed", ...DIFFICULTY_LEVELS]),
    packs: z.array(z.enum(PACK_IDS)).max(PACK_IDS.length),
    // Raw text from the host's box; the server parses and cleans it.
    customWordsText: z.string().max(20_000),
    customOnly: z.boolean(),
  })
  .partial();
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const clientMessageSchema = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("join"),
    // Secret per-tab token. Lets a refreshed tab reclaim its seat.
    token: z.string().min(16).max(64),
    name: z.string().trim().min(1).max(NAME_MAX_LENGTH),
    avatar: avatarSchema,
  }),
  z.object({ t: z.literal("settings"), patch: settingsPatchSchema }),
  z.object({ t: z.literal("start") }),
  z.object({ t: z.literal("choose"), index: intIn(0, LIMITS.wordChoices.max - 1) }),
  z.object({ t: z.literal("chat"), text: z.string().trim().min(1).max(CHAT_MAX_LENGTH) }),
  z.object({ t: z.literal("draw"), ops: z.array(drawOpSchema).min(1).max(MAX_OPS_PER_MESSAGE) }),
  z.object({ t: z.literal("camera"), camera: cameraSchema }),
  z.object({ t: z.literal("kick"), playerId: z.string().max(32) }),
  z.object({ t: z.literal("playAgain") }),
  /** Leave on purpose: the seat is freed at once. */
  z.object({ t: z.literal("leave") }),
  z.object({ t: z.literal("voice"), state: z.enum(VOICE_STATES) }),
  z.object({ t: z.literal("rtc"), to: z.string().max(32), signal: rtcSignalSchema }),
  z.object({ t: z.literal("react"), emoji: z.enum(REACTIONS) }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

// Server -> client

export type Phase = "lobby" | "choosing" | "drawing" | "turnEnd" | "gameOver";

export interface PublicPlayer {
  id: string;
  name: string;
  avatar: Avatar;
  score: number;
  connected: boolean;
  /** Guessed the word this turn. */
  guessed: boolean;
  voice: VoiceState;
}

export interface PublicSettings {
  rounds: number;
  drawTime: number;
  maxPlayers: number;
  wordChoices: number;
  hints: number;
  wordMode: WordMode;
  difficulties: DifficultyLevel[];
  difficulty?: DifficultySetting;
  packs: PackId[];
  customOnly: boolean;
  customWordCount: number;
  /** Only sent to the host, who edits it. Others see the count. */
  customWordsText?: string;
}

/**
 * The room as one player sees it. The server builds a separate view per
 * player, so the secret word and word choices only reach the drawer.
 */
export interface RoomView {
  code: string;
  you: string;
  hostId: string | null;
  phase: Phase;
  round: number;
  settings: PublicSettings;
  players: PublicPlayer[];
  drawerId: string | null;
  /** Server clock when the view was built. Clients use it to correct skew. */
  serverNow: number;
  phaseEndsAt: number | null;
  /** Word with hidden letters as "_", e.g. "_ce cr__m". Null outside a turn. */
  hint: string | null;
  /** The full word: drawer during the turn, everyone at turn end. */
  word: string | null;
  /** The word choices (1-5), drawer only, while choosing. */
  wordChoices: string[] | null;
  /** Points earned last turn, shown on the turn-end screen. */
  turnPoints: Record<string, number> | null;
  /** Why the last turn ended, shown on the turn-end screen. */
  turnEndReason: TurnEndReason | null;
}

export type TurnEndReason = "time" | "allGuessed" | "drawerLeft";

export type ChatKind =
  | "chat" // ordinary message, everyone sees it
  | "guessed" // from someone who knows the word; only others who know it see it
  | "correct" // "X guessed the word!"
  | "close" // private "so close" hint to the guesser
  | "system"; // joins, leaves, turn results

export interface ChatLine {
  kind: ChatKind;
  text: string;
  fromId: string | null;
  fromName: string | null;
}

export type ServerMessage =
  | { t: "view"; view: RoomView }
  | { t: "chat"; line: ChatLine }
  | { t: "draw"; ops: DrawOp[] }
  /** Full canvas history, sent on join and when a new turn clears the board. */
  | { t: "canvas"; ops: DrawOp[] }
  /** The drawer's view. A new turn's "canvas" reset means the default view. */
  | { t: "camera"; camera: Camera }
  | { t: "error"; message: string }
  /** Voice set-up from another player, for this player only. */
  | { t: "rtc"; from: string; signal: RtcSignal }
  /**
   * Where to find routes and relays for voice. `relay` is false when no TURN
   * key is configured: direct connections only.
   */
  | { t: "ice"; servers: IceServer[]; relay: boolean }
  | { t: "kicked" }
  | { t: "reaction"; fromId: string; emoji: Reaction };

/** Shape of GET /api/rooms/:code, used by the join page before connecting. */
export interface RoomInfo {
  code: string;
  players: number;
  maxPlayers: number;
  phase: Phase;
  adult: boolean;
}
