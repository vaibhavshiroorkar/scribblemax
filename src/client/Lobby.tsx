// The pre-game screen: invite link, settings (host edits, others watch),
// word packs and the start button.
import { useEffect, useRef, useState } from "preact/hooks";
import {
  LIMITS,
  type ClientMessage,
  type RoomView,
  type SettingsPatch,
  type WordMode,
} from "../shared/protocol";
import { DIFFICULTY_LABELS, DIFFICULTY_LEVELS, type DifficultyLevel } from "../shared/difficulty";
import {
  MIN_WORDS_TO_START,
  PACKS,
  PACK_IDS,
  packWords,
  parseCustomWords,
  type PackId,
} from "../shared/words";
import { inviteUrl } from "./api";
import { copyText, type CopyResult } from "./clipboard";

interface Props {
  view: RoomView;
  send: (m: ClientMessage) => void;
  onLeave: () => void;
}

const range = (min: number, max: number, step = 1) =>
  Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, i) => min + i * step);

const DRAW_TIMES = [30, 45, 60, 80, 100, 120, 150, 180, 240];

export function Lobby({ view, send, onLeave }: Props) {
  const isHost = view.you === view.hostId;
  const st = view.settings;
  const patch = (p: SettingsPatch) => send({ t: "settings", patch: p });
  const connected = view.players.filter((p) => p.connected).length;

  // Word count shown to the host before they press start, using the same
  // rule as the server (packs unless "custom only", plus custom words).
  const fromPacks = st.customOnly
    ? 0
    : st.packs.reduce((n, id) => n + packWords(id, st.difficulties).length, 0);
  const totalWords = fromPacks + st.customWordCount;

  const togglePack = (id: PackId, on: boolean) =>
    patch({ packs: on ? [...st.packs, id] : st.packs.filter((p) => p !== id) });

  return (
    <div class="lobby">
      <InviteCard code={view.code} />

      <section class="card settings" aria-label="Game settings">
        <h2>Settings {!isHost && <small>(the host picks these)</small>}</h2>
        <div class="settings-grid">
          <label>
            Rounds
            <select
              disabled={!isHost}
              value={st.rounds}
              onChange={(e) => patch({ rounds: Number(e.currentTarget.value) })}
            >
              {range(LIMITS.rounds.min, LIMITS.rounds.max).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            Draw time
            <select
              disabled={!isHost}
              value={st.drawTime}
              onChange={(e) => patch({ drawTime: Number(e.currentTarget.value) })}
            >
              {DRAW_TIMES.map((n) => (
                <option key={n} value={n}>
                  {n} s
                </option>
              ))}
            </select>
          </label>
          <label>
            Max players
            <select
              disabled={!isHost}
              value={st.maxPlayers}
              onChange={(e) => patch({ maxPlayers: Number(e.currentTarget.value) })}
            >
              {range(
                Math.max(LIMITS.maxPlayers.min, view.players.length),
                LIMITS.maxPlayers.max,
              ).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label title="How many words the drawer picks from">
            Word count
            <select
              disabled={!isHost}
              value={st.wordChoices}
              onChange={(e) => patch({ wordChoices: Number(e.currentTarget.value) })}
            >
              {range(LIMITS.wordChoices.min, LIMITS.wordChoices.max).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label title="Most letters revealed during a turn">
            Hints
            <select
              disabled={!isHost || st.wordMode === "hidden"}
              value={st.wordMode === "hidden" ? 0 : st.hints}
              onChange={(e) => patch({ hints: Number(e.currentTarget.value) })}
            >
              {range(LIMITS.hints.min, LIMITS.hints.max).map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? "None" : n}
                </option>
              ))}
            </select>
          </label>
          <label title="Which words the drawer is offered">
            Difficulty
            <DifficultySelect
              settings={st}
              isHost={isHost}
              onChange={(diffs) => patch({ difficulties: diffs })}
            />
          </label>
          <label title="Hidden: guessers see no blanks or letter count">
            Word mode
            <select
              disabled={!isHost}
              value={st.wordMode}
              onChange={(e) => patch({ wordMode: e.currentTarget.value as WordMode })}
            >
              <option value="normal">Normal</option>
              <option value="hidden">Hidden</option>
            </select>
          </label>
        </div>
        {st.wordMode === "hidden" && (
          <p class="hint-text">Hidden: guessers see no blanks, letter count or hints.</p>
        )}

        <h3>Word packs</h3>
        <PackSelect
          settings={st}
          isHost={isHost}
          onToggle={togglePack}
          onSetAll={(packs) => patch({ packs })}
        />

        <h3>Custom words</h3>
        {isHost ? (
          <CustomWords view={view} patch={patch} />
        ) : (
          <p class="hint-text">
            {st.customWordCount > 0
              ? `${st.customWordCount} custom words${st.customOnly ? " (custom only)" : ""}.`
              : "None added."}
          </p>
        )}
      </section>

      <div class="start-row">
        <button class="btn ghost" type="button" onClick={onLeave}>
          Leave lobby
        </button>
        <p class="hint-text">
          {totalWords} words in play.{" "}
          {totalWords < MIN_WORDS_TO_START && <b>Need at least {MIN_WORDS_TO_START}.</b>}
          {connected < 2 && " Waiting for at least one more player."}
        </p>
        {isHost ? (
          <button
            class="btn primary big"
            disabled={connected < 2 || totalWords < MIN_WORDS_TO_START}
            onClick={() => send({ t: "start" })}
          >
            Start game
          </button>
        ) : (
          <p class="waiting">Waiting for the host to start...</p>
        )}
      </div>
    </div>
  );
}

