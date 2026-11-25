// Floating reactions and Like/Dislike ratings for the drawing board.
import { useEffect, useState } from "preact/hooks";
import { REACTION_EMOJIS, VOTES, type Reaction } from "../shared/protocol";
import type { RoomHandle } from "./useRoom";
import { playReaction } from "./sound";
import { SmileIcon, ThumbsDownIcon, ThumbsUpIcon } from "./Icons";

interface Props {
  room: RoomHandle;
  canDraw: boolean;
}

interface FloatingEmoji {
  id: number;
  emoji: Reaction;
  left: number;
}

const [LIKE, DISLIKE] = VOTES;

export function Reactions({ room, canDraw }: Props) {
  const [floating, setFloating] = useState<FloatingEmoji[]>([]);
  /** The bar starts folded into one button, so it does not cover the drawing. */
  const [open, setOpen] = useState(false);
  /** Player id -> their latest vote, so repeated taps count once. */
  const [votes, setVotes] = useState<Record<string, Reaction>>({});
  const count = (vote: Reaction) => Object.values(votes).filter((v) => v === vote).length;
  const likes = count(LIKE);
  const dislikes = count(DISLIKE);
  const myVote = room.view ? votes[room.view.you] : undefined;

  // Votes last one turn. Not keyed on the word: hints change it mid-turn.
  const choosing = room.view?.phase === "choosing";
  useEffect(() => {
    setVotes({});
    setOpen(false);
  }, [choosing, room.view?.round, room.view?.drawerId]);

  useEffect(() => {
    return room.onReaction(({ fromId, emoji }) => {
      playReaction();
      if (emoji === LIKE || emoji === DISLIKE) setVotes((v) => ({ ...v, [fromId]: emoji }));

      const id = Date.now() + Math.random();
      // Randomize starting x position around 70-90% of board width
      const left = 65 + Math.random() * 25;
      setFloating((prev) => [...prev.slice(-15), { id, emoji, left }]);

      setTimeout(() => {
        setFloating((prev) => prev.filter((item) => item.id !== id));
      }, 1800);
    });
  }, [room.onReaction]);

  const isDrawingPhase = room.view?.phase === "drawing";
  if (!isDrawingPhase && room.view?.phase !== "turnEnd") return null;

  return (
    <div class="reactions-layer" aria-label="Reactions">
      {/* Floating particles */}
      <div class="floating-container" aria-hidden="true">
        {floating.map((f) => (
          <span key={f.id} class="floating-emoji" style={{ left: `${f.left}%` }}>
            {f.emoji}
          </span>
        ))}
      </div>

      {/* Live rating badge on the board */}
      {(likes > 0 || dislikes > 0) && (
        <div class="rating-badge" title="Drawing rating">
          <span class="rating-item rating-like">👍 {likes}</span>
          <span class="rating-item rating-dislike">👎 {dislikes}</span>
        </div>
      )}

      {/* Reaction bar for guessers / spectators (drawer doesn't need to react to own drawing) */}
      {!canDraw && isDrawingPhase && !open && (
        <button
          type="button"
          class="reaction-toggle"
          aria-label="React to the drawing"
          aria-expanded={false}
          onClick={() => setOpen(true)}
        >
          <SmileIcon />
        </button>
      )}
      {!canDraw && isDrawingPhase && open && (
        <div class="reaction-bar" role="toolbar" aria-label="React to drawing">
          <button
            type="button"
            class={`reaction-btn vote-btn ${myVote === LIKE ? "active" : ""}`}
            title="Like drawing"
            aria-label="Like drawing"
            onClick={() => room.react(LIKE)}
          >
            <ThumbsUpIcon />
          </button>
          <button
            type="button"
            class={`reaction-btn vote-btn ${myVote === DISLIKE ? "active" : ""}`}
            title="Dislike drawing"
            aria-label="Dislike drawing"
            onClick={() => room.react(DISLIKE)}
          >
            <ThumbsDownIcon />
          </button>
          <div class="reaction-divider" />
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              class="reaction-btn emoji-btn"
              title={`React ${emoji}`}
              aria-label={`React ${emoji}`}
              onClick={() => room.react(emoji)}
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            class="reaction-btn reaction-close"
            aria-label="Hide reactions"
            aria-expanded={true}
            onClick={() => setOpen(false)}
          >
            x
          </button>
        </div>
      )}
    </div>
  );
}
