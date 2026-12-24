# Krikbuzz Live — Complete Project Understanding & Walkthrough Guide

Prepared for Anushri Kumari's AccioJob Build Round 2 walkthrough.

---

## 1. Complete Architecture at a Glance

- **Frontend (`client/`):** React 19 + Vite SPA styled with dark green & gold design system (`editorial.css`, `index.css`). Routes include Home, Live Match Centre (`/matches/demo`), Predictions, Leaderboard, Fan Chat, Match Insights / Ask AI, Login, Signup, Profile, and Admin Dashboard.
- **Production Backend (`cloudflare-prod/`):** Single Cloudflare Worker (`krikbuzz-live`) on **Cloudflare Free (\$0/month)**:
  - Serves `client/dist` via **Workers Static Assets** (unlimited free bandwidth & requests).
  - Handles `GET /api/health` directly at the edge (`200 {"status":"ok"}`, zero DB touch).
  - Routes all `/api/*` and `/ws` upgrades to **one SQLite-backed Durable Object** (`MatchRoom`, ID `"demo"`).
- **Custom Domain:** `https://krikbuzz-live.me` (Namecheap free `.me` + Cloudflare DNS/SSL) with `https://krikbuzz-live.anushrikumariatps592007.workers.dev` kept active as fallback.
- **Original MERN Backend (`server/`):** Preserved intact in the repository (Express, `ws`, Mongoose, MongoDB replica set). Migrated to Cloudflare because Oracle Cloud required card verification, Azure for Students rejected registration, Atlas auth failed, and Windows Application Control blocked local `mongod`.

---

## 2. Frontend & Backend Flow

1. Browser loads `https://krikbuzz-live.me/` → static assets served free from Cloudflare edge.
2. `AuthProvider` calls `POST /api/auth/restore` with `X-Krikbuzz: browser` + `kb_session` cookie.
   - Valid session → restores `{ token, user }` into memory.
   - No cookie → `{}` (guest mode).
   - Backend outage → **never blocks public pages**; renders guest mode with non-blocking status banner and bounded exponential retries (`5 s → 10 s → 20 s`, max 3 retries).
3. `useMatch` loads last verified public snapshot from IndexedDB (`matchCache.js`), then calls `GET /api/matches` and opens `WSS /ws?matchId=demo&since=<head>`.
4. On backend outage, `useMatch` backs off up to `MAX_RETRIES = 6`, stops hammering, and keeps the last verified scorecard visible with `Offline` status.

---

## 3. Authentication & Authorization (`cloudflare-prod/src/auth.js`)

- **Password hashing:** Web Crypto **PBKDF2-SHA256** (`100,000` iterations, random 16-byte salt, constant-time comparison).
- **Tokens:** **HMAC-SHA256 JWT** (`JWT_SECRET` ≥ 32 bytes stored in Wrangler secret), 30-min TTL, checks `iss`, `aud`, `exp`, `sub`, `role`.
- **Browser cookie:** `kb_session` (`HttpOnly; SameSite=Strict; Secure; Path=/api/auth`). Only minted on signup/login with `X-Krikbuzz: browser`; `/restore` never mints a fresh token.
- **Server-side RBAC:** Every protected route validates the JWT AND fetches the active user & role from SQLite. `POST /api/matches/demo/simulate` requires `admin` (`401` anon, `403` fan). `POST /api/matches/demo/predictions` requires `fan` (`403` admin). Role injection in signup is rejected with `400`.

---

## 4. Database Schema (Embedded SQLite inside `MatchRoom`)

- **`meta`** (1 row): `cycle`, `innings`, `start_seq`, `overs_limit`, `seed`, `first_bat`, `status`, `running`, `previous_json`, `innings1_json`, `innings2_json`, `ai_budget_day`, `ai_budget_used`. Updated **only** on innings/cycle transitions or AI budget increments.
- **`balls`** (**PK `seq` ONLY, zero secondary indexes**): `seq`, `cycle`, `innings`, `over_no`, `delivery`, `data` (JSON), `commentary_state`, `commentary_text`, `commentary_fallback`, `commentary_ready_at`, `commentary_model`, `commentary_attempts`.
- **`users`**: `id`, `email` (`UNIQUE`), `name`, `role`, `password_hash`, `active`, `created_at`.
- **`predictions`**: `id`, `match_id`, `cycle`, `innings`, `over_no`, `user_id`, `bucket`, `state`, `actual`, `points`, `settled_seq`, `settled_at`, `created_at`, `UNIQUE(cycle, innings, over_no, user_id)`.
- **`chat`**: `number` (PK), `match_id`, `user_id`, `request_id`, `name`, `text`, `at`, `UNIQUE(match_id, user_id, request_id)`.

