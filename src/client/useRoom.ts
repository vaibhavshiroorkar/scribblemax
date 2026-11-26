// The one place the client talks to a room. Owns the WebSocket, joins on
// every (re)connect, reconnects with backoff, and exposes the latest view.
//
// Drawing traffic is delivered through `onCanvas` listeners instead of state,
// so 20+ stroke messages a second never re-render the whole app. The canvas
// history lives here, not in the Canvas component, because the server sends
// it on join, before the first view, so before the Canvas has mounted.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { applyOps, splitOps } from "../shared/drawing";
import type {
  Camera,
  ChatLine,
  ClientMessage,
  DrawOp,
  IceServer,
  Reaction,
  RoomView,
  RtcSignal,
  ServerMessage,
} from "../shared/protocol";
import { getRoomInfo, roomSocketUrl } from "./api";
import { seatToken, type Profile } from "./identity";

export type Status =
  "connecting" | "open" | "reconnecting" | "kicked" | "replaced" | "gone" | "refused";

/** "reset" replaces the whole canvas; "ops" appends to it. */
export type CanvasEvent = { kind: "reset"; ops: DrawOp[] } | { kind: "ops"; ops: DrawOp[] };

const MAX_CHAT_LINES = 200;
const MAX_BACKOFF_MS = 10_000;
const ERROR_TOAST_MS = 4_000;
/** Send a heartbeat this often while connected. */
const PING_EVERY_MS = 20_000;
/**
 * No message at all for this long means the socket is dead even if it still
 * says OPEN. Phones do this after sleeping: the OS drops the connection
 * without telling the page.
 */
const SILENCE_LIMIT_MS = 45_000;

// Close codes the server uses to say "do not reconnect".
const CLOSE_REPLACED = 4001;
const CLOSE_KICKED = 4003;
const CLOSE_GONE = 4404;