function CustomWords({ view, patch }: { view: RoomView; patch: (p: SettingsPatch) => void }) {
  const st = view.settings;
  // Local draft, sent on blur: one settings message per edit, not per keystroke.
  const [draft, setDraft] = useState(st.customWordsText ?? "");
  useEffect(() => setDraft(st.customWordsText ?? ""), [st.customWordsText]);

  const parsed = draft.trim() ? parseCustomWords(draft) : [];

  return (
    <div class="custom-words">
      <textarea
        rows={3}
        placeholder="Comma or new-line separated, e.g. our dog Bruno, Goa trip, Dad's moustache"
        value={draft}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => draft !== (st.customWordsText ?? "") && patch({ customWordsText: draft })}
      />
      {parsed.length > 0 && (
        <div class="custom-word-preview" aria-label="Parsed custom words">
          {parsed.slice(0, 30).map((w) => (
            <span key={w} class="custom-word-tag">
              {w}
            </span>
          ))}
          {parsed.length > 30 && (
            <span class="custom-word-tag custom-word-more">+{parsed.length - 30} more</span>
          )}
        </div>
      )}
      <label class="inline">
        <input
          type="checkbox"
          checked={st.customOnly}
          onChange={(e) => patch({ customOnly: e.currentTarget.checked })}
        />
        Use custom words only ({st.customWordCount} saved)
      </label>
    </div>
  );
}

