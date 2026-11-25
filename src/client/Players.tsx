import type { ClientMessage, RoomView } from "../shared/protocol";
import { Avatar } from "./Avatar";
import { HeadsetIcon, MicOffIcon } from "./Icons";
import type { VoiceHandle } from "./voice";

interface Props {
  view: RoomView;
  send: (m: ClientMessage) => void;
  voice: VoiceHandle;
}

/** Sidebar of players, ranked by score once the game has started. */
export function Players({ view, send, voice }: Props) {
  const isHost = view.you === view.hostId;
  const ranked =
    view.phase === "lobby" ? view.players : [...view.players].sort((a, b) => b.score - a.score);
  return (
    <ol class="players" aria-label="Players">
      {ranked.map((p) => {
        const tags = [
          p.id === view.hostId && "host",
          p.id === view.drawerId && view.phase !== "lobby" && "drawing",
          p.guessed && "guessed",
          !p.connected && "away",
        ].filter(Boolean) as string[];
        return (
          <li
            key={p.id}
            data-voice={p.voice}
            data-voice-link={voice.links[p.id]}
            class={[
              "player",
              p.id === view.you && "me",
              p.guessed && "guessed",
              !p.connected && "away",
              p.id === view.drawerId && view.phase !== "lobby" && "drawing",
              voice.speaking.has(p.id) && "speaking",
              voice.links[p.id] === "failed" && "voice-failed",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <Avatar avatar={p.avatar} size={36} />
            {p.voice !== "off" && (
              <span
                class="voice-badge"
                title={p.voice === "muted" ? "In voice, muted" : "In voice"}
                aria-label={p.voice === "muted" ? "In voice, muted" : "In voice"}
              >
                {p.voice === "muted" ? <MicOffIcon /> : <HeadsetIcon />}
              </span>
            )}
            <div class="player-text">
              <span class="player-name">
                {p.name}
                {p.id === view.you && <span class="you"> (you)</span>}
                {p.id === view.hostId && (
                  <span class="badge-role badge-host" title="Room host" aria-label="Host">
                    👑
                  </span>
                )}
                {p.id === view.drawerId && view.phase !== "lobby" && (
                  <span
                    class="badge-role badge-drawer"
                    title="Currently drawing"
                    aria-label="Drawing"
                  >
                    ✏️
                  </span>
                )}
                {p.guessed && (
                  <span
                    class="badge-role badge-guessed"
                    title="Guessed correctly!"
                    aria-label="Guessed"
                  >
                    ✓
                  </span>
                )}
              </span>
              <span class="player-tags">{tags.join(" / ")}</span>
            </div>
            {view.phase !== "lobby" && <span class="score">{p.score}</span>}
            {isHost && p.id !== view.you && (
              <button
                class="kick"
                title={`Kick ${p.name}`}
                aria-label={`Kick ${p.name}`}
                onClick={() => {
                  if (window.confirm(`Kick ${p.name} from the room?`)) {
                    send({ t: "kick", playerId: p.id });
                  }
                }}
              >
                x
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
