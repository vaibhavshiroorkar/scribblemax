// Worker entry point. Static files (the built client) are served by Workers
// Assets before this code runs; only /api/* reaches here (see wrangler.jsonc).
//
//   POST /api/rooms            create a room, returns { code }
//   GET  /api/rooms/:code      room info for the join page (RoomInfo)
//   GET  /api/rooms/:code/ws   WebSocket upgrade into the room
import { CODE_LENGTH, isRoomCode, makeRoomCode, normalizeRoomCode } from "../shared/roomCode";
import { Room } from "./room";

export { Room };

const CREATE_ATTEMPTS = 5;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const rooms = env.ROOMS as DurableObjectNamespace<Room>;
    const roomStub = (code: string) => rooms.get(rooms.idFromName(code));

    if (url.pathname === "/api/rooms") {
      if (request.method !== "POST") return json({ error: "Use POST." }, 405);
      // A fresh code almost never collides, but check rather than overwrite a live room.
      for (let i = 0; i < CREATE_ATTEMPTS; i++) {
        const code = makeRoomCode(crypto.getRandomValues(new Uint32Array(CODE_LENGTH)));
        if (await roomStub(code).create(code)) return json({ code }, 201);
      }
      console.error(`room create: ${CREATE_ATTEMPTS} code collisions in a row`);
      return json({ error: "Could not create a room. Try again." }, 503);
    }

    const match = url.pathname.match(/^\/api\/rooms\/([^/]+)(\/ws)?$/);
    if (match) {
      const code = normalizeRoomCode(match[1]!);
      if (!isRoomCode(code)) return json({ error: "That is not a valid room code." }, 400);
      if (match[2]) return roomStub(code).fetch(request);
      const info = await roomStub(code).info();
      return info ? json(info) : json({ error: "Room not found." }, 404);
    }

    return json({ error: "Not found." }, 404);
  },
} satisfies ExportedHandler<Env>;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
