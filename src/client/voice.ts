// Voice chat. Each pair of players in voice gets one direct WebRTC audio
// connection (a "mesh"): fine for a friend group, since voice is small
// (about 32 kbit/s per stream). The game server only passes the set-up
// messages; audio goes phone to phone, or through Cloudflare's TURN relay
// when a network blocks direct routes. See docs/DECISIONS.md.
//
// Who calls whom: of each pair, the player with the smaller id sends the
// offer. Both sides agree on that without talking, so two offers never cross.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { RtcSignal, VoiceState } from "../shared/protocol";
import type { RoomHandle } from "./useRoom";

export type PeerLink = "connecting" | "connected" | "failed";

/** Root-mean-square level above which your own microphone counts as speaking. */
const SPEAKING_LEVEL = 0.03;
/**
 * The same for other players, read from the connection's own statistics
 * (inbound-rtp audioLevel, 0 to 1). Feeding a remote WebRTC stream into Web
 * Audio sometimes yields silence in Chrome, which made the indicator miss
 * about one time in six; the statistics do not have that problem.
 */
const REMOTE_SPEAKING_LEVEL = 0.02;
const METER_EVERY_MS = 200;

interface Peer {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  initiator: boolean;
  /** ICE candidates that arrived before the remote description. */
  pending: RTCIceCandidateInit[];
}

