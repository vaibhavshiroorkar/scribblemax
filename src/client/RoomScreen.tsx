import { BoardOverlay } from "./Overlays";
import { Canvas } from "./Canvas";
import { Chat } from "./Chat";
import { Lobby } from "./Lobby";
import { Players } from "./Players";
import { TopBar } from "./TopBar";
import type { Profile } from "./identity";
import { useRoom, type Status } from "./useRoom";
import { useAppHeight } from "./viewport";
import { useWakeLock } from "./wakeLock";

const STATUS_TEXT: Partial<Record<Status, string>> = {
  connecting: "Connecting...",
  reconnecting: "Connection lost. Reconnecting...",
};

const END_TEXT: Partial<Record<Status, string>> = {
  kicked: "The host removed you from this room.",
  replaced: "You opened this room in another tab. This tab is now idle.",
  gone: "This room has closed.",
};

export function RoomScreen(props: { code: string; profile: Profile; goHome: () => void }) {
  const room = useRoom(props.code, props.profile);
  const { view, status, error, send } = room;
  useAppHeight();
  useWakeLock(!!view && view.phase !== "lobby");

  const ended = END_TEXT[status];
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
          <TopBar view={view} clockOffset={room.clockOffset} />
          <div class={`room-grid phase-${view.phase}`}>
            <aside class="side">
              <Players view={view} send={send} />
            </aside>
            <section class="stage">
              {view.phase === "lobby" ? (
                <Lobby view={view} send={send} />
              ) : (
                <div class="board-wrap">
                  <Canvas
                    room={room}
                    canDraw={view.phase === "drawing" && view.drawerId === view.you}
                  />
                  <BoardOverlay view={view} send={send} />
                </div>
              )}
            </section>
            <Chat view={view} lines={room.chat} send={send} />
          </div>
        </>
      )}
    </div>
  );
}
