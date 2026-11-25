// Synthesised game sound effects using the Web Audio API.
// No audio files or external assets required (0 bytes overhead).

const STORAGE_KEY = "smx.sound";

type Listener = (muted: boolean) => void;
const listeners = new Set<Listener>();

let ctx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      ctx = new AudioCtx();
    }
  }
  if (ctx && ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

export function isMuted(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(STORAGE_KEY) === "off";
}

export function setMuted(muted: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, muted ? "off" : "on");
  } catch (err) {
    console.warn("sound setting storage failed", err);
  }
  listeners.forEach((fn) => fn(muted));
}

export function toggleMuted(): boolean {
  const next = !isMuted();
  setMuted(next);
  return next;
}

export function onMuteChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Play a tone with an exponential decay envelope */
function playTone(freq: number, duration: number, type: OscillatorType = "sine", gainVal = 0.15) {
  if (isMuted()) return;
  const c = getContext();
  if (!c) return;

  const now = c.currentTime;
  const osc = c.createOscillator();
  const gain = c.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(gainVal, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(c.destination);

  osc.start(now);
  osc.stop(now + duration);
}

/** Ding when it is your turn to draw or choose */
export function playTurnStart(): void {
  if (isMuted()) return;
  const c = getContext();
  if (!c) return;

  const now = c.currentTime;
  const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
  notes.forEach((freq, i) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now + i * 0.08);
    gain.gain.setValueAtTime(0.12, now + i * 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.35);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now + i * 0.08);
    osc.stop(now + i * 0.08 + 0.35);
  });
}

/** Triumphant bell arpeggio when a word is guessed */
export function playCorrect(): void {
  if (isMuted()) return;
  const c = getContext();
  if (!c) return;

  const now = c.currentTime;
  const notes = [587.33, 783.99, 1046.5]; // D5, G5, C6
  notes.forEach((freq, i) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now + i * 0.07);
    gain.gain.setValueAtTime(0.18, now + i * 0.07);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.07 + 0.45);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now + i * 0.07);
    osc.stop(now + i * 0.07 + 0.45);
  });
}

/** Subtle clock tick when countdown is urgent (<= 10s) */
export function playTick(): void {
  if (isMuted()) return;
  playTone(880, 0.04, "triangle", 0.08);
}

/** Fanfare on Game Over podium */
export function playGameOver(): void {
  if (isMuted()) return;
  const c = getContext();
  if (!c) return;

  const now = c.currentTime;
  const notes = [
    { f: 523.25, d: 0.15, t: 0 },
    { f: 659.25, d: 0.15, t: 0.14 },
    { f: 783.99, d: 0.15, t: 0.28 },
    { f: 1046.5, d: 0.5, t: 0.42 },
  ];
  notes.forEach(({ f, d, t }) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f, now + t);
    gain.gain.setValueAtTime(0.2, now + t);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + t + d);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now + t);
    osc.stop(now + t + d);
  });
}

/** Cute pop sound for floating reactions */
export function playReaction(): void {
  if (isMuted()) return;
  const c = getContext();
  if (!c) return;

  const now = c.currentTime;
  const osc = c.createOscillator();
  const gain = c.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(440, now);
  osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);

  gain.gain.setValueAtTime(0.12, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

  osc.connect(gain);
  gain.connect(c.destination);

  osc.start(now);
  osc.stop(now + 0.08);
}
