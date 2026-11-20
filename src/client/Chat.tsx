import { useEffect, useRef, useState } from "preact/hooks";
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
}

/** Chat doubles as the guess box: any message that matches the word scores. */
export function Chat({ view, lines, send }: Props) {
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
      <form class="chat-form" onSubmit={submit}>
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
