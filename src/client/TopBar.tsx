import { useEffect, useState } from "preact/hooks";
import type { RoomView } from "../shared/protocol";

/** Round counter, the word (or its blanks), and the countdown. */
export function TopBar({ view, clockOffset }: { view: RoomView; clockOffset: number }) {
  const secondsLeft = useCountdown(view.phaseEndsAt, clockOffset);
  const isDrawer = view.you === view.drawerId;
  const drawer = view.players.find((p) => p.id === view.drawerId);

  let center = "";
  let label = "";
  if (view.phase === "drawing") {
    // A null hint for a guesser means hidden mode: not even the length shows.
    center = view.word ?? view.hint ?? "?";
    label = isDrawer
      ? "Draw this"
      : view.word
        ? "You got it"
        : view.hint === null
          ? "Guess the hidden word"
          : "Guess this";
  } else if (view.phase === "choosing") {
    label = isDrawer ? "Pick a word" : `${drawer?.name ?? "Someone"} is choosing`;
  } else if (view.phase === "turnEnd") {
    center = view.word ?? "";
    label = "The word was";
  } else if (view.phase === "gameOver") {
    label = "Game over";
  } else if (view.phase === "lobby") {
    label = `Room ${view.code}`;
    center = "Waiting in the lobby";
  }
  const isHint = view.phase === "drawing" && !view.word && view.hint !== null;
  const letters = [...center].filter((c) => c !== " ").length;

  return (
    <header class="topbar">
      <div class="round">
        {view.round > 0 && view.phase !== "gameOver" && (
          <>
            Round <b>{view.round}</b> of {view.settings.rounds}
          </>
        )}
      </div>
      <div class="word-area">
        <span class="word-label">{label}</span>
        {center && (
          <span
            class={`word ${view.phase === "lobby" ? "word-small" : ""}`}
            aria-label={isHint ? `${letters} letters: ${center}` : center}
          >
            {isHint ? (
              // One box per character, so "____" reads as four blanks, not one
              // line; grouped per word, so a long phrase wraps between words.
              center.split(" ").map((word, w) => (
                <span key={w} class="hint-word">
                  {[...word].map((ch, i) =>
                    // A blank is a drawn bar, not an "_" glyph: in the
                    // handwritten font, adjacent underscores touch.
                    ch === "_" ? (
                      <span key={i} class="ch blank" />
                    ) : (
                      <span key={i} class="ch">
                        {ch}
                      </span>
                    ),
                  )}
                </span>
              ))
            ) : (
              <span class="spaced">{center}</span>
            )}
            {isHint && <sup class="letter-count">{letters}</sup>}
          </span>
        )}
      </div>
      <div class={`timer ${secondsLeft !== null && secondsLeft <= 10 ? "urgent" : ""}`}>
        {secondsLeft !== null && <span aria-label="Seconds left">{secondsLeft}</span>}
      </div>
    </header>
  );
}

/** Whole seconds until `endsAt` (server time), updated 4 times a second. */
function useCountdown(endsAt: number | null, clockOffset: number): number | null {
  const compute = () =>
    endsAt === null ? null : Math.max(0, Math.ceil((endsAt - (Date.now() + clockOffset)) / 1000));
  const [left, setLeft] = useState(compute);
  useEffect(() => {
    setLeft(compute());
    if (endsAt === null) return;
    const id = setInterval(() => setLeft(compute()), 250);
    return () => clearInterval(id);
    // compute closes over exactly these two values.
  }, [endsAt, clockOffset]);
  return left;
}
