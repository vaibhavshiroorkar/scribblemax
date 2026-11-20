// HTTP calls to the Worker. The game itself runs over the WebSocket in useRoom.ts.
import type { RoomInfo } from "../shared/protocol";

export async function createRoom(): Promise<string> {
  const res = await reach("/api/rooms", { method: "POST" });
  const body = (await res.json()) as { code?: string; error?: string };
  if (!res.ok || !body.code) throw new Error(body.error ?? `Server said ${res.status}`);
  return body.code;
}

/** Null when the room does not exist. Throws on other failures. */
export async function getRoomInfo(code: string): Promise<RoomInfo | null> {
  const res = await reach(`/api/rooms/${encodeURIComponent(code)}`);
  if (res.status === 404) return null;
  const body = (await res.json()) as RoomInfo & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Server said ${res.status}`);
  return body;
}

/** fetch, with a plain-words error when the network itself fails. */
async function reach(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    throw new Error("Could not reach the server. Check your connection and try again.", {
      cause: err,
    });
  }
}

export function roomSocketUrl(code: string): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/api/rooms/${encodeURIComponent(code)}/ws`;
}

export function inviteUrl(code: string): string {
  return `${location.origin}/r/${code}`;
}
