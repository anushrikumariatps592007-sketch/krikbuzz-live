// Production Cloudflare Worker entry point for Krikbuzz Live.
// Static assets (existing client/dist) are served free via [assets].
// All /api/* and /ws routes hit the single SQLite-backed MatchRoom Durable Object.

export { MatchRoom } from "./match-room.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      if (request.method !== "GET") {
        return Response.json({ error: "Method not allowed." }, { status: 405 });
      }
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname.startsWith("/api/") || url.pathname === "/ws") {
      const stub = env.MATCH_ROOM.get(env.MATCH_ROOM.idFromName("demo"));
      return stub.fetch(request);
    }

    // Fallback to Workers Static Assets binding when invoked directly
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not found", { status: 404 });
  }
};
