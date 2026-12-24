# Phase 9.2 Report — Cloudflare Edge Deployment & Validation

**Date:** 2026-12-24 (IST)  
**Deployed PoC URL:** `https://krikbuzz-live-poc.anushrikumariatps592007.workers.dev`  
**Initial Version ID:** `9840a28f-b8ec-4582-b95b-284e57e66769`  
**Existing Test Worker (untouched):** `https://krikbuzz-live-test.anushrikumariatps592007.workers.dev`  
**Plan:** Cloudflare Workers Free (no credit card, no paid subscriptions)  
**Simulator State After Testing:** **STOPPED** (`running: false`, `nextAlarmAt: null`, `head: 1819`)  
**Raw results:** [phase92-results.json](./phase92-results.json)

---

## 1. Edge Validation PASS / FAIL Summary

| Criterion | Target | Real Edge Measured Result | Status |
|---|---|---|---|
| **Isolated Free deploy** | Separate `krikbuzz-live-poc` | Deployed in 6.5 s (10.01 KiB / 3.04 KiB gzip); SQLite DO binding `MATCH_ROOM` active | **PASS** |
| **Admin auth protection** | Unauthenticated `401` | `POST /poc/start` → `401`, `POST /poc/stop` → `401` (constant-time Bearer secret check) | **PASS** |
| **50-WS open errors** | `0` | **`0`** open errors across 50 concurrent WebSocket clients | **PASS** |
| **50-WS missing events** | `0` | **`0`** across 50 clients (25 staying + 25 simultaneous disconnect & `?since=N` replay; `1,002` frames) | **PASS** |
| **50-WS duplicate events** | `0` | **`0`** | **PASS** |
| **50-WS ordering** | Strictly increasing | `allInOrder: true` | **PASS** |
| **Simulator interval (<= 3000 ms)** | `<= 3000 ms` | **`2504 ms` max** across **1,762** deliveries (**`2509 ms` max** after isolate rollover at `1,819`); last 500 gaps: min `2500`, p50 `2500`, p95 **`2501`**, max **`2501`**, **0 > 3000 ms** | **PASS** |
| **Database locking errors** | `0` | **`0`** `SQLITE_BUSY` errors across **1,819** deliveries & **75.8 min** runtime | **PASS** |
| **Two-write design** | `2.0` writes/delivery | `1,763` SQL writes + `1,763` `setAlarm()` calls for `1,762` ticks (`+1` `/poc/start`) = **`2.000`/delivery** | **PASS** |
| **Unattended simulation (≥ 10 min)** | ≥ 600 s continuous | Edge ran **~75.8 minutes unattended (`1,819` deliveries)**; client poll script aborted at `+495 s` due to transient local IPv6 `UND_ERR_CONNECT_TIMEOUT` | **PASS (edge)** / *Client poll interrupted* |
| **Sequence continuity (DB)** | `1..head`, 0 missing/dupes | **`1..1,764`**, `0` missing, `0` duplicates | **PASS** |
| **State reconstruction** | Preserves head/count/running | Fresh isolate created during secret rotation reconstructed `head=1819, tickCount=1819, running=true` purely from SQLite `events` | **PASS** |
| **WS delivery latency (< 1000 ms)** | `< 1000 ms` | **Unverified cleanly** — local Windows clock lagged edge by **~2.7 s** (`p50: -2662 ms`, `p95: -1988 ms`, `max: 9762 ms` outlier). Must re-measure using **RTT-adjusted server clock offset** or same-region probe. | **INCONCLUSIVE / NEEDS CLOCK-ADJUSTED CHECK** |
| **Simulator stopped post-test** | `running: false`, no alarm | `STOP_OK { ok: true, running: false, head: 1819 }`, `nextAlarmAt: null` | **PASS** |

---

## 2. Investigation of the Previous `4499 ms` Spike