export function useVoice(room: RoomHandle) {
  const [mode, setMode] = useState<VoiceState>("off");
  const [links, setLinks] = useState<Record<string, PeerLink>>({});
  const [speaking, setSpeaking] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const modeRef = useRef<VoiceState>("off");
  const stream = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, Peer>());
  const audioCtx = useRef<AudioContext | null>(null);
  const localLevel = useRef<(() => number) | undefined>(undefined);
  const { view, send, status, getIce, onRtc } = room;
  const you = view?.you;

  const setLink = (id: string, link: PeerLink) =>
    setLinks((l) => (l[id] === link ? l : { ...l, [id]: link }));

  const closePeer = useCallback((id: string) => {
    const p = peers.current.get(id);
    if (!p) return;
    p.pc.onicecandidate = null;
    p.pc.ontrack = null;
    p.pc.onconnectionstatechange = null;
    p.pc.close();
    p.audio.srcObject = null;
    p.audio.remove();
    peers.current.delete(id);
    setLinks((l) => {
      if (!(id in l)) return l;
      const next = { ...l };
      delete next[id];
      return next;
    });
  }, []);

  /** A level meter on a stream, for the speaking indicator. */
  const meter = (s: MediaStream): (() => number) | undefined => {
    const ctx = audioCtx.current;
    if (!ctx) return undefined;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(s).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    return () => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      return Math.sqrt(sum / buf.length);
    };
  };

  const sendOffer = useCallback(
    async (id: string, iceRestart = false) => {
      const p = peers.current.get(id);
      if (!p) return;
      const offer = await p.pc.createOffer({ iceRestart });
      await p.pc.setLocalDescription(offer);
      send({ t: "rtc", to: id, signal: { kind: "offer", sdp: offer.sdp ?? "" } });
    },
    [send],
  );

  const makePeer = useCallback(
    (id: string, initiator: boolean): Peer => {
      const pc = new RTCPeerConnection({ iceServers: getIce().servers });
      const audio = document.createElement("audio");
      audio.autoplay = true;
      audio.setAttribute("playsinline", ""); // iOS: play inline, not fullscreen
      audio.dataset.voicePeer = id;
      document.body.append(audio);
      const peer: Peer = { pc, audio, initiator, pending: [] };
      const local = stream.current;
      if (local) for (const track of local.getTracks()) pc.addTrack(track, local);

      pc.onicecandidate = (e) => {
        if (!e.candidate) return;
        send({
          t: "rtc",
          to: id,
          signal: {
            kind: "ice",
            candidate: e.candidate.candidate,
            sdpMid: e.candidate.sdpMid,
            sdpMLineIndex: e.candidate.sdpMLineIndex,
          },
        });
      };
      pc.ontrack = (e) => {
        const remote = e.streams[0] ?? new MediaStream([e.track]);
        audio.srcObject = remote;
        audio.play().catch((err) => console.warn("remote voice could not autoplay", err));
      };
      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === "connected") setLink(id, "connected");
        else if (state === "failed") {
          setLink(id, "failed");
          // One retry with fresh routes; if it fails again, the badge stays.
          if (initiator)
            sendOffer(id, true).catch((err) => console.error("ICE restart failed", err));
        } else if (state === "new" || state === "connecting") setLink(id, "connecting");
      };

      peers.current.set(id, peer);
      setLink(id, "connecting");
      return peer;
    },
    // meter reads refs only.
    [getIce, send, sendOffer],
  );

  // Signals from other players.
  useEffect(
    () =>
      onRtc((from: string, signal: RtcSignal) => {
        if (modeRef.current === "off") return;
        void (async () => {
          let p = peers.current.get(from);
          if (signal.kind === "offer") {
            if (p?.initiator) return; // the other side should never offer to us; ignore
            p ??= makePeer(from, false);
            await p.pc.setRemoteDescription({ type: "offer", sdp: signal.sdp });
            for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c);
            const answer = await p.pc.createAnswer();
            await p.pc.setLocalDescription(answer);
            send({ t: "rtc", to: from, signal: { kind: "answer", sdp: answer.sdp ?? "" } });
          } else if (signal.kind === "answer") {
            if (!p) return;
            await p.pc.setRemoteDescription({ type: "answer", sdp: signal.sdp });
            for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c);
          } else if (p) {
            const c: RTCIceCandidateInit = {
              candidate: signal.candidate,
              sdpMid: signal.sdpMid,
              sdpMLineIndex: signal.sdpMLineIndex,
            };
            if (p.pc.remoteDescription) await p.pc.addIceCandidate(c);
            else p.pending.push(c);
          }
        })().catch((err) => console.error(`voice set-up with ${from} failed`, err));
      }),
    [onRtc, makePeer, send],
  );

  // Keep one connection per player in voice; we call those with a larger id.
  useEffect(() => {
    if (mode === "off" || !view || !you) return;
    const targets = new Set(
      view.players.filter((p) => p.id !== you && p.connected && p.voice !== "off").map((p) => p.id),
    );
    for (const id of [...peers.current.keys()]) if (!targets.has(id)) closePeer(id);
    for (const id of targets) {
      if (peers.current.has(id) || you > id) continue;
      makePeer(id, true);
      sendOffer(id).catch((err) => console.error(`voice offer to ${id} failed`, err));
    }
  }, [view, you, mode, makePeer, sendOffer, closePeer]);

  // After a reconnect the server has us out of voice; rejoin from scratch.
  const wasOpen = useRef(status === "open");
  useEffect(() => {
    const open = status === "open";
    if (open && !wasOpen.current && modeRef.current !== "off") {
      for (const id of [...peers.current.keys()]) closePeer(id);
      send({ t: "voice", state: modeRef.current });
    }
    wasOpen.current = open;
  }, [status, send, closePeer]);

  // Speaking indicator: poll the level meters a few times a second.
  useEffect(() => {
    if (mode === "off") return;
    const id = setInterval(() => {
      void (async () => {
        const now = new Set<string>();
        if (you && modeRef.current === "on" && (localLevel.current?.() ?? 0) > SPEAKING_LEVEL) {
          now.add(you);
        }
        for (const [peerId, p] of peers.current) {
          if ((await remoteLevel(p.pc)) > REMOTE_SPEAKING_LEVEL) now.add(peerId);
        }
        setSpeaking((prev) =>
          prev.size === now.size && [...now].every((x) => prev.has(x)) ? prev : now,
        );
      })().catch((err) => console.warn("voice level check failed", err));
    }, METER_EVERY_MS);
    return () => clearInterval(id);
  }, [mode, you]);

  const join = useCallback(async () => {
    if (modeRef.current !== "off") return;
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Voice needs a secure (https) page and a browser with microphone access.");
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      stream.current = s;
      // Created inside the tap, so iOS lets it run.
      audioCtx.current = new AudioContext();
      await audioCtx.current.resume();
      localLevel.current = meter(s);
      modeRef.current = "on";
      setMode("on");
      send({ t: "voice", state: "on" });
    } catch (err) {
      console.warn("microphone unavailable", err);
      const name = err instanceof DOMException ? err.name : "";
      setError(
        name === "NotAllowedError"
          ? "Microphone access is blocked. Allow it in your browser settings, then try again."
          : name === "NotFoundError"
            ? "No microphone found on this device."
            : "Could not start the microphone.",
      );
    }
  }, [send]);

  const setMuted = useCallback(
    (muted: boolean) => {
      if (modeRef.current === "off") return;
      for (const t of stream.current?.getAudioTracks() ?? []) t.enabled = !muted;
      modeRef.current = muted ? "muted" : "on";
      setMode(modeRef.current);
      send({ t: "voice", state: modeRef.current });
    },
    [send],
  );

  const teardown = useCallback(() => {
    for (const id of [...peers.current.keys()]) closePeer(id);
    for (const t of stream.current?.getTracks() ?? []) t.stop();
    stream.current = null;
    void audioCtx.current?.close().catch((err) => console.warn("audio context close failed", err));
    audioCtx.current = null;
    localLevel.current = undefined;
    modeRef.current = "off";
    setMode("off");
    setSpeaking(new Set());
  }, [closePeer]);

  const leave = useCallback(() => {
    if (modeRef.current === "off") return;
    teardown();
    send({ t: "voice", state: "off" });
  }, [teardown, send]);

  // Leaving the room ends voice; the socket closing tells the server.
  useEffect(() => teardown, [teardown]);

  const failed = Object.entries(links)
    .filter(([, l]) => l === "failed")
    .map(([id]) => id);

  return {
    mode,
    links,
    speaking,
    error,
    failed,
    relay: getIce().relay,
    join,
    leave,
    setMuted,
    clearError: () => setError(null),
  };
}

export type VoiceHandle = ReturnType<typeof useVoice>;

/** Loudness of the audio arriving on a connection, 0 to 1. */
async function remoteLevel(pc: RTCPeerConnection): Promise<number> {
  if (pc.connectionState !== "connected") return 0;
  let level = 0;
  (await pc.getStats()).forEach((report: { type: string; kind?: string; audioLevel?: number }) => {
    if (report.type === "inbound-rtp" && report.kind === "audio") {
      level = Math.max(level, report.audioLevel ?? 0);
    }
  });
  return level;
}
