// Word packs and custom words. Each pack is a plain text file in ./words so
// non-programmers can edit it. The `?raw` suffix makes Vite (and Vitest)
// inline the file as a string at build time.
import {
  DIFFICULTY_LEVELS,
  wordDifficulty,
  type DifficultyLevel,
  type DifficultySetting,
} from "./difficulty";
import actions from "./words/actions.txt?raw";
import animals from "./words/animals.txt?raw";
import body from "./words/body.txt?raw";
import clothing from "./words/clothing.txt?raw";
import fantasy from "./words/fantasy.txt?raw";
import food from "./words/food.txt?raw";
import general from "./words/general.txt?raw";
import jobs from "./words/jobs.txt?raw";
import music from "./words/music.txt?raw";
import nature from "./words/nature.txt?raw";
import nsfw from "./words/nsfw.txt?raw";
import objects from "./words/objects.txt?raw";
import party from "./words/party.txt?raw";
import places from "./words/places.txt?raw";
import sports from "./words/sports.txt?raw";
import vehicles from "./words/vehicles.txt?raw";

export const PACK_IDS = [
  "general",
  "animals",
  "food",
  "objects",
  "places",
  "actions",
  "sports",
  "jobs",
  "nature",
  "fantasy",
  "vehicles",
  "clothing",
  "music",
  "body",
  "party",
  "nsfw",
] as const;
export type PackId = (typeof PACK_IDS)[number];

export interface PackInfo {
  id: PackId;
  label: string;
  /** Adult content: off by default, flagged with an 18+ badge in the UI. */
  adult: boolean;
  words: readonly string[];
}

export const CUSTOM_WORD_MAX_LENGTH = 30;
export const CUSTOM_WORDS_MAX_COUNT = 500;
/** A game cannot start with fewer usable words than this. */
export const MIN_WORDS_TO_START = 10;

/** Parse a pack file: one word per line, `#` comments and blank lines skipped. */
export function parsePack(text: string): string[] {
  return dedupe(
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#")),
  );
}

export const PACKS: Record<PackId, PackInfo> = {
  general: { id: "general", label: "General", adult: false, words: parsePack(general) },
  animals: { id: "animals", label: "Animals", adult: false, words: parsePack(animals) },
  food: { id: "food", label: "Food", adult: false, words: parsePack(food) },
  objects: { id: "objects", label: "Objects", adult: false, words: parsePack(objects) },
  places: { id: "places", label: "Places", adult: false, words: parsePack(places) },
  actions: { id: "actions", label: "Actions", adult: false, words: parsePack(actions) },
  sports: { id: "sports", label: "Sports", adult: false, words: parsePack(sports) },
  jobs: { id: "jobs", label: "Jobs", adult: false, words: parsePack(jobs) },
  nature: { id: "nature", label: "Nature", adult: false, words: parsePack(nature) },
  fantasy: { id: "fantasy", label: "Fantasy", adult: false, words: parsePack(fantasy) },
  vehicles: { id: "vehicles", label: "Vehicles", adult: false, words: parsePack(vehicles) },
  clothing: { id: "clothing", label: "Clothing", adult: false, words: parsePack(clothing) },
  music: { id: "music", label: "Music", adult: false, words: parsePack(music) },
  body: { id: "body", label: "Body", adult: false, words: parsePack(body) },
  party: { id: "party", label: "Party & holidays", adult: false, words: parsePack(party) },
  nsfw: { id: "nsfw", label: "NSFW", adult: true, words: parsePack(nsfw) },
};

/**
 * Turn the host's free-text box into a clean word list. Accepts commas or new
 * lines as separators, drops empty and over-long entries, removes duplicates
 * (case-insensitive) and caps the count.
 */
export function parseCustomWords(text: string): string[] {
  const words = text
    .split(/[,\n]/)
    .map((w) => w.replace(/\s+/g, " ").trim())
    .filter((w) => w.length >= 1 && w.length <= CUSTOM_WORD_MAX_LENGTH);
  return dedupe(words).slice(0, CUSTOM_WORDS_MAX_COUNT);
}

export function normalizeDifficulties(
  diff?: readonly DifficultyLevel[] | DifficultySetting,
): readonly DifficultyLevel[] {
  if (!diff || diff === "mixed") return DIFFICULTY_LEVELS;
  if (Array.isArray(diff)) return diff.length > 0 ? diff : DIFFICULTY_LEVELS;
  return [diff as DifficultyLevel];
}

/** A pack's words matching any of the chosen difficulties. */
export function packWords(
  id: PackId,
  difficulty?: readonly DifficultyLevel[] | DifficultySetting,
): readonly string[] {
  const pack = PACKS[id];
  if (!pack) return [];
  const words = pack.words;
  const active = normalizeDifficulties(difficulty);
  if (active.length === DIFFICULTY_LEVELS.length) return words;
  const set = new Set(active);
  return words.filter((w) => set.has(wordDifficulty(w, id)));
}

/**
 * The rating to show for an offered word. A word can be in several packs with
 * different ratings, so use the first pack and rating that put it in the pool.
 * Words in no chosen pack are custom.
 */
export function offeredDifficulty(
  word: string,
  room: {
    packs: readonly PackId[];
    customOnly: boolean;
    difficulties: readonly DifficultyLevel[];
  },
): DifficultyLevel {
  const packs = room.customOnly ? [] : room.packs;
  const source = packs.find((id) => packWords(id, room.difficulties).includes(word));
  return wordDifficulty(word, source ?? "custom");
}

/**
 * The words a room can draw from, given its packs, custom words and
 * difficulty settings. Custom words are always included: the host typed them on
 * purpose, whatever the difficulty.
 */
export function buildWordPool(opts: {
  packs: readonly PackId[];
  customWords: readonly string[];
  customOnly: boolean;
  difficulty?: DifficultySetting;
  difficulties?: readonly DifficultyLevel[];
}): string[] {
  const diffs = opts.difficulties ?? opts.difficulty;
  const fromPacks = opts.customOnly ? [] : opts.packs.flatMap((id) => packWords(id, diffs));
  return dedupe([...fromPacks, ...opts.customWords]);
}

function dedupe(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words) {
    const key = w.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(w);
    }
  }
  return out;
}