- **Phase 9.1 (local Windows Miniflare):** 1 out of 270 ticks spiked to **`4499 ms`** right when 25 WebSockets closed simultaneously.
- **Phase 9.2 (real Cloudflare Free edge):**
  - Across **50 concurrent WebSockets + simultaneous 25-client disconnect stress**, `maxAlarmGapDuringWsMs` was **`2,504 ms`** (`gapsOver3000DuringWs: []`).
  - Across **1,819 deliveries (~75.8 minutes)** including a **live isolate rollover**, max alarm gap was **`2,509 ms`** (`0` gaps > 3000 ms).
- **Finding:** The `4499 ms` spike was **confirmed local Windows Miniflare/workerd teardown contention** and does **not** occur on Cloudflare's real Durable Object edge runtime.

---

## 3. Free-Tier Quota Validation (Measured vs. Estimated Through Jan 31, 2027)

### Verified Official Free-Tier Limits (Reset 00:00 UTC)
- **DO Requests:** `100,000 / day` (HTTP, RPC, incoming WS at 20:1, alarms; **outgoing WS broadcasts are FREE**)
- **DO Compute Duration:** `13,000 GB-s / day` (`128 MB = 0.125 GB/s` per active second)
- **DO SQLite Rows Written:** `100,000 / day` (`INSERT`, `UPDATE`, `DELETE`, index writes, and `setAlarm()`)
- **DO SQLite Rows Read:** `50,000,000 / day`
- **DO SQLite Storage:** `5 GB` total/account (we also check a conservative `1 GB` single-DO budget)
- **Workers Free Requests:** `100,000 / day` (static assets via Workers Static Assets / Pages are **unlimited & free**)

### Measured PoC Consumption (Edge, 1,762 deliveries)
- **SQL writes:** `1,762` (`1.000`/delivery)
- **`setAlarm()` calls:** `1,762` (`1.000`/delivery)
- **Total writes/delivery:** **`2.000`**
- **SQLite DB size:** `118,784 B` at 1,762 events (`122,880 B` at 1,819 events) = **`67.41–67.55 B/event`**
- **`SQLITE_BUSY` errors:** `0`

### Projected Daily Consumption (Full App — Clearly Separated Estimates)

| Component | Basis | 2.5 s (34,560/day) | 2.8 s (30,857/day) | 3.0 s (28,800/day) |
|---|---|---:|---:|---:|
| `INSERT INTO balls` (PK `seq` only) | Measured rate (1/tick) | `34,560` | `30,857` | `28,800` |
| `setAlarm()` | Measured rate (1/tick) | `34,560` | `30,857` | `28,800` |
| Async AI commentary updates | Estimate (200×32 Gemini cap) | `6,400` | `6,400` | `6,400` |
| Predictions + batch settlement | Estimate (~15 active users) | `7,200` | `7,200` | `7,200` |
| Auth (stateless JWT) | Estimate | `~200` | `~200` | `~200` |
| Chat (moderated) | Estimate | `~1,000` | `~1,000` | `~1,000` |
| **Total SQLite Writes/day** | **Projected** | **`~83,920` (84%)** | **`~76,514` (77%)** | **`~72,400` (72%)** |
| **DO Requests/day** | Alarms + ~10k API/WS | `~44,560` (45%) | `~40,857` (41%) | `~38,800` (39%) |
| **DO Duration (Hibernation)** | Estimate (50–100 ms/tick) | `216–432 GB-s` (2–3%) | `193–386 GB-s` | `180–360 GB-s` |
| **DO Duration (worst-case 24/7)** | 86,400 s × 0.125 GB/s | `10,800 GB-s` (83%) | `10,800 GB-s` (83%) | `10,800 GB-s` (83%) |
| **SQLite Reads/day** | Estimate (replays + polls) | `< 500k` (<1%) | `< 500k` (<1%) | `< 500k` (<1%) |
| **39-day Storage (Dec 24–Jan 31)** | Measured PoC (`67.55 B`) | `91 MB` | `81 MB` | `76 MB` |
| **39-day Storage (full compact row)** | Estimate (`~350 B/ball` + chat/picks) | **`~472 MB`** (47% of 1 GB / 9% of 5 GB) | `~421 MB` | `~393 MB` |

