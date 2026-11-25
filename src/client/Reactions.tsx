// Floating reactions and Like/Dislike ratings for the drawing board.
import { useEffect, useState } from "preact/hooks";
import type { RoomHandle } from "./useRoom";
import { playReaction } from "./sound";
import { ThumbsDownIcon, ThumbsUpIcon } from "./Icons";

interface Props {
  room: RoomHandle;
  canDraw: boolean;
}

interface FloatingEmoji {
  id: number;
  emoji: string;
  left: number;
}

const REACTION_EMOJIS = ["😂", "🔥", "❤️", "😮"];

export function Reactions({ room, canDraw }: Props) {
  const [floating, setFloating] = useState<FloatingEmoji[]>([]);
  const [likes, setLikes] = useState(0);
  const [dislikes, setDislikes] = useState(0);
  const [myVote, setMyVote] = useState<"like" | "dislike" | null>(null);

  // Reset rating on new turn or when word changes
  const roundWord = room.view?.word ?? room.view?.hint;
  useEffect(() => {
    setLikes(0);
    setDislikes(0);
    setMyVote(null);
  }, [roundWord, room.view?.drawerId]);

  useEffect(() => {
    return room.onReaction(({ emoji }) => {
      playReaction();
      if (emoji === "👍") {
        setLikes((n) => n + 1);
      } else if (emoji === "👎") {
        setDislikes((n) => n + 1);
      }

      const id = Date.now() + Math.random();
      // Randomize starting x position around 70-90% of board width
      const left = 65 + Math.random() * 25;
      setFloating((prev) => [...prev.slice(-15), { id, emoji, left }]);

      setTimeout(() => {
        setFloating((prev) => prev.filter((item) => item.id !== id));
      }, 1800);
    });
  }, [room.onReaction]);

  const sendReaction = (emoji: string) => {
    room.react(emoji);
    if (emoji === "👍") setMyVote("like");
    if (emoji === "👎") setMyVote("dislike");
  };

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
      {!canDraw && isDrawingPhase && (
        <div class="reaction-bar" role="toolbar" aria-label="React to drawing">
          <button
            type="button"
            class={`reaction-btn vote-btn ${myVote === "like" ? "active" : ""}`}
            title="Like drawing"
            aria-label="Like drawing"
            onClick={() => sendReaction("👍")}
          >
            <ThumbsUpIcon />
          </button>
          <button
            type="button"
            class={`reaction-btn vote-btn ${myVote === "dislike" ? "active" : ""}`}
            title="Dislike drawing"
            aria-label="Dislike drawing"
            onClick={() => sendReaction("👎")}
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
              onClick={() => sendReaction(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
