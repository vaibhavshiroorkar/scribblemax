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
  type DrawOp,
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
} as const;
type RateKind = keyof typeof RATES;

interface Bucket {
  tokens: number;
  at: number;
}

const STATE_KEY = "game";
const PING = "ping";
const PONG = "pong";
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
  private buckets = new Map<string, Record<RateKind, Bucket>>();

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
      switch (msg.t) {
        case "draw":
          return this.onDraw(playerId, msg.ops, now);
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
        case "leave":
          fx = G.leave(game, playerId, now, Math.random);
          // Detach first, so the close that follows is not read as "stepped away".
          setAttachment(ws, { playerId: null });
          ws.close(1000, "Left");
          break;
      }
      await this.commit(fx, before);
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
    await this.commit(fx, before, true);
  }

  private onDraw(playerId: string, ops: DrawOp[], now: number): void {
    // Strokes that arrive just after the turn ended are dropped silently.
    if (!this.game || !G.canDraw(this.game, playerId)) return;
    if (!this.allow(playerId, "draw", now)) return;
    this.ops = applyOps(this.ops, ops, MAX_STORED_OPS);
    this.broadcast({ t: "draw", ops }, (id) => id !== playerId);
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
