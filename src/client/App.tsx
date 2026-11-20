// Screens and routing. Two routes:
//   /          home: make a profile, create a room or join by code
//   /r/CODE    a room: join card first, then the game
import { useEffect, useState } from "preact/hooks";
import type { RoomInfo } from "../shared/protocol";
import { isRoomCode, normalizeRoomCode } from "../shared/roomCode";
import { createRoom, getRoomInfo } from "./api";
import { hasEntered, loadProfile, markEntered, type Profile } from "./identity";
import { ProfileForm } from "./ProfileForm";
import { RoomScreen } from "./RoomScreen";

function usePath(): [string, (to: string) => void] {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const onPop = () => setPath(location.pathname);
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  const navigate = (to: string) => {
    history.pushState(null, "", to);
    setPath(to);
  };
  return [path, navigate];
}

export function App() {
  const [path, navigate] = usePath();
  const roomMatch = path.match(/^\/r\/([^/]+)\/?$/);
  if (roomMatch) {
    const code = normalizeRoomCode(decodeURIComponent(roomMatch[1]!));
    return <RoomRoute key={code} code={code} goHome={() => navigate("/")} />;
  }
  return <Home onEnterRoom={(code) => navigate(`/r/${code}`)} />;
}

function Home({ onEnterRoom }: { onEnterRoom: (code: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const code = await createRoom();
      markEntered(code); // the creator skips the join card
      onEnterRoom(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const join = (e: Event) => {
    e.preventDefault();
    const code = normalizeRoomCode(joinCode);
    if (!isRoomCode(code)) return setError("Room codes are 6 letters and numbers.");
    onEnterRoom(code);
  };

  return (
    <main class="home">
      <Logo />
      <p class="tagline">Draw it. Guess it. Laugh about it.</p>
      <div class="card home-card">
        <ProfileForm
          initial={loadProfile()}
          submitLabel="Create a room"
          busy={busy}
          onSubmit={create}
        />
        <div class="divider">or join a friend</div>
        <form class="join-code" onSubmit={join}>
          <input
            value={joinCode}
            onInput={(e) => setJoinCode(e.currentTarget.value)}
            placeholder="Room code"
            aria-label="Room code"
            autoCapitalize="characters"
            maxLength={8}
          />
          <button class="btn" type="submit">
            Join
          </button>
        </form>
        {error && <p class="error">{error}</p>}
      </div>
      <HowToPlay />
    </main>
  );
}

function RoomRoute({ code, goHome }: { code: string; goHome: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(() =>
    hasEntered(code) ? loadProfile() : null,
  );
  const [info, setInfo] = useState<RoomInfo | null | "loading" | "error">("loading");

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isRoomCode(code)) return setInfo(null);
    setInfo("loading");
    getRoomInfo(code)
      .then(setInfo)
      .catch((err) => {
        console.error("room info failed", err);
        setInfo("error");
      });
  }, [code, attempt]);

  if (profile) return <RoomScreen code={code} profile={profile} goHome={goHome} />;

  return (
    <main class="home">
      <Logo />
      <div class="card home-card">
        {info === "loading" && <p>Looking up room {code}...</p>}
        {info === "error" && (
          <>
            <p class="error">Could not reach the server. Check your connection.</p>
            <button class="btn" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </>
        )}
        {info === null && (
          <>
            <p class="error">Room {code} does not exist or has expired.</p>
            <button class="btn" onClick={goHome}>
              Make a new room
            </button>
          </>
        )}
        {info && typeof info === "object" && (
          <>
            <h2 class="join-title">
              Join room <b>{info.code}</b>
              {info.adult && (
                <span class="badge-18" title="This room uses the NSFW word pack">
                  18+
                </span>
              )}
            </h2>
            <p class="hint-text">
              {info.players} of {info.maxPlayers} players here
              {info.phase !== "lobby" && ", game in progress"}.
              {info.adult && " The host turned on adult words."}
            </p>
            {info.players >= info.maxPlayers ? (
              <p class="error">This room is full.</p>
            ) : (
              <ProfileForm
                initial={loadProfile()}
                submitLabel="Join game"
                onSubmit={(p) => {
                  markEntered(code);
                  setProfile(p);
                }}
              />
            )}
          </>
        )}
      </div>
    </main>
  );
}

export function Logo() {
  return (
    <h1 class="logo">
      <span>Scribble</span>
      <span>max</span>
    </h1>
  );
}

function HowToPlay() {
  return (
    <section class="card how">
      <h2>How to play</h2>
      <ol>
        <li>Create a room and send the invite link to your friends.</li>
        <li>Each turn one player picks a word and draws it.</li>
        <li>Everyone else types guesses in the chat. Faster guesses score more.</li>
        <li>The drawer scores when people guess. Most points after the last round wins.</li>
      </ol>
    </section>
  );
}
