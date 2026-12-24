# Phase 12.1 — Critical `rows_read` Quota Optimization Report

**Date:** 2026-12-24 (IST)  
**Alert:** Durable Objects `rows_read` at **90% (4,500,000 / 5,000,000 daily free limit)**; resets **25 Dec 2026, 05:30 AM IST (00:00 UTC)**.  
**Production URL:** `https://krikbuzz-live.me` (unchanged; **no production deploy performed yet — awaiting your approval**).  
**Status:** **Root cause identified, O(1) fix implemented & verified locally across 1, 7, and 40-day datasets. Production optimization is NOT complete until deployed and confirmed in Cloudflare dashboard metrics.**

---

## 1. Account-Wide Worker Check
- **`krikbuzz-live-test`:** Static `Hello World!` only — **0 Durable Objects, 0 alarms**.
- **`krikbuzz-live-poc`:** Stopped in Phase 9.2 (`running: false`, `nextAlarmAt: null`); single GET check returned `1101` (not running alarms). **Do not hit repeatedly.**
- **`krikbuzz-live` (production):** Sole active Durable Object (`MatchRoom("demo")`).

---

## 2. Exact Root Cause of the 4.5M `rows_read` Alert

In [match-room.js](file:///c:/Users/anush/Desktop/Krikbuzz-Live/cloudflare-prod/src/match-room.js), `balls` intentionally has only `seq INTEGER PRIMARY KEY` (zero secondary indexes to protect `rows_written`). However, **five queries omitted a `seq` lower bound** — causing **unbounded linear table scans** that grew with total match history:

1. **`runCommentaryBatch()` (PRIMARY CAUSE — ~99%+ of alert):**
   - `SELECT ... FROM balls WHERE seq <= head-96 AND commentary_state IN ('pending','delayed')` (`ROWID < head-96`)
   - `UPDATE balls SET commentary_state='unavailable' WHERE seq <= head-96 AND commentary_state IN ('pending','delayed')` (`ROWID < head-96`)
   - `SELECT ... FROM balls WHERE commentary_state IN ('pending','delayed') AND commentary_attempts < 3 ORDER BY seq ASC LIMIT 32` (**full `SCAN balls`!**)
   - Fired every ~3 s whenever `GEMINI_API_KEY` was configured → at `head = 2,800`, scanned **~8,400 rows every 3 seconds (~10M rows/hour at steady state)**.
2. **`GET /api/matches/demo/commentary`:** `WHERE cycle = ?` (**full `SCAN balls`**).
3. **`POST /api/matches/demo/ask`:** `WHERE cycle = ? AND innings = ?` (**full `SCAN balls`**).
4. **`alarm()` over-end settlement:** `WHERE cycle = ? AND innings = ? AND over_no = ?` (**full `SCAN balls`**).
5. **`GET /api/matches` (`buildMatchView`):** queried `balls` instead of using an in-memory 6-ball cache.

---

## 3. O(1) Optimization Implemented (Zero Extra Indexes, Zero Extra Writes)

Applied to [match-room.js](file:///c:/Users/anush/Desktop/Krikbuzz-Live/cloudflare-prod/src/match-room.js) (100% schema-compatible with live production SQLite DB; zero data deleted):
1. **In-memory bounded commentary queue (`this.pendingCommentary`, ≤ 96 entries):**
   - Reconstructed once on cold start via PK range `WHERE seq > head - 96` (≤ 96 rows total).
   - New deliveries push in memory (**0 SQL reads**).
   - Expiration removes entries in memory and updates **only exact PKs** (`WHERE seq = ?`).
   - Idle ticks perform **0 SQL reads**. Batch fetch uses **`WHERE seq IN (?, ...)`** (≤ 32 exact PK lookups).
2. **In-memory `this.lastBallsCache` (6 latest balls):** `GET /api/matches` performs **0 SQL reads**.
3. **In-memory `this.lbCache` (current cycle leaderboard):** invalidated only when `this.lbVersion` changes on over-end settlement; repeated `GET /leaderboard` performs **0 SQL reads**.
4. **PK range bounds (`seq >= this.startSeq` / `seq >= overLower`)** added to:
   - `GET /commentary` (current cycle ≤ ~125 rows)
   - `POST /ask` (current cycle ≤ ~125 rows)
   - `alarm()` over-end settlement (`Math.max(this.startSeq, this.head - 40)` → ≤ 41 rows)

---

## 4. Measured Before vs. After Local SQL Benchmark (`1`, `7`, `40` Days)

Script: [benchmark-sql-reads.mjs](file:///c:/Users/anush/Desktop/Krikbuzz-Live/cloudflare-prod/tests/benchmark-sql-reads.mjs) (`node:sqlite` `EXPLAIN QUERY PLAN` + exact counts; **0 production quota used**).

| Operation | BEFORE Day 1 (32k rows) | BEFORE Day 7 (224k) | BEFORE Day 40 (1.28M) | **AFTER Day 1 / 7 / 40 (Constant O(1))** |
|---|---:|---:|---:|---:|
| `commentaryExpire` (`SELECT`+`UPDATE`) | 31,904 × 2 | 223,904 × 2 | 1,279,904 × 2 | **0** (in-memory + exact PK) |
| `commentaryQueueScan` | 32,000 (`SCAN`) | 224,000 (`SCAN`) | 1,280,000 (`SCAN`) | **0 idle · 32 batch** (`PK IN`) |
| `GET /commentary` | 32,000 (`SCAN`) | 224,000 (`SCAN`) | 1,280,000 (`SCAN`) | **≤ 80–125** (`PK >= startSeq`) |
| `POST /ask` | 32,000 (`SCAN`) | 224,000 (`SCAN`) | 1,280,000 (`SCAN`) | **≤ 80–125** (`PK >= startSeq`) |
| `settleOver` | 32,000 (`SCAN`) | 224,000 (`SCAN`) | 1,280,000 (`SCAN`) | **≤ 41** (`PK >= overLower`) |
| `GET /matches` | 6+ | 6+ | 6+ | **0** (`lastBallsCache`) |
| `reconstructQueueOnColdStart` | Full scan | Full scan | Full scan | **≤ 96** (`PK > head - 96`) |

---

## 5. Projected 24-Hour Free-Tier Usage (`TICK_MS = 2700`, `32,000`/day)

| Quota | Free Limit | Projected Daily (Even at Day 40!) | Target | Status |
|---|---:|---:|---:|---|
| **`rows_read`** | `5,000,000 / day` | `6,400` (AI batches) + `19,200` (settlements) + `~150,000` (user API/WS/replays) ≈ **`~175,600 / day` (3.5%)** | `< 2,500,000 / day` | **PASS (~28× margin)** |
| **`rows_written`** | `100,000 / day` | `32,000` `INSERT` + `32,000` `setAlarm()` + `6,400` AI + `~7,200` picks + `~1,200` auth/chat ≈ **`~78,800 / day` (78.8%)** | `< 80,000 / day` | **PASS (tight — monitor picks)** |
| **DO Requests** | `100,000 / day` | `32,000` alarms + `~10,000` API/WS ≈ **`~42,000 / day` (42%)** | `< 100,000` | **PASS** |
| **DO Compute** | `13,000 GB-s / day` | `~200–400 GB-s` (Hibernation) · `10,800` worst-case 24/7 | `< 13,000` | **PASS** |
| **Storage (39–40 d)** | `5 GB` account | `~436 MB` est. full row (`350 B/ball`) · `~86 MB` PoC minimal | `< 5 GB` / `< 1 GB` | **PASS** |

---

## 6. Local Regression Test Result (After Optimization)

Command: `node cloudflare-prod/tests/run-phase10-tests.mjs` (**38 s**, exit code `0`)
- All unit tests (`cricket`, `authCrypto`, `aiGrounding`): **PASS**
- All integration tests (`staticAssets`, `health`, `authRbac`, `matchesAndBalls`, `predictionsAndLeaderboard`, `chatModerationFailClosed`, `commentaryAndAsk`): **PASS**
- **50-WS + 25-client disconnect & replay:** `missing: 0`, `duplicates: 0`, `ordered: true`, **p95 RTT-adjusted latency `13 ms`** (down from `48 ms`!), **max `16 ms`** (down from `63 ms`!)
- **Restart persistence:** `preHead: 18 → postHead: 19`, `userPersisted: true`: **PASS**
- **Secret scan & worker errors:** `0` findings, `0` errors

---

## 7. `.gitignore` & Staged `.wrangler` Hygiene
- Added `.wrangler/` to [.gitignore](file:///c:/Users/anush/Desktop/Krikbuzz-Live/.gitignore).
- **No local SQLite files or backups were deleted.** Before committing, unstage the previously staged `.wrangler/` caches with:
  ```powershell
  git reset -- cloudflare-poc/.wrangler cloudflare-prod/.wrangler
  ```

---

## 8. Temporary Pause Assessment, Safe Deployment & Rollback Plan

- **Should we pause the live simulator right now?** Because `rows_read` is already at **90%** and resets at **05:30 AM IST on 25 Dec 2026**, deploying this O(1) fix **immediately** stops the runaway scan right away without taking `https://krikbuzz-live.me` offline! If you prefer not to deploy right now, then pausing would prevent hitting 100% (which would pause DO reads until 05:30 AM IST).
- **Safe deployment (zero downtime, zero schema change, zero data loss):**
  ```powershell
  cd c:\Users\anush\Desktop\Krikbuzz-Live\cloudflare-prod
  ..\cloudflare-poc\node_modules\.bin\wrangler.cmd deploy
  ```
  *(Uses existing `wrangler.toml` with `routes = [{ pattern = "krikbuzz-live.me", custom_domain = true }]` and `workers_dev = true`, preserves all existing secrets and Durable Object SQLite data.)*
- **Rollback strategy:** Keep previous Version ID **`05394b04-b6c6-467f-90d2-0e0474bcefb9`** for instant rollback via `wrangler rollback 05394b04-b6c6-467f-90d2-0e0474bcefb9` if any regression occurs (though rolling back would re-introduce the table scans).
- **Post-deploy verification (lightweight — 1–2 probes only):**
  1. Check `GET https://krikbuzz-live.me/api/health` → `200`.
  2. Check Cloudflare Dashboard → Workers → `krikbuzz-live` → Durable Objects → `rows_read` slope flattens immediately (and resets cleanly at `05:30 AM IST` tomorrow, staying `< 5%` of 5M/day thereafter).

**Remaining risks:** Keep `predictions` monitored if concurrent users spike above ~20 active fans/over (`rows_written` is ~78.8k/day at 2,700 ms). Full PWA installation & video integration remain on hold until production `rows_read` stabilization is confirmed.

**Awaiting your approval to deploy the O(1) fix to `krikbuzz-live` (`https://krikbuzz-live.me`).**
