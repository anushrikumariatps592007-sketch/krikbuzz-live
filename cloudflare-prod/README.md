# Krikbuzz Live — Cloudflare Workers Production Target

**Production URL:** https://krikbuzz-live.me  
**Fallback URL (`workers.dev`):** https://krikbuzz-live.anushrikumariatps592007.workers.dev

Isolated Cloudflare Workers + SQLite Durable Objects deployment package serving the unchanged existing React frontend (`../client/dist`).

## Contents
- `wrangler.toml` — Worker config (`krikbuzz-live`), custom domain `krikbuzz-live.me`, `workers_dev = true`, static assets (`../client/dist`), SQLite DO `MATCH_ROOM`.
- `src/index.js` — `/api/health`, routing `/api/*` & `/ws` to `MatchRoom("demo")`.
- `src/match-room.js` — Durable Object implementing auth, cricket simulator (2-write design), predictions/leaderboard, chat + moderation, Ask AI, async Gemini commentary, and WebSocket Hibernation replay.
- `src/cricket.js`, `src/auth.js`, `src/ai.js`, `src/ask.js` — Web Crypto & Workers-native ports of validated backend domain logic.
- `tests/run-phase10-tests.mjs` — Automated unit, integration, RBAC, 50-WS RTT-adjusted latency, restart persistence, and secret-scan suite.

## Required Secrets (via `wrangler secret put`)
- `JWT_SECRET` (minimum 32 random bytes)
- `GEMINI_API_KEY` (required for chat moderation, Ask AI, and live AI commentary)
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` (seeds admin user idempotently on first boot)

## Local Test
```powershell
npm --prefix ../client run build
node tests/run-phase10-tests.mjs
```

See [../PHASE_10_REPORT.md](../PHASE_10_REPORT.md) for measured results, quota calculations, and deployment steps.