---

## 5. WebSocket Reconnect & Replay

- Uses **WebSocket Hibernation API** (`this.ctx.acceptWebSocket(server)`), supporting up to `32,768` sockets per DO; outgoing broadcasts are **free** (not billed as requests).
- On upgrade `/ws?matchId=demo&since=S`:
  1. Validates method, `Upgrade: websocket`, Origin, room capacity, match slug, safe integer cursor (`400`/`403`/`404`/`409`/`426`/`429`).
  2. Streams contiguous committed rows `S < seq <= targetHead` in pages of 250.
  3. Sends `{ type: "sync", matchId: "demo", head: targetHead, phase: "live" }`.
- Only `ball` events advance the client replay cursor. `commentary`, `chat`, and `leaderboard` events carry no `seq`.
- Latency is measured with **RTT-adjusted clock offset** using `ping` → `{ type: "pong", serverTs }`, and excluding historical replay frames received before `sync`.

---

## 6. Cricket Simulator (`cloudflare-prod/src/cricket.js`)

- Deterministic **SHA-256 draw** keyed by `(seed, seq)` so retries never diverge.
- Full rules: wides (`+1`, not legal), no-balls (`+1 + bat`, not legal, triggers `freeHit`), no bowled/caught on free hit, strike rotation on odd runs & over ends, 5 rotating bowlers, wickets, target chase, tie/runs/wickets result, automatic cycle restart.
- Runs via **self-healing Durable Object Alarm** (`TICK_MS = 2700 ms`, ~`32,000` deliveries/day). On transient failure, `catch` always reschedules the next alarm.
- **Cold-start reconstruction:** replays current cycle's persisted `balls` (`seq >= startSeq`) through `score()` to restore exact `head`, `innings1`, `innings2`, and `lastBallsCache` in memory.

---

## 7. Prediction Scoring & Leaderboard

- Open window = next unstarted over (`lastBall.over + 1` in current innings, or `1` at innings start). First attempt (even a wide/no-ball) locks that over!
- Optional `If-Match: "<cycle>"` catches delayed requests across cycle boundaries (`409`).
- Buckets: `0-5` (0), `6-10` (1), `11+` (2). Points: **10** (exact), **3** (adjacent bucket), **0** (opposite).
- Atomic settlement runs inside the **same `transactionSync()`** as the closing ball (includes extras!). Unstarted overs at innings end are marked `void`.
- Leaderboard is derived from `predictions WHERE state = 'settled'`, cached in memory (`lbCache`), invalidated only when `lbVersion` changes.

---

## 8. AI Moderation, Commentary & Ask the Match

- **Chat moderation (`M5b`):** fail-closed Gemini `gemini-3.5-flash-lite` classification in English, Hindi, and Hinglish **before** insert. Abuse → `422` (never saved or broadcast); AI outage/missing key → `503`. Rolling `5 msgs / 10 s` per-user limiter (`429` + `Retry-After: 10`) + `Idempotency-Key` (`409`).
- **Commentary (`M6a`):** batched up to 32 deliveries (or 75 s fill threshold), capped at `200` batches/UTC day (`6,400` lines/day ≈ **~20%** of 32k deliveries). Every returned line must pass strict regex/template grounding (`isGroundedCommentary`). Deterministic fallback is stored separately and **never** labeled AI-generated.
- **Ask the Match (`M6b`):** computes exact facts deterministically from the current innings snapshot, rejects adversarial/weather/historical/numeric questions upfront, asks Gemini to pick one fact key and echo it verbatim, and renders localized English, Hindi, or Hinglish answers with `(Match C, innings I, #seq)`.

---

## 9. Quota Optimization & Write-Budget Guard

- **Why the 4.5M `rows_read` alert happened:** `runCommentaryBatch()`, `/commentary`, `/ask`, and `settleOver` originally ran full `SCAN balls` queries with no `seq` lower bound.
- **O(1) fix (Phase 12.1):**
  - In-memory bounded commentary queue (`≤ 96` items, cold-rebuilt via `WHERE seq > head - 96`, exact PK lookups on expire/batch).
  - `lastBallsCache` (0 reads on `/api/matches`) and `lbCache` (0 reads on unchanged `/leaderboard`).
  - `seq >= startSeq` / `seq >= overLower` PK bounds on `/commentary`, `/ask`, and `settleOver`.
  - Projected `rows_read`: **`~175.6k/day` (3.5% of 5M)** — constant O(1) even at Day 40 (1.28M rows)!
