import { useEffect, useRef, useState } from "preact/hooks";
import { HeadsetIcon, LeaveVoiceIcon, MicIcon, MicOffIcon } from "./Icons";
import type { VoiceHandle } from "./voice";
import {
  CHAT_MAX_LENGTH,
  type ChatLine,
  type ClientMessage,
  type RoomView,
} from "../shared/protocol";

interface Props {
  view: RoomView;
  lines: ChatLine[];
  send: (m: ClientMessage) => void;
  voice: VoiceHandle;
}

/** Chat doubles as the guess box: any message that matches the word scores. */
export function Chat({ view, lines, send, voice }: Props) {
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  // Stick to the bottom as lines arrive.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length]);

  const me = view.players.find((p) => p.id === view.you);
  const drawing = view.phase === "drawing";
  const isDrawer = view.you === view.drawerId;
  const placeholder = !drawing
    ? "Say something"
    : isDrawer
      ? "Only players who guessed can see this"
      : me?.guessed
        ? "Chat with the others who got it"
        : "Type your guess";

  const submit = (e: Event) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    send({ t: "chat", text: t });
    setText("");
  };

  return (
    <section class="chat" aria-label="Chat">
      <div class="chat-lines" ref={listRef} aria-live="polite">
        {lines.map((l, i) => (
          // Text is rendered as text, never as HTML: chat is untrusted input.
          <p key={i} class={`line line-${l.kind}`}>
            {l.fromName && l.kind !== "correct" && <b>{l.fromName}: </b>}
            {l.text}
          </p>
        ))}
      </div>
      <VoiceNotice view={view} voice={voice} />
      <form class="chat-form" onSubmit={submit}>
        <VoiceControls voice={voice} />
        <input
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
          maxLength={CHAT_MAX_LENGTH}
          placeholder={placeholder}
          aria-label={placeholder}
          autoComplete="off"
          // Phone keyboards would "correct" a near-miss guess into a word
          // the player did not mean, or capitalise it. Turn all of that off.
          autoCorrect="off"
          autoCapitalize="off"
          spellcheck={false}
          enterKeyHint="send"
        />
      </form>
    </section>
  );
}

/** Join voice; once in, mute and leave. Sits left of the guess box. */
function VoiceControls({ voice }: { voice: VoiceHandle }) {
  if (voice.mode === "off") {
    return (
      <button
        type="button"
        class="voice-btn"
        aria-label="Join voice chat"
        title="Join voice chat"
        onClick={() => void voice.join()}
      >
        <HeadsetIcon />
      </button>
    );
  }
  const muted = voice.mode === "muted";
  return (
    <>
      <button
        type="button"
        class={`voice-btn ${muted ? "muted" : "live"}`}
        aria-label={muted ? "Unmute microphone" : "Mute microphone"}
        aria-pressed={muted}
        title={muted ? "Unmute" : "Mute"}
        onClick={() => voice.setMuted(!muted)}
      >
        {muted ? <MicOffIcon /> : <MicIcon />}
      </button>
      <button
        type="button"
        class="voice-btn leave"
        aria-label="Leave voice chat"
        title="Leave voice chat"
        onClick={voice.leave}
      >
        <LeaveVoiceIcon />
      </button>
    </>
  );
}

/** Microphone errors, and players we cannot reach, in plain words. */
function VoiceNotice({ view, voice }: { view: RoomView; voice: VoiceHandle }) {
  const unreachable = view.players.filter((p) => voice.failed.includes(p.id)).map((p) => p.name);
  const text = voice.error
    ? voice.error
    : unreachable.length > 0
      ? `Voice can't reach ${unreachable.join(", ")}. ${
          voice.relay
            ? "Their network may be blocking it."
            : "Their network needs a relay, which isn't set up yet."
        }`
      : null;
  if (!text) return null;
  return (
    <p class="voice-notice" role="status">
      {text}
      {voice.error && (
        <button type="button" class="link" onClick={voice.clearError}>
          OK
        </button>
      )}
    </p>
  );
}
