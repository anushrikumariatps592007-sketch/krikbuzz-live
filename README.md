# Krikbuzz Live

**Live Production URL:** [https://krikbuzz-live.me](https://krikbuzz-live.me)  
**Fallback URL (`workers.dev`):** [https://krikbuzz-live.anushrikumariatps592007.workers.dev](https://krikbuzz-live.anushrikumariatps592007.workers.dev)  
**Author:** Anushri Kumari  
**Event:** AccioJob Full Stack Developer — Build Round 2 (December 2026)

Krikbuzz Live is a real-time, always-live cricket match centre featuring an unattended ball-by-ball simulator, native WebSocket streaming with contiguous reconnect replay, over-based fan predictions and live leaderboard, AI-moderated fan chat, grounded AI commentary, and a multilingual Ask the Match assistant.

---

## Architecture Overview

- **Production (Cloudflare Free, \$0/month):** Single-origin HTTPS/WSS deployment via **Cloudflare Workers Static Assets** (`client/dist`) + one **SQLite-backed Durable Object** (`MatchRoom("demo")`) with the **WebSocket Hibernation API** and recurring **Durable Object Alarms** (`TICK_MS = 2700 ms`).
- **Original MERN Implementation (preserved in `server/`):** Node.js, Express, `ws`, Mongoose, and MongoDB replica set (kept intact for local development history and verification evidence). Production migrated to Cloudflare Workers + Durable Objects because Oracle Cloud required card verification, Azure for Students rejected registration, Atlas authentication failed, and Windows Application Control blocked local `mongod`.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [PROJECT_UNDERSTANDING.md](PROJECT_UNDERSTANDING.md) for detailed diagrams, schema design, and walkthrough Q&A.

---

## Core Features

- **Authentication & RBAC:** Signup, login, logout, session restore (`kb_session` `HttpOnly; SameSite=Strict; Secure` cookie), Web Crypto PBKDF2-SHA256 password hashing, HMAC-SHA256 JWT (30-min TTL), `fan` and `admin` roles (`401`/`403` enforced server-side).
- **Always-Live Cricket Simulator:** Deterministic reducer with SHA-256 draw, legal-ball/wide/no-ball/free-hit rules, wickets, over rotation, innings transitions, and automatic match restart. Two-write-per-delivery design (`1 INSERT` + `1 setAlarm()`).
- **Real-Time WebSocket Streaming:** Native WebSockets (`/ws?matchId=demo&since=N`), ordered reconnect replay with zero missing or duplicate events, RTT-adjusted latency checks, and IndexedDB public scorecard fallback.
- **Predictions & Leaderboard:** Upcoming-over prediction locking, unique `(cycle, innings, over, user)` constraint, three buckets (`0-5`, `6-10`, `11+`), atomic settlement (`10`, `3`, `0` points), live rankings, and personal history.
- **Moderated Fan Chat:** Persistent real-time chat with rolling `5 messages / 10 seconds` per-user rate limit, `Idempotency-Key` protection, and **fail-closed Gemini AI moderation** (`422` on abuse, `503` if moderation unavailable).
- **AI Commentary & Ask the Match:** Asynchronous grounded **Gemini 3.5 Flash-Lite** commentary (capped at `200` batches/UTC day, factual fallback clearly separated from AI text) and deterministic fact-verified Ask AI supporting English, Hindi, and Hinglish with strict refusal of unknown/adversarial questions.

---

## Technology Stack

- **Frontend:** React 19, Vite, React Router, Tailwind CSS, Lucide Icons, IndexedDB public cache
- **Production Backend:** Cloudflare Workers, SQLite-backed Durable Objects, Web Crypto API, WebSocket Hibernation API, Wrangler
- **Original Backend (`server/`):** Node.js, Express, `ws`, Mongoose, MongoDB Replica Set, Zod
- **AI Provider:** Google Gemini (`gemini-3.5-flash-lite`) via server-only API key
- **Domain & Hosting:** Namecheap free `.me` + Cloudflare Free plan

---

## Local Installation & Testing

### Frontend Build
```powershell
npm --prefix client install
npm --prefix client run build
```

### Cloudflare Worker Local Validation (`cloudflare-prod/`)
```powershell
node cloudflare-prod/tests/run-phase10-tests.mjs
node cloudflare-prod/tests/benchmark-sql-reads.mjs
node cloudflare-prod/tests/secret-scan.mjs
```

### Required Production Secrets (`wrangler secret put`)
Never commit real secrets. Configure inside `cloudflare-prod/`:
- `JWT_SECRET` (minimum 32 random bytes)
- `GEMINI_API_KEY` (Google AI Studio key for moderation, commentary, and Ask AI)
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` (seeds the admin account idempotently on first boot)

See [.env.example](.env.example) for local MERN variables.

---

## API & WebSocket Summary

Full contract: [API_CONTRACT.md](API_CONTRACT.md)

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /api/health` | Public | Returns `{"status":"ok"}` |
| `POST /api/auth/signup` | Public | Register `fan` account (`201`, `409` dup) |
| `POST /api/auth/login` | Public | Sign in (`200`, `401` invalid) |
| `POST /api/auth/restore` | Browser header + cookie | Restore active session without minting a new token |
| `POST /api/auth/logout` | Browser header | Clear `kb_session` cookie |
| `GET /api/auth/me` | Bearer | Current user profile |
| `GET /api/matches` | Public | Atomic match snapshot, scorecard, open window, last 6 balls |
| `GET /api/matches/:id/balls?since=N` | Public | Contiguous delivery replay (`400`/`404`/`409`) |
| `WS /ws?matchId=demo&since=N` | Public | Live stream + ordered replay + `sync` + `ping`/`pong` |
| `POST /api/matches/:id/predictions` | Fan Bearer | Place upcoming-over pick (`201`, `409` closed/dup, `403` admin) |
| `GET /api/matches/:id/predictions` | Bearer | Personal history & accuracy stats |
| `GET /api/matches/:id/leaderboard` | Public | Live cycle rankings (no fabricated rows) |
| `GET /api/matches/:id/chat?since=N` | Public | Latest 100 or incremental chat history |
| `POST /api/matches/:id/chat` | Bearer | Moderated chat (`201`, `422` abuse, `429` rate limit, `503` unavailable) |
| `GET /api/matches/:id/commentary` | Public | Current-cycle AI & fallback commentary lines |
| `POST /api/matches/:id/ask` | Bearer | Grounded match Q&A (`200` answer or refusal) |
| `POST /api/matches/:id/simulate` | Admin Bearer | Ensure demo simulator is running (`401`/`403`/`200`) |

---

## Evaluator Test Account Instructions

- Create a disposable **fan** account directly on [https://krikbuzz-live.me/signup](https://krikbuzz-live.me/signup) to test predictions, leaderboard, fan chat, Ask AI, and profile views.
- Public match viewing, live WebSocket scores, leaderboard, chat reading, and commentary work without logging in.
- **Admin credentials are never published.** Admin-only `/api/matches/demo/simulate` returns `401` (anonymous) and `403` (fan) as verified in production.

---

## Free-Tier Quota Optimization & Honest Limitations

- **O(1) SQLite read optimization (Phase 12.1):** Initial deployment hit 90% of Cloudflare's `5,000,000 rows_read/day` limit due to unbounded full-table scans on `balls`. Replaced with an in-memory bounded commentary queue (`≤ 96` entries), `lastBallsCache`, `lbCache`, and PK range bounds (`seq >= startSeq`). Local 1/7/40-day benchmarks show **constant O(1) reads** (~`175.6k/day` projected, ~`3.5%` of limit). **Post-reset production dashboard confirmation is pending after `25 Dec 2026, 05:30 AM IST`.**
- **AI Commentary Coverage:** Under Gemini's free-tier daily cap (`200` batches × `32` lines = `6,400`/day max), AI commentary covers up to **~20%** of `32,000` daily deliveries at `2700 ms`. Remaining deliveries display clearly labeled factual fallback text — **never** misrepresented as AI-generated.
- **Full PWA Installation:** Safe `manifest.webmanifest` and `sw.js` exist on remote `origin/main` (`68854cd`) and are pending final merge/deploy; IndexedDB offline public scorecard caching is already active.
- **Optional Bonuses (`G1`, `B1`, `B3`):** Redis horizontal scaling (superseded on Cloudflare by single-writer DO), Web Push, and Voice Ask are not deployed in production.

---

## Genuine AI Usage Disclosure

- **Runtime AI:** Google Gemini `gemini-3.5-flash-lite` powers chat moderation, batched delivery commentary (validated by strict sentence-template grounding), and Ask the Match fact-key selection. Deterministic fallback commentary is explicitly separated from AI-generated lines.
- **Development Assistance:** AI coding assistants (Codex and Antigravity) were used for architecture planning, code review, Cloudflare Workers migration, SQLite query auditing, test authoring, and documentation drafts. All production behavior, limits, and test results reported in this repository reflect actual tool outputs and verified runs.
