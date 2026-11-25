import { useEffect, useRef } from "preact/hooks";
import { BoardOverlay } from "./Overlays";
import { Canvas } from "./Canvas";
import { Chat } from "./Chat";
import { Lobby } from "./Lobby";
import { Players } from "./Players";
import { Reactions } from "./Reactions";
import { TopBar } from "./TopBar";
import { forgetRoom, type Profile } from "./identity";
import { launchConfetti } from "./confetti";
import { playCorrect, playTurnStart } from "./sound";
import { useRoom, type Status } from "./useRoom";
import { useAppHeight } from "./viewport";
import { useWakeLock } from "./wakeLock";
import { useVoice } from "./voice";

const STATUS_TEXT: Partial<Record<Status, string>> = {
  connecting: "Connecting...",
  reconnecting: "Connection lost. Reconnecting...",
};

const END_TEXT: Partial<Record<Status, string>> = {
  kicked: "The host removed you from this room.",
  replaced: "You opened this room in another tab. This tab is now idle.",
  gone: "This room has closed or expired.",
};

export function RoomScreen(props: { code: string; profile: Profile; goHome: () => void }) {
  const room = useRoom(props.code, props.profile);
  const { view, status, error, send } = room;
  useAppHeight();
  const voice = useVoice(room);
  useWakeLock(!!view && view.phase !== "lobby");

  const ended = status === "refused" ? (room.refusal ?? "Could not join.") : END_TEXT[status];

  /** Leave on purpose: the server frees the seat, then we go home. */
  const leave = () => {
    send({ t: "leave" });
    forgetRoom(props.code);
    props.goHome();
  };

  // Android can buzz and play audio when it is your turn to pick a word
  const myTurn = view?.phase === "choosing" && view.drawerId === view.you;
  useEffect(() => {
    if (myTurn) {
      navigator.vibrate?.([120, 80, 120]);
      playTurnStart();
    }
  }, [myTurn]);

  // Play sound when someone guesses correctly, and shower confetti for yourself
  const lastLineRef = useRef<unknown>(null);
  useEffect(() => {
    const latest = room.chat.at(-1);
    if (!latest || latest === lastLineRef.current) return;
    lastLineRef.current = latest;
    if (latest.kind === "correct") {
      playCorrect();
      if (view && latest.fromId === view.you) {
        launchConfetti(45);
      }
    }
  }, [room.chat, view]);

  if (ended) {
    return (
      <main class="home">
        <div class="card home-card">
          <p>{ended}</p>
          <button class="btn primary" onClick={props.goHome}>
            Back to home
          </button>
        </div>
      </main>
    );
  }

  const banner = STATUS_TEXT[status];
  return (
    <div
      class={[
        "room",
        view && view.phase !== "lobby" ? "in-game" : "in-lobby",
        view && view.phase === "drawing" && view.drawerId === view.you ? "is-drawer" : "",
      ].join(" ")}
    >
      {banner && <div class="banner">{banner}</div>}
      {error && (
        <div class="toast" role="alert">
          {error}
        </div>
      )}
      {!view ? (
        <p class="loading">Joining room {props.code}...</p>
      ) : (
        <>
          <div class={`room-grid phase-${view.phase}`}>
            <TopBar view={view} clockOffset={room.clockOffset} />
            <aside class="side">
              <Players view={view} send={send} voice={voice} />
            </aside>
            <section class="stage">
              {view.phase === "lobby" ? (
                <Lobby view={view} send={send} onLeave={leave} />
              ) : (
                <div class="board-wrap">
                  <Canvas
                    room={room}
                    canDraw={view.phase === "drawing" && view.drawerId === view.you}
                  >
                    <Reactions
                      room={room}
                      canDraw={view.phase === "drawing" && view.drawerId === view.you}
                    />
                    <BoardOverlay view={view} send={send} onLeave={leave} />
                  </Canvas>
                </div>
              )}
            </section>
            <Chat view={view} lines={room.chat} send={send} voice={voice} />
          </div>
        </>
      )}
    </div>
  );
}
