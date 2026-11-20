// The one place the client talks to a room. Owns the WebSocket, joins on
// every (re)connect, reconnects with backoff, and exposes the latest view.
//
// Drawing traffic is delivered through `onCanvas` listeners instead of state,
// so 20+ stroke messages a second never re-render the whole app. The canvas
// history lives here, not in the Canvas component, because the server sends
// it on join, before the first view, so before the Canvas has mounted.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { applyOps } from "../shared/drawing";
import type { ChatLine, ClientMessage, DrawOp, RoomView, ServerMessage } from "../shared/protocol";
import { roomSocketUrl } from "./api";
import { seatToken, type Profile } from "./identity";

export type Status = "connecting" | "open" | "reconnecting" | "kicked" | "replaced" | "gone";

/** "reset" replaces the whole canvas; "ops" appends to it. */
export type CanvasEvent = { kind: "reset"; ops: DrawOp[] } | { kind: "ops"; ops: DrawOp[] };

const MAX_CHAT_LINES = 200;
const MAX_BACKOFF_MS = 10_000;
const ERROR_TOAST_MS = 4_000;

// Close codes the server uses to say "do not reconnect".
const CLOSE_REPLACED = 4001;
const CLOSE_KICKED = 4003;
const CLOSE_GONE = 4404;

export function useRoom(code: string, profile: Profile) {
  const [view, setView] = useState<RoomView | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [status, setStatus] = useState<Status>("connecting");
  const [error, setError] = useState<string | null>(null);
  /** serverTime - localTime, so countdowns agree across devices. */
  const [clockOffset, setClockOffset] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const canvasListeners = useRef(new Set<(e: CanvasEvent) => void>());
  const canvasHistory = useRef<DrawOp[]>([]);

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    const emitCanvas = (e: CanvasEvent) => {
      canvasHistory.current = applyOps(e.kind === "reset" ? [] : canvasHistory.current, e.ops);
      canvasListeners.current.forEach((fn) => fn(e));
    };

    const handle = (msg: ServerMessage) => {
      switch (msg.t) {
        case "view":
          setView(msg.view);
          setClockOffset(msg.view.serverNow - Date.now());
          break;
        case "chat":
          setChat((lines) => [...lines.slice(-(MAX_CHAT_LINES - 1)), msg.line]);
          break;
        case "draw":
          emitCanvas({ kind: "ops", ops: msg.ops });
          break;
        case "canvas":
          emitCanvas({ kind: "reset", ops: msg.ops });
          break;
        case "error":
          setError(msg.message);
          clearTimeout(toastTimer);
          toastTimer = setTimeout(() => setError(null), ERROR_TOAST_MS);
          break;
        case "kicked":
          stopped = true;
          setStatus("kicked");
          break;
      }
    };

    const connect = () => {
      const ws = new WebSocket(roomSocketUrl(code));
      wsRef.current = ws;
      ws.onopen = () => {
        attempt = 0;
        setStatus("open");
        const join: ClientMessage = {
          t: "join",
          token: seatToken(code),
          name: profile.name,
          avatar: profile.avatar,
        };
        ws.send(JSON.stringify(join));
      };
      ws.onmessage = (e) => {
        try {
          handle(JSON.parse(e.data as string) as ServerMessage);
        } catch (err) {
          console.error("bad message from server", err, e.data);
        }
      };
      ws.onclose = (e) => {
        if (wsRef.current === ws) wsRef.current = null;
        if (stopped) return;
        if (e.code === CLOSE_KICKED) return setStatus("kicked");
        if (e.code === CLOSE_REPLACED) return setStatus("replaced");
        if (e.code === CLOSE_GONE) return setStatus("gone");
        setStatus("reconnecting");
        const delay = Math.min(MAX_BACKOFF_MS, 500 * 2 ** attempt++);
        console.info(`socket closed (${e.code}); reconnecting in ${delay} ms`);
        retryTimer = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      clearTimeout(toastTimer);
      wsRef.current?.close(1000, "left");
    };
    // Deliberately keyed on `code` only: the profile is read when the socket
    // opens, and changing it mid-game is not supported.
  }, [code]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  const onCanvas = useCallback((fn: (e: CanvasEvent) => void) => {
    canvasListeners.current.add(fn);
    return () => void canvasListeners.current.delete(fn);
  }, []);

  /** The drawer's own strokes: record them, then send. */
  const drawLocal = useCallback(
    (ops: DrawOp[]) => {
      canvasHistory.current = applyOps(canvasHistory.current, ops);
      send({ t: "draw", ops });
    },
    [send],
  );

  const getCanvas = useCallback(() => canvasHistory.current, []);

  return { view, chat, status, error, clockOffset, send, onCanvas, drawLocal, getCanvas };
}

export type RoomHandle = ReturnType<typeof useRoom>;
