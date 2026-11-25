// Cards shown on top of the board between drawing phases.
import { useEffect, useState } from "preact/hooks";
import type { ClientMessage, RoomView, TurnEndReason } from "../shared/protocol";
import { DIFFICULTY_LABELS } from "../shared/difficulty";
import { offeredDifficulty } from "../shared/words";
import { Avatar } from "./Avatar";
import { exportDrawing } from "./Canvas";
import { DownloadIcon } from "./Icons";
import { launchConfetti } from "./confetti";
import { playGameOver } from "./sound";

interface Props {
  view: RoomView;
  send: (m: ClientMessage) => void;
  onLeave?: () => void;
}

export function BoardOverlay({ view, send, onLeave }: Props) {
  if (view.phase === "choosing") return <Choosing view={view} send={send} />;
  if (view.phase === "turnEnd") return <TurnEnd view={view} />;
  if (view.phase === "gameOver") return <GameOver view={view} send={send} onLeave={onLeave} />;
  return null;
}

function Choosing({ view, send }: Props) {
  const drawer = view.players.find((p) => p.id === view.drawerId);
  if (!view.wordChoices) {
    return (
      <div class="overlay">
        <div class="overlay-card">
          {drawer && <Avatar avatar={drawer.avatar} size={64} />}
          <p class="overlay-title">{drawer?.name ?? "Someone"} is choosing a word...</p>
        </div>
      </div>
    );
  }
  return (
    <div class="overlay">
      <div class="overlay-card">
        <p class="overlay-title">Choose a word to draw</p>
        <div class="choices">
          {view.wordChoices.map((w, i) => {
            const diff = offeredDifficulty(w, view.settings);
            return (
              <button
                key={w}
                class="btn choice"
                data-word={w}
                onClick={() => send({ t: "choose", index: i })}
              >
                <span class="choice-text">{w}</span>
                <span class={`diff-badge diff-${diff}`}>{DIFFICULTY_LABELS[diff]}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const REASONS: Record<TurnEndReason, string> = {
  time: "Time's up!",
  allGuessed: "Everyone got it!",
  drawerLeft: "The drawer left.",
};

function TurnEnd({ view }: { view: RoomView }) {
  const [minimized, setMinimized] = useState(false);
  const points = view.turnPoints ?? {};
  const rows = view.players
    .map((p) => ({ p, pts: points[p.id] ?? 0 }))
    .sort((a, b) => b.pts - a.pts);

  let guesserRank = 0;
  const downloadName = view.word
    ? `scribblemax-${view.word.toLowerCase().replace(/\s+/g, "-")}.png`
    : "scribblemax-drawing.png";

  if (minimized) {
    return (
      <div class="overlay overlay-minimized">
        <button type="button" class="btn overlay-toggle-btn" onClick={() => setMinimized(false)}>
          👁️ View scores
        </button>
      </div>
    );
  }

  return (
    <div class="overlay">
      <div class="overlay-card turn-end-card">
        <div class="overlay-header-actions">
          <button
            type="button"
            class="btn ghost btn-sm"
            onClick={() => setMinimized(true)}
            title="View drawing beneath"
          >
            👁️ View drawing
          </button>
          <button
            type="button"
            class="btn ghost btn-sm"
            onClick={() => exportDrawing(downloadName)}
            title="Save drawing as PNG"
          >
            <DownloadIcon /> Save
          </button>
        </div>
        <p class="overlay-sub">{view.turnEndReason ? REASONS[view.turnEndReason] : ""}</p>
        {view.word && (
          <p class="overlay-title">
            The word was <span class="reveal">{view.word}</span>
          </p>
        )}
        <ul class="turn-points">
          {rows.map(({ p, pts }) => {
            const isDrawer = p.id === view.drawerId;
            let speedBadge = "";
            if (!isDrawer && pts > 0) {
              guesserRank++;
              if (guesserRank === 1) speedBadge = "⚡ 1st";
              else if (guesserRank === 2) speedBadge = "🥈 2nd";
              else if (guesserRank === 3) speedBadge = "🥉 3rd";
            }
            return (
              <li key={p.id}>
                <span class="player-entry">
                  {p.name}
                  {isDrawer && <span class="role-pill">Drawer</span>}
                  {speedBadge && <span class="speed-badge">{speedBadge}</span>}
                </span>
                <b class={pts > 0 ? "plus" : ""}>{pts > 0 ? `+${pts}` : "0"}</b>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function GameOver({ view, send, onLeave }: Props) {
  useEffect(() => {
    launchConfetti(90);
    playGameOver();
  }, []);

  const ranked = [...view.players].sort((a, b) => b.score - a.score);
  const podium = ranked.slice(0, 3);
  return (
    <div class="overlay">
      <div class="overlay-card">
        <p class="overlay-title">Final scores</p>
        <ol class="podium">
          {podium.map((p, i) => (
            <li key={p.id} class={`place place-${i + 1}`}>
              <Avatar avatar={p.avatar} size={i === 0 ? 72 : 56} />
              <span class="place-name">{p.name}</span>
              <span class="place-score">{p.score}</span>
              <span class="place-rank">{i + 1}</span>
            </li>
          ))}
        </ol>
        {ranked.length > 3 && (
          <ol class="rest" start={4}>
            {ranked.slice(3).map((p) => (
              <li key={p.id}>
                {p.name} <b>{p.score}</b>
              </li>
            ))}
          </ol>
        )}
        {/* Anyone can take the room back to the lobby, so nobody waits on the host. */}
        <div class="overlay-actions">
          <button class="btn primary big" onClick={() => send({ t: "playAgain" })}>
            Back to lobby
          </button>
          <button
            type="button"
            class="btn ghost"
            onClick={() => exportDrawing("scribblemax-final.png")}
          >
            <DownloadIcon /> Save drawing
          </button>
          {onLeave && (
            <button class="btn ghost" onClick={onLeave}>
              Leave
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
