import { useEffect, useRef, useState } from "preact/hooks";
import type { RoomView } from "../shared/protocol";
import { MoonIcon, SoundOffIcon, SoundOnIcon, SunIcon } from "./Icons";
import { isMuted, onMuteChange, playTick, toggleMuted } from "./sound";
import { isDark, onThemeChange, toggleTheme } from "./theme";

/** Round counter, the word (or its blanks), controls, and the countdown. */
export function TopBar({ view, clockOffset }: { view: RoomView; clockOffset: number }) {
  const secondsLeft = useCountdown(view.phaseEndsAt, clockOffset);
  const isDrawer = view.you === view.drawerId;
  const drawer = view.players.find((p) => p.id === view.drawerId);

  const [soundOn, setSoundOn] = useState(!isMuted());
  const [dark, setDark] = useState(isDark());

  useEffect(() => {
    return onMuteChange((muted) => setSoundOn(!muted));
  }, []);

  useEffect(() => {
    return onThemeChange(() => setDark(isDark()));
  }, []);

  // Tick during the final 10 seconds of drawing
  const lastTick = useRef<number | null>(null);
  useEffect(() => {
    if (view.phase !== "drawing") {
      lastTick.current = null;
      return;
    }
    if (
      secondsLeft !== null &&
      secondsLeft <= 10 &&
      secondsLeft > 0 &&
      secondsLeft !== lastTick.current
    ) {
      lastTick.current = secondsLeft;
      playTick();
    }
  }, [secondsLeft, view.phase]);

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
          ? `${drawer?.name ? `${drawer.name} is drawing` : "Someone is drawing"} - Guess this (hidden)`
          : `${drawer?.name ? `${drawer.name} is drawing` : "Someone is drawing"} - Guess this`;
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
  // About how many em the word takes on one line. The CSS shrinks the font
  // so the whole thing fits the top bar instead of wrapping onto two lines.
  const fitEm = isHint ? [...center].length * 0.7 + 1 : [...center].length * 0.7 + 0.5;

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
            style={{ "--fit-em": fitEm }}
            aria-label={isHint ? `${letters} letters: ${center}` : center}
          >
            {isHint ? (
              // One box per character, so "____" reads as four blanks, not one
              // line; grouped per word, with a gap between words.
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
      <div class="topbar-controls">
        <button
          type="button"
          class="topbar-btn"
          title={soundOn ? "Mute sound" : "Unmute sound"}
          aria-label={soundOn ? "Mute sound" : "Unmute sound"}
          onClick={() => {
            const muted = toggleMuted();
            setSoundOn(!muted);
          }}
        >
          {soundOn ? <SoundOnIcon /> : <SoundOffIcon />}
        </button>
        <button
          type="button"
          class="topbar-btn"
          title={dark ? "Switch to light mode" : "Switch to dark mode"}
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          onClick={() => {
            toggleTheme();
            setDark(isDark());
          }}
        >
          {dark ? <SunIcon /> : <MoonIcon />}
        </button>
        <div class={`timer ${secondsLeft !== null && secondsLeft <= 10 ? "urgent" : ""}`}>
          {secondsLeft !== null && <span aria-label="Seconds left">{secondsLeft}</span>}
        </div>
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