function InviteCard({ code }: { code: string }) {
  const [result, setResult] = useState<CopyResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const url = inviteUrl(code);
  const copy = async () => {
    if (!inputRef.current) return;
    setResult(await copyText(url, inputRef.current));
    setTimeout(() => setResult(null), 2500);
  };
  const share = () => navigator.share?.({ title: "Scribblemax", text: "Join my game!", url });
  return (
    <section class="card invite" aria-label="Invite friends">
      <h2>Invite friends</h2>
      <p class="code">
        Room code <b>{code}</b>
      </p>
      <div class="invite-row">
        <input
          ref={inputRef}
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="Invite link"
        />
        <button class="btn" onClick={copy}>
          {result === "copied"
            ? "Copied"
            : result === "selected"
              ? "Selected, copy it"
              : "Copy link"}
        </button>
        {"share" in navigator && (
          <button class="btn" onClick={share}>
            Share
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * Word packs as one dropdown: a summary line when closed, a scrolling
 * checklist when open. Seventeen packs as a grid took over the lobby,
 * especially on phones.
 */
function PackSelect(props: {
  settings: RoomView["settings"];
  isHost: boolean;
  onToggle: (id: PackId, on: boolean) => void;
  onSetAll: (packs: PackId[]) => void;
}) {
  const { settings: st, isHost, onToggle, onSetAll } = props;
  const ref = useRef<HTMLDetailsElement>(null);

  // Close when tapping anywhere outside the dropdown.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const d = ref.current;
      if (d?.open && !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const names = PACK_IDS.filter((id) => st.packs.includes(id)).map((id) => PACKS[id].label);
  const summary = st.customOnly
    ? "Custom words only"
    : names.length === 0
      ? "No packs chosen"
      : names.length <= 2
        ? names.join(", ")
        : `${names.slice(0, 2).join(", ")} +${names.length - 2} more`;
  const adultOn = !st.customOnly && st.packs.includes("nsfw");
  // "Select all" leaves the 18+ pack as it was: nobody should get adult words
  // from a bulk tick.
  const familyIds = PACK_IDS.filter((id) => !PACKS[id].adult);
  const allOn = familyIds.every((id) => st.packs.includes(id));
  const keepAdult = PACK_IDS.filter((id) => PACKS[id].adult && st.packs.includes(id));
  const toggleAll = () => onSetAll(allOn ? keepAdult : [...familyIds, ...keepAdult]);

  return (
    <details ref={ref} class={`pack-select ${st.customOnly ? "muted" : ""}`}>
      <summary aria-label={`Word packs: ${names.join(", ") || "none"}`}>
        <span class="pack-summary">{summary}</span>
        {adultOn && <span class="badge-18">18+</span>}
        <span class="chevron" aria-hidden="true" />
      </summary>
      <div class="pack-menu" role="group" aria-label="Word packs">
        <label class="pack pack-all">
          <input
            type="checkbox"
            disabled={!isHost || st.customOnly}
            checked={allOn}
            onChange={toggleAll}
          />
          <span>Select all</span>
        </label>
        {PACK_IDS.map((id) => {
          const pack = PACKS[id];
          return (
            <label key={id} class={`pack ${pack.adult ? "adult" : ""}`}>
              <input
                type="checkbox"
                disabled={!isHost || st.customOnly}
                checked={st.packs.includes(id)}
                onChange={(e) => onToggle(id, e.currentTarget.checked)}
              />
              <span>
                {pack.label}
                {pack.adult && <span class="badge-18">18+</span>}
              </span>
              <small>{packWords(id, st.difficulties).length}</small>
            </label>
          );
        })}
      </div>
    </details>
  );
}

function DifficultySelect(props: {
  settings: RoomView["settings"];
  isHost: boolean;
  onChange: (diffs: DifficultyLevel[]) => void;
}) {
  const { settings: st, isHost, onChange } = props;
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const d = ref.current;
      if (d?.open && !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const active =
    st.difficulties && st.difficulties.length > 0
      ? st.difficulties
      : st.difficulty && st.difficulty !== "mixed"
        ? [st.difficulty as DifficultyLevel]
        : [...DIFFICULTY_LEVELS];

  const summary = DIFFICULTY_LEVELS.filter((d) => active.includes(d))
    .map((d) => DIFFICULTY_LABELS[d])
    .join(", ");

  const toggle = (level: DifficultyLevel, on: boolean) => {
    if (!on) {
      if (active.length <= 1) return; // Keep at least one checked
      const next = active.filter((d) => d !== level);
      onChange(next);
    } else {
      const next = DIFFICULTY_LEVELS.filter((d) => active.includes(d) || d === level);
      onChange(next);
    }
  };

  return (
    <details ref={ref} class="difficulty-select">
      <summary aria-label={`Difficulty: ${summary}`}>
        <span class="difficulty-summary">{summary}</span>
        <span class="chevron" aria-hidden="true" />
      </summary>
      <div class="difficulty-menu" role="group" aria-label="Difficulty levels">
        {DIFFICULTY_LEVELS.map((lvl) => {
          const checked = active.includes(lvl);
          const count = st.customOnly
            ? 0
            : st.packs.reduce((n, id) => n + packWords(id, [lvl]).length, 0);
          return (
            <label key={lvl} class="diff-option">
              <input
                type="checkbox"
                aria-label={DIFFICULTY_LABELS[lvl]}
                disabled={!isHost || (checked && active.length <= 1)}
                checked={checked}
                onChange={(e) => toggle(lvl, e.currentTarget.checked)}
              />
              <span>{DIFFICULTY_LABELS[lvl]}</span>
              <small>{count}</small>
            </label>
          );
        })}
      </div>
    </details>
  );
}
