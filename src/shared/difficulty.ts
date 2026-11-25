// How hard a word is to draw and guess. Labelling 1,600 words by hand is not
// practical, so a rule scores each word, and short override lists fix the
// cases the rule gets wrong.
//
// Score: multi-word phrases are harder, very long words a little harder, and
// some packs are harder by nature (an action or a place is harder to draw
// than an animal). Length alone is a poor guide: "watermelon" is long and
// easy, "dew" is short and hard; the override lists catch such words.

export const DIFFICULTY_LEVELS = ["easy", "medium", "hard"] as const;
export type DifficultyLevel = (typeof DIFFICULTY_LEVELS)[number];

export const DIFFICULTY_LABELS: Record<DifficultyLevel, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

/** Backwards compatibility alias for older state loaders */
export type DifficultySetting = "mixed" | DifficultyLevel;

/** How much harder a pack's words are than plain nouns. */
const PACK_WEIGHT: Record<string, number> = {
  general: 0,
  animals: 0,
  food: 0,
  objects: 0.5,
  clothing: 0,
  body: 0,
  nature: 0.5,
  fantasy: 0.5,
  vehicles: 0.5,
  music: 0.5,
  places: 1,
  sports: 1,
  jobs: 1,
  party: 1,
  nsfw: 1,
  actions: 1.5,
  custom: 0,
};

// The rule's mistakes, fixed by hand. Lower case.
const ALWAYS_EASY = new Set([
  "ice cream",
  "hot dog",
  "birthday cake",
  "teddy bear",
  "light bulb",
  "rainbow",
  "snowman",
  "butterfly",
  "elephant",
  "pineapple",
  "sunflower",
  "spider web",
  "football",
  "basketball",
  "toothbrush",
  "sandwich",
  "umbrella",
  "airplane",
  "dinosaur",
  "french fries",
  "balloon",
  "candles",
  "gift",
  "kite",
  "zoo",
  "beach",
  "park",
  "running",
  "sleeping",
  "swimming",
]);

const ALWAYS_HARD = new Set([
  "dream",
  "dreaming",
  "shadow",
  "echo",
  "dew",
  "fog",
  "wind",
  "drought",
  "monsoon",
  "graduation",
  "rebound",
  "ex",
  "honeymoon",
  "breakup",
  "eclipse",
  "quicksand",
  "pendulum",
  "sundial",
  "wishbone",
  "trapdoor",
  "fingerprint",
  "explosion",
  "satellite",
  "diploma",
  "passport",
  "megaphone",
  "listening",
  "dreaming",
  "melting",
  "smelling",
  "relaxing",
]);

export function wordDifficulty(word: string, pack: string): DifficultyLevel {
  const key = word.toLowerCase();
  if (ALWAYS_EASY.has(key)) return "easy";
  if (ALWAYS_HARD.has(key)) return "hard";
  const letters = [...word].filter((ch) => /[\p{L}\p{N}]/u.test(ch)).length;
  const words = word.trim().split(/\s+/).length;
  const score = (letters > 10 ? 1 : 0) + (words - 1) + (PACK_WEIGHT[pack] ?? 0.5);
  if (score < 1) return "easy";
  if (score >= 2) return "hard";
  return "medium";
}