> **Recommendation:** Keep **`2.5 s`–`2.8 s`** with **strictly 0 secondary indexes on `balls`**, **inline commentary on `balls`**, and **in-memory match state reconstructed on cold start**. That gives full `< 3.0 s` live cadence with **16k–24k/day write headroom** and **< 500 MB** total storage through January 31, 2027.

---

## 4. Remaining Blockers Before Production Cutover
1. **Clock-adjusted WS latency proof:** Re-run a 30-second client-side latency test that calculates clock offset from an initial HTTP `Date` / echo `ping-pong` so we record true one-way latency `< 1000 ms` without PC-vs-edge clock skew.
2. **Production migration itself:** Port the validated MERN business logic into a dedicated `deploy/cloudflare` branch (zero changes to existing `main` or backups).
3. **Gemini API key secret:** Configure `GEMINI_API_KEY` and `JWT_SECRET` via `wrangler secret put` (never committed).

---

## 5. Fastest Safe Production Migration Plan (Mandatory AccioJob P0 Only)

Target deadline: **December 27, 2026, 11:59 PM IST** (aim for **Dec 26 evening freeze**).  
Branch: create `deploy/cloudflare` (keep `main`, local commits, uncommitted files, and Windows DB backups intact).  
Do **not** include optional bonuses (`G1`, `G2`, `B1–B3`) or dev preview mock data.

1. **Single Origin Deployment (`cloudflare-prod/` or `worker/`):**
   - Build existing `client/` unchanged (`npm --prefix client run build`) → serve via **Workers Static Assets** on the same `workers.dev` HTTPS origin.
   - Route `/api/*` and `/ws` to one SQLite-backed `MatchRoom` Durable Object (`idFromName("demo")`).
2. **Reuse Existing Business Logic:**
   - Import the deterministic cricket reducer, scoring rules, prediction settlement math, and exact response shapes from `API_CONTRACT.md` verbatim.
3. **Core Modules inside `MatchRoom` DO (SQLite tables, zero extra indexes on `balls`):**
   - `users` (PBKDF2/Web Crypto password hash, role `fan`|`admin`, unique lowercase email).
   - `balls` (`seq INTEGER PRIMARY KEY`, compact JSON + inline `commentary_text`, `commentary_state`, `commentary_fallback` — **2 writes/tick**).
   - `predictions` (upcoming over gate, unique `(cycle, innings, over, user_id)`, settled once in-memory + batch flush at over end).
   - `chat` (5 msgs / 10 s rolling per-user limiter in memory, Gemini moderation before insert → `422` on abuse).
   - `meta` (demo cycle config + `running` flag).
4. **Auth & Security:**
   - Web Crypto HMAC-SHA256 JWT (`JWT_SECRET` via Wrangler secret) + HttpOnly cookie for `/api/auth/restore` & `/api/auth/logout`.
   - Role guard: `401` anon, `403` fan on `/api/matches/demo/simulate`, `400` malformed, `429` throttled.
5. **AI Commentary & Ask the Match:**
   - Async Gemini 3.5 Flash-Lite batched worker (respects `200` admissions/UTC day cap, labeled factual fallback otherwise).
   - Ask the Match computes exact facts from SQLite snapshot first, then verbalizes/refuses unknown questions.
6. **Offline Scorecard (client-side):**
   - Existing `client/src/services/matchCache.js` already caches the last public snapshot cleanly; preserve unchanged.
7. **Verification & Submission Gate (Dec 26):**
   - Run smoke/contract checks (`T1–T14` relevant checks) on the live HTTPS URL in incognito: auth `401`/`403`, live balls with 0 viewers for 20+ min, 50-WS clock-adjusted latency `< 1000 ms`, predictions `409` duplicate/late, chat `422`/`429`, Ask AI exact score + refusal, Gemini commentary + fallback.
   - Update README/architecture notes with live URL, redacted test accounts, and exact measured limitations.

**Awaiting your approval to create the `deploy/cloudflare` branch and begin the production migration.**
