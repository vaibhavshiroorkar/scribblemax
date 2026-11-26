// End-to-end smoke test. Plays one real turn against a running server over
// real WebSockets, the same protocol browsers use.
//
//   npm run build && npx vite preview      (in one terminal)
//   npm run smoke [base-url]               (default http://localhost:4173)
//
// Works against a deployed URL too. It creates one throwaway room, which the
// server deletes 10 minutes after everyone leaves.

const BASE = (process.argv[2] ?? "http://localhost:4173").replace(/\/$/, "");
const WS_BASE = BASE.replace(/^http/, "ws");
const TIMEOUT_MS = 5000;

let passed = 0;
function check(cond, label) {
  if (!cond) throw new Error(`FAILED: ${label}`);
  passed++;
  console.log(`  ok  ${label}`);
}

/** A scripted player. Records every raw frame so tests can search them. */
class Bot {
  constructor(name, code, token = crypto.randomUUID()) {
    this.name = name;
    this.code = code;
    this.token = token;
    this.messages = [];
    this.raw = [];
    this.waiters = [];
  }

  async connect() {
    this.ws = new WebSocket(`${WS_BASE}/api/rooms/${this.code}/ws`);
    this.ws.addEventListener("message", (e) => {
      this.raw.push(e.data);
      this.messages.push(JSON.parse(e.data));
      this.waiters = this.waiters.filter((w) => !w());
    });
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", () => reject(new Error(`${this.name}: socket error`)));
    });
    // Ana sends the current avatar shape; the others send the version 0.1
    // shape, so the server's legacy path is exercised too.
    const avatar =
      this.name === "Ana" ? { color: 1, eyes: 7, mouth: 3, extra: 2 } : { color: 1, face: 2 };
    this.send({ t: "join", token: this.token, name: this.name, avatar });
    this.id = (await this.waitView(() => true)).you;
    return this;
  }

  send(msg) {
    this.ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
  }

  /** Resolve with the first message (old or new) that matches `pred`. */
  waitFor(pred, label, from = 0) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${this.name}: timed out waiting for ${label}`)),
        TIMEOUT_MS,
      );
      const tryMatch = () => {
        const hit = this.messages.slice(from).find(pred);
        if (hit) {
          clearTimeout(timer);
          resolve(hit);
          return true;
        }
        return false;
      };
      if (!tryMatch()) this.waiters.push(tryMatch);
    });
  }

  /** Latest view matching `pred`, waiting for one if needed. */
  async waitView(pred, label = "view") {
    const from = Math.max(
      0,
      this.messages.findLastIndex((m) => m.t === "view"),
    );
    const m = await this.waitFor((m) => m.t === "view" && pred(m.view), label, from);
    return m.view;
  }

  mark() {
    return this.messages.length;
  }

  close() {
    this.ws.close(1000, "done");
  }
}

async function api(path, init) {
  const res = await fetch(`${BASE}${path}`, init);
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    // Seen right after a first deploy: a new workers.dev URL answers with a
    // Cloudflare HTML page for about a minute while it propagates.
    throw new Error(
      `${path} answered ${res.status} with ${type || "no content type"}, not JSON. ` +
        "If this is a fresh deploy, wait a minute and retry.",
    );
  }
  return { status: res.status, body: await res.json() };
}

async function main() {
  console.log(`Smoke test against ${BASE}`);

  const created = await api("/api/rooms", { method: "POST" });
  check(created.status === 201 && /^[A-Z2-9]{6}$/.test(created.body.code), "create a room");
  const code = created.body.code;

  check((await api("/api/rooms/ZZZZZZ")).status === 404, "unknown room is 404");
  check((await api("/api/rooms/bad!")).status === 400, "malformed code is 400");

  const ana = await new Bot("Ana", code).connect();
  const ben = await new Bot("Ben", code).connect();
  const view = await ana.waitView((v) => v.players.length === 2, "2 players");
  check(view.hostId === ana.id, "first player is host");

  // Settings: host only, and NSFW shows on the join page.
  ben.send({ t: "settings", patch: { rounds: 5 } });
  await ben.waitFor((m) => m.t === "error" && /host/.test(m.message), "non-host error");
  check(true, "non-host cannot change settings");
  ana.send({
    t: "settings",
    patch: {
      rounds: 1,
      drawTime: 20,
      packs: ["general", "nsfw"],
      wordChoices: 5,
      difficulty: "medium",
      wordMode: "hidden",
    },
  });
  await ana.waitView((v) => v.settings.packs.includes("nsfw"), "nsfw on");
  check((await api(`/api/rooms/${code}`)).body.adult === true, "room info flags 18+");
  ana.send({ t: "settings", patch: { packs: ["general"] } });
  await ana.waitView((v) => !v.settings.packs.includes("nsfw"), "nsfw off");

  ana.send({ t: "nonsense" });
  await ana.waitFor((m) => m.t === "error" && m.message === "Invalid message.", "invalid error");
  check(true, "invalid message is rejected");

  // Start: Ana draws first. Only she sees the choices.
  ana.send({ t: "start" });
  const choosing = await ana.waitView((v) => v.phase === "choosing", "choosing");
  check(
    choosing.drawerId === ana.id && choosing.wordChoices?.length === 5,
    "drawer gets 5 words (word count 5)",
  );
  const benChoosing = await ben.waitView((v) => v.phase === "choosing", "ben choosing");
  check(benChoosing.wordChoices === null, "guesser does not see word choices");

  const benMark = ben.mark();
  ana.send({ t: "choose", index: 4 });
  const drawing = await ana.waitView((v) => v.phase === "drawing", "drawing");
  const word = drawing.word;
  check(typeof word === "string" && word.length > 0, `drawer sees the word ("${word}")`);
  const benDrawing = await ben.waitView((v) => v.phase === "drawing", "ben drawing");
  check(
    benDrawing.word === null && benDrawing.hint === null,
    "hidden mode: guesser sees no blanks or length",
  );

  // Strokes reach other players, and a late joiner gets them replayed.
  const stroke = { k: "line", s: "s1", c: "#e63946", w: 10, p: [10, 10, 200, 150, 300, 90] };
  ana.send({ t: "draw", ops: [stroke] });
  await ben.waitFor((m) => m.t === "draw" && m.ops[0].s === "s1", "stroke relay");
  check(true, "stroke reaches guesser");
  ben.send({ t: "draw", ops: [stroke] });

  // The canvas is bigger than the board: a stroke in the margin, at
  // negative coordinates, is accepted. The drawer's view reaches everyone;
  // a guesser's is dropped.
  const margin = { k: "line", s: "s2", c: "#000000", w: 4, p: [-390, -310, -100, -50] };
  ana.send({ t: "draw", ops: [margin] });
  await ben.waitFor((m) => m.t === "draw" && m.ops[0].s === "s2", "margin stroke relay");
  check(true, "a stroke outside the old board reaches guesser");
  ben.send({ t: "camera", camera: { z: 2, x: 100, y: 100 } });
  ana.send({ t: "camera", camera: { z: 0.5, x: 400, y: 320 } });
  await ben.waitFor((m) => m.t === "camera" && m.camera.z === 0.5, "camera relay");
  check(true, "drawer's zoom reaches guesser");

  const cy = await new Bot("Cy", code).connect();
  const replay = await cy.waitFor((m) => m.t === "canvas", "canvas replay");
  check(
    replay.ops.length === 2 && replay.ops[0].s === "s1",
    "late joiner gets canvas; non-drawer stroke dropped",
  );
  const cyCamera = await cy.waitFor((m) => m.t === "camera", "camera replay");
  check(
    cyCamera.camera.z === 0.5 && !ana.messages.some((m) => m.t === "camera"),
    "late joiner gets the drawer's view; a guesser's view is dropped",
  );

  // Reactions: fixed emoji only, from guessers only, on their own rate limit.
  const reactMark = ben.mark();
  ben.send({ t: "react", emoji: "cat" });
  await ben.waitFor(
    (m) => m.t === "error" && m.message === "Invalid message.",
    "reaction refused",
    reactMark,
  );
  check(true, "a reaction cannot carry text");
  ana.send({ t: "react", emoji: "\u{1F44D}" });
  for (let i = 0; i < 8; i++) ben.send({ t: "react", emoji: "\u{1F44D}" });
  await cy.waitFor((m) => m.t === "reaction" && m.fromId === ben.id, "reaction");
  ben.send({ t: "chat", text: "after reactions" });
  await cy.waitFor(
    (m) => m.t === "chat" && m.line.text === "after reactions",
    "chat after reactions",
  );
  check(true, "reactions do not use up the guess limit");
  check(
    !cy.messages.some((m) => m.t === "reaction" && m.fromId === ana.id),
    "the drawer cannot react",
  );

  // Guessing.
  ben.send({ t: "chat", text: "definitely not it" });
  await cy.waitFor((m) => m.t === "chat" && m.line.text === "definitely not it", "plain chat");
  check(true, "wrong guess shows as chat");
  const benBeforeGuess = ben.raw.length;
  ben.send({ t: "chat", text: word.toUpperCase() });
  await cy.waitFor((m) => m.t === "chat" && m.line.kind === "correct", "correct notice");
  const afterGuess = await ben.waitView((v) => v.word === word, "ben knows word");
  check(afterGuess.players.find((p) => p.id === ben.id).score > 0, "correct guess scores");
  ben.send({ t: "chat", text: "nice drawing" });
  await ana.waitFor((m) => m.t === "chat" && m.line.text === "nice drawing", "knower chat");
  await new Promise((r) => setTimeout(r, 300));
  check(
    !cy.messages.some((m) => m.t === "chat" && m.line.text === "nice drawing"),
    "knowers' chat hidden from guessers",
  );

  const benEarly = ben.raw.slice(benMark, benBeforeGuess);
  check(
    !benEarly.some((f) => f.toLowerCase().includes(word.toLowerCase())),
    "word never sent to a guesser before they guessed",
  );
  check(
    !cy.raw.some((f) => f.includes(`"${word}"`)),
    "word never sent to a guesser who has not guessed",
  );

  cy.send({ t: "chat", text: word });
  const turnEnd = await ana.waitView((v) => v.phase === "turnEnd", "turn end");
  check(
    turnEnd.turnEndReason === "allGuessed" &&
      turnEnd.turnPoints[ana.id] ===
        // The drawer gets the average guess score (both guessed), rounded to 5.
        Math.round((turnEnd.turnPoints[ben.id] + turnEnd.turnPoints[cy.id]) / 2 / 5) * 5,
    "all guessed ends turn, drawer paid",
  );

  // Reconnect keeps the seat.
  const benId = ben.id;
  ben.close();
  await ana.waitView((v) => v.players.find((p) => p.id === benId)?.connected === false, "ben away");
  const ben2 = await new Bot("Ben", code, ben.token).connect();
  check(ben2.id === benId, "reconnect with same token keeps the seat");

  // Voice chat signalling: routes on joining, relay only between voice members.
  ana.send({ t: "voice", state: "on" });
  const ice = await ana.waitFor((m) => m.t === "ice", "ice servers");
  check(
    ice.servers.some((s) => [s.urls].flat().some((u) => u.startsWith("stun:"))),
    `joining voice sends routes (relay ${ice.relay ? "on" : "off"})`,
  );
  ben2.send({ t: "voice", state: "on" });
  await ana.waitView(
    (v) => v.players.find((p) => p.id === ben2.id)?.voice === "on",
    "ben in voice",
  );
  const offer = { kind: "offer", sdp: "v=0 smoke" };
  ana.send({ t: "rtc", to: ben2.id, signal: offer });
  const got = await ben2.waitFor((m) => m.t === "rtc", "rtc relay");
  check(
    got.from === ana.id && got.signal.sdp === "v=0 smoke",
    "voice set-up reaches only its target",
  );
  cy.send({ t: "rtc", to: ana.id, signal: offer });
  await cy.waitFor((m) => m.t === "error" && /Join voice/.test(m.message), "non-member refused");
  check(true, "players outside voice cannot send voice set-up");
  const cyBefore = cy.mark();
  ana.send({ t: "rtc", to: cy.id, signal: offer });
  await new Promise((r) => setTimeout(r, 300));
  check(
    !cy.messages.slice(cyBefore).some((m) => m.t === "rtc"),
    "set-up to someone outside voice is dropped",
  );

  for (const b of [ana, ben2, cy]) b.close();
  console.log(`\nAll ${passed} checks passed.`);
}

main().catch((err) => {
  console.error(`\n${err.message}`);
  process.exit(1);
});
