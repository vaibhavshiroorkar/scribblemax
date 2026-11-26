// One Room Durable Object per game room. It owns the sockets, persists the
// game state and runs the timers. All game rules live in shared/game.ts; this
// file only translates between sockets, storage and those rules.
//
// Hibernation: when no events arrive for a while, Cloudflare may evict this
// object from memory while keeping its WebSockets open. That makes idle rooms
// free, but it means memory can vanish between any two events. So:
//   - the game state is written to storage after every change and reloaded
//     in the constructor;
//   - each socket's player id lives in its attachment, which survives eviction;
//   - timers use the storage alarm, never setTimeout.
import { DurableObject } from "cloudflare:workers";
import { applyOps } from "../shared/drawing";
import * as G from "../shared/game";
import {
  MAX_MESSAGE_BYTES,
  clientMessageSchema,
  type ChatLine,
  type ClientMessage,
  type RtcSignal,
  type Camera,
  type DrawOp,
  type IceServer,
  type RoomInfo,
  type ServerMessage,
} from "../shared/protocol";

interface Attachment {
  playerId: string | null;
}

/** Cap on remembered drawing ops for late joiners (one turn's worth). */
const MAX_STORED_OPS = 4_000;

/** Token buckets: `burst` messages at once, refilling at `perSec`. */
const RATES = {
  chat: { burst: 5, perSec: 1 },
  draw: { burst: 40, perSec: 25 },
  // The drawer's zoom and scroll; clients send at most about 8 a second.
  camera: { burst: 10, perSec: 10 },
  react: { burst: 5, perSec: 2 },
  // Connection set-up sends a burst of ICE candidates per peer, then nothing.
  rtc: { burst: 80, perSec: 30 },
} as const;
type RateKind = keyof typeof RATES;

interface Bucket {
  tokens: number;
  at: number;
}

const STATE_KEY = "game";
const PING = "ping";
const PONG = "pong";

/** Free and unlimited; tells each phone its public address. */
const STUN: IceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478"] }];
/** TURN credentials last this long; long enough for any evening of games. */
const TURN_TTL_S = 4 * 60 * 60;
const TURN_API = "https://rtc.live.cloudflare.com/v1/turn/keys";
const NO_EFFECTS: G.Effects = { chat: [], clearCanvas: false };