export function useRoom(code: string, profile: Profile) {
  const [view, setView] = useState<RoomView | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [status, setStatus] = useState<Status>("connecting");
  const [error, setError] = useState<string | null>(null);
  /** Why the server refused to seat us (room full...), shown instead of the game. */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** serverTime - localTime, so countdowns agree across devices. */
  const [clockOffset, setClockOffset] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const canvasListeners = useRef(new Set<(e: CanvasEvent) => void>());
  const canvasHistory = useRef<DrawOp[]>([]);
  /** The drawer's view; null is the default (the whole board). */
  const camera = useRef<Camera | null>(null);
  const cameraListeners = useRef(new Set<(c: Camera | null) => void>());
  const rtcListeners = useRef(new Set<(from: string, signal: RtcSignal) => void>());
  const reactionListeners = useRef(new Set<(e: { fromId: string; emoji: Reaction }) => void>());
  /** Routes for voice; STUN until the server sends its list. */
  const ice = useRef<{ servers: IceServer[]; relay: boolean }>({
    servers: [{ urls: ["stun:stun.cloudflare.com:3478"] }],
    relay: false,
  });

  useEffect(() => {
    let stopped = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    const emitCanvas = (e: CanvasEvent) => {
      canvasHistory.current = applyOps(e.kind === "reset" ? [] : canvasHistory.current, e.ops);
      canvasListeners.current.forEach((fn) => fn(e));
    };
    const emitCamera = (c: Camera | null) => {
      camera.current = c;
      cameraListeners.current.forEach((fn) => fn(c));
    };

    const handle = (msg: ServerMessage) => {
      switch (msg.t) {
        case "view":
          seated = true;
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
          // A new turn, or a (re)join: the server follows with a "camera"
          // if the drawer has moved away from the default view.
          emitCamera(null);
          emitCanvas({ kind: "reset", ops: msg.ops });
          break;
        case "camera":
          emitCamera(msg.camera);
          break;
        case "error":
          // An error before the first view means the join itself was
          // refused (room full, say). Show it instead of "Joining..." forever.
          if (!seated) {
            stopped = true;
            setRefusal(msg.message);
            setStatus("refused");
            wsRef.current?.close(1000, "refused");
            break;
          }
          setError(msg.message);
          clearTimeout(toastTimer);
          toastTimer = setTimeout(() => setError(null), ERROR_TOAST_MS);
          break;
        case "rtc":
          rtcListeners.current.forEach((fn) => fn(msg.from, msg.signal));
          break;
        case "ice":
          ice.current = { servers: msg.servers, relay: msg.relay };
          break;
        case "kicked":
          stopped = true;
          setStatus("kicked");
          break;
        case "reaction":
          reactionListeners.current.forEach((fn) => fn({ fromId: msg.fromId, emoji: msg.emoji }));
          break;
      }
    };

    let lastHeard = Date.now();
    let seated = false;

    /** Drop the current socket without triggering the backoff path, then dial again now. */
    const reconnectNow = (why: string) => {
      if (stopped) return;
      console.info(`reconnecting now: ${why}`);
      const old = wsRef.current;
      if (old) {
        old.onclose = null;
        old.onmessage = null;
        try {
          old.close(4000, why);
        } catch (err) {
          console.warn("closing stale socket failed", err);
        }
      }
      wsRef.current = null;
      clearTimeout(retryTimer);
      attempt = 0;
      setStatus("reconnecting");
      connect();
    };

    const heartbeat = () => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastHeard > SILENCE_LIMIT_MS) return reconnectNow("no reply to heartbeats");
      ws.send("ping");
    };

    // Coming back to the tab (unlocking the phone, switching back from another
    // app) or getting the network back: check the socket at once instead of
    // waiting out a backoff timer or a silent dead connection.
    const onResume = () => {
      if (document.visibilityState !== "visible") return;
      const ws = wsRef.current;
      const healthy =
        ws?.readyState === WebSocket.OPEN && Date.now() - lastHeard < PING_EVERY_MS + 5_000;
      if (ws?.readyState === WebSocket.CONNECTING) return;
      if (!healthy) reconnectNow("page resumed");
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("online", onResume);
    window.addEventListener("pageshow", onResume);

    const connect = () => {
      const ws = new WebSocket(roomSocketUrl(code));
      wsRef.current = ws;
      ws.onopen = () => {
        attempt = 0;
        lastHeard = Date.now();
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
        lastHeard = Date.now();
        if (e.data === "pong") return;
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
        // From the second failure on, ask whether the room still exists: an
        // expired room refuses the socket, and retrying would loop forever.
        if (attempt >= 2) {
          getRoomInfo(code)
            .then((info) => {
              if (info !== null || stopped) return;
              stopped = true;
              clearTimeout(retryTimer);
              setStatus("gone");
            })
            .catch((err) => console.warn("room check failed; still retrying", err));
        }
      };
    };

    connect();
    const pingTimer = setInterval(heartbeat, PING_EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(pingTimer);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("online", onResume);
      window.removeEventListener("pageshow", onResume);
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
      // Redo can resend a stroke of hundreds of ops at once.
      for (const batch of splitOps(ops)) send({ t: "draw", ops: batch });
    },
    [send],
  );

  const getCanvas = useCallback(() => canvasHistory.current, []);

  const onCamera = useCallback((fn: (c: Camera | null) => void) => {
    cameraListeners.current.add(fn);
    return () => void cameraListeners.current.delete(fn);
  }, []);

  const getCamera = useCallback(() => camera.current, []);

  /** The drawer's own view: remember it (for a remount), then send. */
  const sendCamera = useCallback(
    (c: Camera) => {
      camera.current = c;
      send({ t: "camera", camera: c });
    },
    [send],
  );

  const onRtc = useCallback((fn: (from: string, signal: RtcSignal) => void) => {
    rtcListeners.current.add(fn);
    return () => void rtcListeners.current.delete(fn);
  }, []);

  const getIce = useCallback(() => ice.current, []);

  const onReaction = useCallback((fn: (e: { fromId: string; emoji: Reaction }) => void) => {
    reactionListeners.current.add(fn);
    return () => void reactionListeners.current.delete(fn);
  }, []);

  const react = useCallback(
    (emoji: Reaction) => {
      send({ t: "react", emoji });
    },
    [send],
  );

  return {
    view,
    chat,
    status,
    error,
    refusal,
    clockOffset,
    send,
    onCanvas,
    drawLocal,
    getCanvas,
    onCamera,
    getCamera,
    sendCamera,
    onRtc,
    getIce,
    onReaction,
    react,
  };
}

export type RoomHandle = ReturnType<typeof useRoom>;
