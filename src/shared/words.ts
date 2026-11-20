// Word packs and custom words. Each pack is a plain text file in ./words so
// non-programmers can edit it. The `?raw` suffix makes Vite (and Vitest)
// inline the file as a string at build time.
import actions from "./words/actions.txt?raw";
import animals from "./words/animals.txt?raw";
import food from "./words/food.txt?raw";
import general from "./words/general.txt?raw";
import nsfw from "./words/nsfw.txt?raw";
import objects from "./words/objects.txt?raw";
import places from "./words/places.txt?raw";

export const PACK_IDS = [
  "general",
  "animals",
  "food",
  "objects",
  "places",
  "actions",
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

/** The words a room can draw from, given its pack and custom-word settings. */
export function buildWordPool(opts: {
  packs: readonly PackId[];
  customWords: readonly string[];
  customOnly: boolean;
}): string[] {
  const fromPacks = opts.customOnly ? [] : opts.packs.flatMap((id) => PACKS[id].words);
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