- **Write-budget guard (Phase 12.2):** `reconstructWriteBudgetFloor()` computes a conservative UTC elapsed-time floor on restart (0 SQL reads); `trackWrite()` counts rows, unique index writes, `persistMeta()`, and `setAlarm()`. Above `82,000` writes/UTC day, non-essential AI commentary DB writes pause automatically while live balls, alarms, predictions, and chat continue.

---

## 10. 50 Important Walkthrough Questions & Answers

1. **What is Krikbuzz Live?** An always-live, real-time cricket match centre with unattended simulation, WebSocket replay, over predictions, moderated fan chat, and grounded AI features.
2. **Where is it deployed and how much does it cost?** `https://krikbuzz-live.me` on Cloudflare Free (\$0/month) with a free Namecheap `.me` domain.
3. **Why did you move from MERN to Cloudflare?** Oracle required card verification, Azure for Students rejected registration, Atlas auth failed, and Windows blocked local `mongod`.
4. **Is the original MERN code preserved?** Yes, untouched in `server/` with full historical commits and tests.
5. **What is a Durable Object?** A globally unique, single-threaded compute + embedded SQLite storage instance (`MatchRoom("demo")`) that guarantees strong consistency without distributed locks.
6. **Why only one Durable Object?** Prevents split-brain writes and keeps worst-case 24/7 compute duration (`10,800 GB-s`) under the Free `13,000 GB-s/day` cap.
7. **How does the app serve frontend and backend from one origin?** Cloudflare Workers Static Assets serves `client/dist` free; `run_worker_first` sends `/api/*` and `/ws` to the Worker/DO.
8. **How do you eliminate CORS issues?** Same HTTPS/WSS origin (`https://krikbuzz-live.me`), with Origin validated dynamically against `new URL(request.url).origin`.
9. **How does password hashing work on Workers?** Web Crypto PBKDF2-SHA256 with random 16-byte salt and `100,000` iterations, compared in constant time.
10. **How are JWTs signed and verified?** Web Crypto HMAC-SHA256 with `JWT_SECRET` (≥ 32 bytes), 30-min expiry, validating `iss`, `aud`, `exp`, and active DB role.
11. **Why use `kb_session` cookie + Bearer header?** Cookie (`HttpOnly; SameSite=Strict; Secure; Path=/api/auth`) supports browser session restore on reload; Bearer header authorizes API calls.
12. **Does `/api/auth/restore` mint a new token?** No — it validates and returns the existing token with its original expiry.
13. **How do you prevent role escalation on signup?** Strict allow-list (`name`, `email`, `password` only); `role` is rejected with `400` and hardcoded to `'fan'`.
14. **How is admin access enforced?** Admin account is seeded from Wrangler secrets (`ADMIN_EMAIL`/`ADMIN_PASSWORD`), and `/simulate` returns `401` anon / `403` fan.
15. **What happens if `auth/restore` fails during an outage?** `Auth.jsx` never blocks public routes; it renders guest mode with a non-blocking banner and bounded backoff (`5 s → 10 s → 20 s`, max 3).
16. **How is ball randomness deterministic?** `draw(seed, seq, freeHit)` hashes `seed:seq` with SHA-256 so retries yield the exact same outcome.
17. **What happens on a wide or no-ball?** Adds 1 extra without advancing `legal`; no-ball also adds bat runs and sets `freeHit = true`.
18. **Can a batter be bowled on a free hit?** No — `score()` throws on `bowled`/`caught` when `freeHit` is true.
19. **How do you prevent duplicate sequence numbers?** Single-threaded DO + `seq INTEGER PRIMARY KEY` inside `transactionSync()`.
20. **What is the two-write-per-delivery design?** Each normal tick executes `1 INSERT INTO balls` + `1 setAlarm()` (no `meta` update, no secondary index writes).
21. **How does the simulator survive isolate restarts?** `reconstructState()` replays the current cycle's `balls` (`seq >= startSeq`) through `score()` and reschedules `setAlarm()` if running.
22. **What if an alarm throws a transient error?** `catch` logs the warning and reschedules `setAlarm(Date.now() + max(tickMs, 5000))` so simulation never stops silently.
23. **Why choose `TICK_MS = 2700 ms`?** Stays strictly under `3000 ms` (`32,000`/day) while leaving ~`21%` daily SQLite write headroom under `100,000/day`.
24. **What is the WebSocket Hibernation API?** Lets idle DOs sleep while keeping up to `32,768` WebSockets open, saving compute duration; outgoing broadcasts are free.
25. **How does reconnect replay avoid gaps and duplicates?** Client passes `?since=<lastSeq>`; DO replays strictly `since < seq <= targetHead` ascending, then sends `sync`.
26. **Do chat or leaderboard events advance the ball cursor?** No — only `type: "ball"` carries `seq`.
27. **How did you measure real WebSocket latency?** With RTT-adjusted clock offset using `ping` → `{ type: "pong", serverTs }`, excluding pre-`sync` replay frames.
28. **What was the Phase 9.2 `4499 ms` spike?** Local Windows Miniflare WS-teardown contention; on real Cloudflare edge, max gap across 1,819 ticks was `2509 ms` with `0` `SQLITE_BUSY`.
29. **How does `useMatch` handle offline/outage states?** Restores last verified IndexedDB snapshot (`matchCache.js`), caps retries at `MAX_RETRIES = 6`, and shows `Offline` status.
30. **When is a prediction over locked?** On the first delivery attempt of that over (even a wide or no-ball).
31. **What prevents a user from submitting two picks for the same over?** `UNIQUE(cycle, innings, over_no, user_id)` returning `409`.
32. **What is `If-Match: "<cycle>"` for?** Catches delayed requests across cycle boundaries so an old pick cannot land on the next cycle's same over number.
33. **How are prediction points calculated?** `0-5`, `6-10`, `11+` buckets; exact = `10`, adjacent = `3`, opposite = `0`.
34. **When and how are picks settled?** Atomically inside the same `transactionSync()` as the over's closing ball, summing `total` including extras; unstarted overs at innings end are `void`.
35. **Is the leaderboard hardcoded or mocked?** Never — it is computed directly from settled `predictions` rows, cached in memory until `lbVersion` changes.
36. **How is chat spam prevented?** In-memory rolling limiter: max `5` messages per `10` seconds per user (`429` + `Retry-After: 10`), plus `Idempotency-Key` (`409`).
37. **How does AI moderation stay safe?** Fail-closed: Gemini classifies before insert; abuse returns `422` (never stored/broadcast), outage returns `503`.
38. **Why did Gemini initially return `503` on Workers?** Workers `fetch()` rejected `redirect: "error"`; switching to `redirect: "manual"` fixed it immediately.
39. **How is AI commentary grounded against hallucinations?** Strict sentence-template check (`isGroundedCommentary`) verifying exact bowler, striker, and outcome; rejects anything else.
40. **Is fallback commentary labeled as AI?** Never — deterministic fallback is stored in `commentary_fallback` and clearly separated from `commentary_state = 'ready'`.
41. **What is actual AI commentary coverage?** Free-tier cap is `200` batches × `32` lines = `6,400`/day (~**20%** of 32k deliveries at `2700 ms`).
42. **How does Ask the Match prevent hallucinations?** Deterministic code computes facts first, regex blocks adversarial/unknown prompts, and Gemini must pick a valid key and copy the fact verbatim.
43. **Does Ask the Match support Hindi and Hinglish?** Yes — `detectLanguage()` renders pre-verified localized facts after key selection (never lets the model translate numbers).
44. **What caused the 4.5M `rows_read` quota alert?** Unbounded `SCAN balls` queries in `runCommentaryBatch()`, `/commentary`, `/ask`, and `settleOver`.
45. **How did Phase 12.1 fix `rows_read` without extra writes?** In-memory bounded commentary queue (`≤ 96` entries), `lastBallsCache`, `lbCache`, and PK lower bounds (`seq >= startSeq`).
46. **How did local 1/7/40-day benchmarks prove it's O(1)?** `EXPLAIN QUERY PLAN` switched every query from `SCAN balls` to `SEARCH balls USING INTEGER PRIMARY KEY`, keeping reads flat from 32k to 1.28M rows.
47. **What protects `rows_written` from hitting 100k/day?** Two-write design, zero secondary indexes on `balls`, and the Phase 12.2 `82,000`/day write-budget guard that pauses AI commentary writes first.
48. **Why did Git push pause during Phase 12.1?** Local `main` (`88aa31d`) and `origin/main` (`4f3d277`) diverged (`ahead 2, behind 5`) and sandbox blocks `.git/index.lock`; safe merge commands are documented.
49. **How were secrets protected?** Uploaded strictly via `wrangler secret put` (never committed, echoed, or logged); `.gitignore` excludes `.env*`, `.dev.vars`, `.wrangler/`, `*.sqlite*`, and `server/.local/`.
50. **What is the biggest current limitation to mention honestly?** Daily `rows_read` recovery awaits the `25 Dec 2026, 05:30 AM IST` reset for live dashboard confirmation, and Gemini free-tier commentary covers ~20% of 24/7 deliveries with factual fallback for the rest.
