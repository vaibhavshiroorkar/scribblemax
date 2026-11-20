// Cards shown on top of the board between drawing phases.
import type { ClientMessage, RoomView, TurnEndReason } from "../shared/protocol";
import { Avatar } from "./Avatar";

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
          {view.wordChoices.map((w, i) => (
            <button key={w} class="btn choice" onClick={() => send({ t: "choose", index: i })}>
              {w}
            </button>
          ))}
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
  const points = view.turnPoints ?? {};
  const rows = view.players
    .map((p) => ({ p, pts: points[p.id] ?? 0 }))
    .sort((a, b) => b.pts - a.pts);
  return (
    <div class="overlay">
      <div class="overlay-card">
        <p class="overlay-sub">{view.turnEndReason ? REASONS[view.turnEndReason] : ""}</p>
        {view.word && (
          <p class="overlay-title">
            The word was <span class="reveal">{view.word}</span>
          </p>
        )}
        <ul class="turn-points">
          {rows.map(({ p, pts }) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <b class={pts > 0 ? "plus" : ""}>{pts > 0 ? `+${pts}` : "0"}</b>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function GameOver({ view, send, onLeave }: Props) {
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