export class Room extends DurableObject<Env> {
  private game: G.GameState | null = null;
  /**
   * The current turn's drawing, kept in memory only. Clients keep their own
   * copy; this one exists to replay the canvas for players who join mid-turn.
   * Losing it on eviction costs a late joiner a partial canvas, which is
   * cheaper than a storage write per stroke. See docs/DECISIONS.md.
   */
  private ops: DrawOp[] = [];
  /** The drawer's view this turn, for late joiners. Null means the default. */
  private camera: Camera | null = null;
  private buckets = new Map<string, Record<RateKind, Bucket>>();
  /** Relay credentials shared by the room, renewed at half their lifetime. */
  private ice: { servers: IceServer[]; relay: boolean; renewAt: number } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Client heartbeats get "pong" from the runtime itself, without waking
    // this object, so keeping phones' sockets checked costs no compute.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    void ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get<G.GameState>(STATE_KEY);
      this.game = stored ? G.upgradeState(stored) : null;
    });
  }

  // RPC methods called by the Worker

  /** Initialize a new room. False if this code is already in use. */
  async create(code: string): Promise<boolean> {
    if (this.game) return false;
    this.game = G.createGame(code, Date.now());
    await this.save();
    return true;
  }

  async info(): Promise<RoomInfo | null> {
    const g = this.game;
    if (!g) return null;
    return {
      code: g.code,
      players: G.connectedPlayers(g).length,
      maxPlayers: g.settings.maxPlayers,
      phase: g.phase,
      adult: G.isAdult(g),
    };
  }

  // WebSocket lifecycle

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket upgrade.", { status: 426 });
    }
    if (!this.game) return new Response("Room not found.", { status: 404 });
    const { 0: client, 1: server } = new WebSocketPair();
    // acceptWebSocket (not server.accept) opts this socket into hibernation.
    this.ctx.acceptWebSocket(server);
    setAttachment(server, { playerId: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const game = this.game;
    if (!game) {
      ws.close(4404, "Room closed");
      return;
    }
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES) {
      return this.send(ws, { t: "error", message: "Message too large." });
    }
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return this.send(ws, { t: "error", message: "Malformed message." });
    }
    const parsed = clientMessageSchema.safeParse(data);
    if (!parsed.success) return this.send(ws, { t: "error", message: "Invalid message." });
    const msg = parsed.data;
    const now = Date.now();
    const playerId = getAttachment(ws).playerId;
    const before = JSON.stringify(game);

    try {
      if (msg.t === "join") {
        if (playerId) throw new G.GameError("Already joined.");
        return await this.onJoin(ws, game, msg, now, before);
      }
      if (!playerId) throw new G.GameError("Join the room first.");
      let fx = NO_EFFECTS;
      let sendIce = false;
      switch (msg.t) {
        case "draw":
          return this.onDraw(playerId, msg.ops, now);
        case "camera":
          return this.onCamera(playerId, msg.camera, now);
        case "chat":
          if (!this.allow(playerId, "chat", now)) throw new G.GameError("Slow down a little.");
          fx = G.chat(game, playerId, msg.text, now);
          break;
        case "settings":
          G.updateSettings(game, playerId, msg.patch);
          break;
        case "start":
          fx = G.startGame(game, playerId, now, Math.random);
          break;
        case "choose":
          fx = G.chooseWord(game, playerId, msg.index, now);
          break;
        case "kick":
          fx = G.kick(game, playerId, msg.playerId, now, Math.random);
          this.dropPlayerSockets(msg.playerId, { t: "kicked" }, 4003, "Kicked");
          break;
        case "playAgain":
          G.playAgain(game, playerId);
          break;
        case "voice":
          G.setVoice(game, playerId, msg.state);
          sendIce = msg.state !== "off";
          break;
        case "rtc":
          return this.onRtc(playerId, msg.to, msg.signal, now);
        case "react":
          if (G.canReact(game, playerId) && this.allow(playerId, "react", now)) {
            this.broadcast({ t: "reaction", fromId: playerId, emoji: msg.emoji });
          }
          return;
        case "leave":
          fx = G.leave(game, playerId, now, Math.random);
          // Detach first, so the close that follows is not read as "stepped away".
          setAttachment(ws, { playerId: null });
          ws.close(1000, "Left");
          break;
      }
      await this.commit(fx, before);
      if (sendIce) this.send(ws, { t: "ice", ...(await this.iceServers()) });
    } catch (err) {
      if (!(err instanceof G.GameError)) throw err;
      this.send(ws, { t: "error", message: err.message });
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  override async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    console.error("websocket error", error);
    await this.onSocketGone(ws);
  }

  override async alarm(): Promise<void> {
    const game = this.game;
    if (!game) return;
    const before = JSON.stringify(game);
    const { fx, expired } = G.tick(game, Date.now(), Math.random);
    if (expired) {
      for (const ws of this.ctx.getWebSockets()) ws.close(4404, "Room expired");
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.game = null;
      return;
    }
    await this.commit(fx, before);
    // An alarm is consumed when it fires, so always set the next one.
    await this.schedule();
  }

  // Handlers

  private async onJoin(
    ws: WebSocket,
    game: G.GameState,
    msg: Extract<ClientMessage, { t: "join" }>,
    now: number,
    before: string,
  ): Promise<void> {
    const { playerId, fx } = G.join(game, msg, now, () => crypto.randomUUID().slice(0, 8));
    // Same player in another tab: the newest tab wins the seat.
    this.dropPlayerSockets(
      playerId,
      { t: "error", message: "You opened this room in another tab." },
      4001,
      "Replaced",
    );
    setAttachment(ws, { playerId });
    this.send(ws, { t: "canvas", ops: this.ops });
    if (this.camera) this.send(ws, { t: "camera", camera: this.camera });
    await this.commit(fx, before, true);
  }

  private onDraw(playerId: string, ops: DrawOp[], now: number): void {
    // Strokes that arrive just after the turn ended are dropped silently.
    if (!this.game || !G.canDraw(this.game, playerId)) return;
    if (!this.allow(playerId, "draw", now)) return;
    this.ops = applyOps(this.ops, ops, MAX_STORED_OPS);
    this.broadcast({ t: "draw", ops }, (id) => id !== playerId);
  }

  private onCamera(playerId: string, camera: Camera, now: number): void {
    if (!this.game || !G.canDraw(this.game, playerId)) return;
    if (!this.allow(playerId, "camera", now)) return;
    this.camera = camera;
    this.broadcast({ t: "camera", camera }, (id) => id !== playerId);
  }

  /** Pass a voice set-up message to one player, if both are in voice. */
  private onRtc(playerId: string, to: string, signal: RtcSignal, now: number): void {
    const game = this.game;
    if (!game || !this.allow(playerId, "rtc", now)) return;
    const me = G.findPlayer(game, playerId);
    if (!me || me.voice === "off") throw new G.GameError("Join voice first.");
    const target = G.findPlayer(game, to);
    // They left voice meanwhile: nothing to deliver, and no error worth showing.
    if (!target || target.voice === "off") return;
    this.broadcast({ t: "rtc", from: playerId, signal }, (id) => id === to);
  }

  /**
   * Routes for voice. Always STUN; plus Cloudflare TURN relay credentials
   * when a TURN key is configured (secrets TURN_KEY_ID, TURN_KEY_API_TOKEN).
   * Only seated players who turn voice on receive these.
   */
  private async iceServers(): Promise<{ servers: IceServer[]; relay: boolean }> {
    const now = Date.now();
    if (this.ice && this.ice.renewAt > now) return this.ice;
    const { TURN_KEY_ID: keyId, TURN_KEY_API_TOKEN: token } = this.env;
    if (!keyId || !token) {
      this.ice = { servers: STUN, relay: false, renewAt: now + 10 * 60_000 };
      return this.ice;
    }
    try {
      const res = await fetch(`${TURN_API}/${keyId}/credentials/generate-ice-servers`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: TURN_TTL_S }),
      });
      if (!res.ok) throw new Error(`TURN credentials request failed: HTTP ${res.status}`);
      const body = (await res.json()) as { iceServers: IceServer[] };
      // Port 53 URLs time out in browsers (Cloudflare docs); drop them.
      const servers = body.iceServers
        .map((s) => ({
          ...s,
          urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => !/:53(\?|$)/.test(u)),
        }))
        .filter((s) => s.urls.length > 0);
      this.ice = { servers, relay: true, renewAt: now + (TURN_TTL_S * 1000) / 2 };
    } catch (err) {
      console.error("TURN unavailable; voice uses direct connections only", err);
      this.ice = { servers: STUN, relay: false, renewAt: now + 60_000 };
    }
    return this.ice;
  }

  private async onSocketGone(ws: WebSocket): Promise<void> {
    const { playerId } = getAttachment(ws);
    const game = this.game;
    if (!playerId || !game) return;
    const stillConnected = this.ctx
      .getWebSockets()
      .some((other) => other !== ws && getAttachment(other).playerId === playerId);
    if (stillConnected) return;
    const before = JSON.stringify(game);
    await this.commit(G.disconnect(game, playerId, Date.now()), before);
  }

  // Plumbing

  /**
   * Apply the results of an action: persist and re-broadcast views if the
   * state changed, then deliver chat. Comparing serialized state keeps every
   * handler free of "did I change anything?" bookkeeping, and the state is a
   * few KB, so the cost is small.
   */
  private async commit(fx: G.Effects, before: string, forceViews = false): Promise<void> {
    const game = this.game;
    if (!game) return;
    if (fx.clearCanvas) {
      this.ops = [];
      this.camera = null;
      this.broadcast({ t: "canvas", ops: [] });
    }
    const changed = JSON.stringify(game) !== before;
    if (changed) {
      await this.save();
      await this.schedule();
    }
    if (changed || forceViews) this.broadcastViews();
    for (const { line, to } of fx.chat) this.deliverChat(line, to);
  }

  private async save(): Promise<void> {
    await this.ctx.storage.put(STATE_KEY, this.game);
  }

  private async schedule(): Promise<void> {
    const next = this.game ? G.nextDeadline(this.game) : null;
    if (next === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(next);
  }

  private broadcastViews(): void {
    const game = this.game;
    if (!game) return;
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const { playerId } = getAttachment(ws);
      if (playerId) this.send(ws, { t: "view", view: G.viewFor(game, playerId, now) });
    }
  }

  private deliverChat(line: ChatLine, to: G.Audience): void {
    const game = this.game;
    if (!game) return;
    let filter: (id: string) => boolean;
    if (to === "all") filter = () => true;
    else if (to === "knowers") {
      const knowers = G.knowerIds(game);
      filter = (id) => knowers.has(id);
    } else filter = (id) => id === to.player;
    this.broadcast({ t: "chat", line }, filter);
  }

  /** Send to every joined socket whose player passes `filter`. */
  private broadcast(msg: ServerMessage, filter: (playerId: string) => boolean = () => true) {
    const text = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const { playerId } = getAttachment(ws);
      if (playerId && filter(playerId)) this.sendRaw(ws, text);
    }
  }

  private dropPlayerSockets(playerId: string, last: ServerMessage, code: number, reason: string) {
    for (const ws of this.ctx.getWebSockets()) {
      if (getAttachment(ws).playerId !== playerId) continue;
      setAttachment(ws, { playerId: null }); // so the close is not treated as a disconnect
      this.send(ws, last);
      ws.close(code, reason);
    }
  }

  private allow(playerId: string, kind: RateKind, now: number): boolean {
    const rate = RATES[kind];
    let buckets = this.buckets.get(playerId);
    if (!buckets) {
      buckets = {
        chat: { tokens: RATES.chat.burst, at: now },
        draw: { tokens: RATES.draw.burst, at: now },
        camera: { tokens: RATES.camera.burst, at: now },
        react: { tokens: RATES.react.burst, at: now },
        rtc: { tokens: RATES.rtc.burst, at: now },
      };
      this.buckets.set(playerId, buckets);
    }
    const b = buckets[kind];
    b.tokens = Math.min(rate.burst, b.tokens + ((now - b.at) / 1000) * rate.perSec);
    b.at = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    this.sendRaw(ws, JSON.stringify(msg));
  }

  private sendRaw(ws: WebSocket, text: string): void {
    try {
      ws.send(text);
    } catch (err) {
      // The socket closed between our check and the send; its close
      // handler will clean up. Log so a pattern would show in the dashboard.
      console.warn("send failed on a closing socket", err);
    }
  }
}

function getAttachment(ws: WebSocket): Attachment {
  return (ws.deserializeAttachment() as Attachment | null) ?? { playerId: null };
}

function setAttachment(ws: WebSocket, a: Attachment): void {
  ws.serializeAttachment(a);
}
