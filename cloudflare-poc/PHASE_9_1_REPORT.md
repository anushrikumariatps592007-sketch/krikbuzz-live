# Phase 9.1 Report — Cloudflare PoC Correction & Local Validation

**Date:** 2026-12-24 (IST)  
**Scope:** Isolated `cloudflare-poc/` only. No existing MERN app files, Git history, uncommitted changes, or database backups were modified. No cloud deployment, push, merge, reset, or paid activation occurred.  
**Raw results:** [phase91-results.json](./phase91-results.json)

---

## 1. PASS / FAIL Summary (Measured Results)

Configuration: Wrangler `4.177.0` (`--local`), `[observability] enabled = false`, `TICK_MS = 2500`, two-write-per-delivery design (`1 INSERT INTO events` + `1 setAlarm()`), state reconstructed from SQLite on restart.

| Criterion | Target | Measured | Status |
|---|---|---|---|
| `SQLITE_BUSY` / OTLP errors | `0` | `0` `SQLITE_BUSY`, `0` OTLP, `0` other errors | **PASS** |
| Two-write design | `2.0` writes/delivery | `1.0` SQL write + `1.0` `setAlarm()` = **`2.0`** writes/delivery (243 deliveries → 243 + 243) | **PASS** |
| 50-WS missing events | `0` | **`0`** across 50 clients (800 live frames + reconnect replay) | **PASS** |
| 50-WS duplicate events | `0` | **`0`** across 50 clients | **PASS** |
| 50-WS event ordering | strictly increasing | `allInOrder: true` | **PASS** |
| 50-WS max live latency | `< 1000 ms` | **`84 ms`** max, **`68 ms`** p95 | **PASS** |
| DO isolate split check | `0` zero-client alarms during 50-WS | **`0`** | **PASS** |
| Alarm cadence (steady state) | `<= 3000 ms` | p50 **`2509 ms`**, p95 **`2518 ms`**, min **`2500 ms`** (269/270 ticks ≤ 3000 ms) | **PASS (steady state)** |
| **Alarm cadence (strict max)** | **`<= 3000 ms`** | **`4499 ms`** on **1 tick** (`seq=16`, `clients=25`, during 25-WS simultaneous close) | **FAIL (1 spike)** |
| 10-min mixed load | ≥ 600 s, 0 HTTP errors | **611.16 s**, 243 deliveries (expected ~244), 76 HTTP probes, `0` HTTP errors, 10 reconnect cycles, **0 gaps > 3000 ms during mixed load itself** *(overall flag `false` solely because cumulative `maxAlarmGapMs` carried `seq=16` from step 3)* | **PARTIAL (PASS on mixed window; FAIL strict cumulative max)** |
| Restart persistence & reconstruction | Head/count/running preserved | `preHead=266, preTickCount=266` → `postImmediateHead=267, postImmediateTickCount=267` → `postLaterHead=270`, `runningPreserved=true` | **PASS** |
| Full DB sequence integrity | `1..head`, 0 missing/dupes | `1..270`, `270` unique, `0` missing, `0` duplicates, `inOrder: true` | **PASS** |
| Process cleanup | All stopped | `/poc/stop` → `running: false`; `workerd` terminated and verified absent | **PASS** |

---

## 2. `SQLITE_BUSY` Root-Cause Investigation (Before vs. After)

| Metric | Before (`[observability] enabled = true`, Phase 9) | After (`[observability] enabled = false`, Phase 9.1) |
|---|---|---|
| `SQLITE_BUSY` log lines | Dozens per run (every few seconds) | **`0`** |
| OTLP exporter errors | Present (`error exporting spans ... SQLITE_BUSY`) | **`0`** |
| Local DO isolate split | Yes (`clients=50` vs `clients=0` interleaved) | **No** (`zeroClientAlarmsDuring50Ws: 0`) |
| 50-WS missing events | `305` (and `600`/`725` in earlier runs) | **`0`** |
| 50-WS max live latency | `50–101 ms` (delivered frames only) | **`84 ms`** (all 800 frames) |

**Conclusion:** Disabling local `[observability]` completely eliminated `SQLITE_BUSY` and the resulting Miniflare isolate split on Windows in both the smoke run (`task-127`) and the full 11m52s run (`task-135`). This strongly points to the local Wrangler OTLP collector contending for the local SQLite lock in Miniflare on Windows. Note that **this does not guarantee zero `SQLITE_BUSY` on real Cloudflare edge** — real deployment still requires edge verification.

### Analysis of the single `4499 ms` spike (`seq=16`)
- Occurred in **both** the smoke test (`4371 ms`) and the 10-min run (`4499 ms`).
- Timestamped right when **25 WebSocket clients closed simultaneously** (`clients=25`).
- In the remaining 269/270 ticks (including the entire 611.16 s mixed-load window), every single alarm gap was `2500–2518 ms` (p95 `2518 ms`).
- Likely caused by local Windows Miniflare/workerd event-loop contention during simultaneous WS close teardown, **not** by `broadcast()` (moving `setAlarm()` before `broadcast()` did not eliminate the single spike). Must be re-verified on Cloudflare's edge before claiming strict `<= 3000 ms` max SLA.

---

## 3. Measured Resource Consumption (PoC Baseline)

- **Events generated during 611.16 s mixed load:** `243`
- **SQL rows written delta:** `243` (**`1.000`/delivery** — verified zero extra `meta` writes per tick)
- **`setAlarm()` calls delta:** `243` (**`1.000`/delivery**)
- **Total writes/delivery (measured PoC):** **`2.000`/delivery**
- **SQL rows read delta (mixed load):** `716` (includes 76 HTTP probes, 10 reconnect replays, and 243 alarm `MAX(seq)` scans)
- **SQLite DB size:** `20,480 B` (4 events) → `36,864 B` (270 events). Mixed-load delta: `16,384 B` (four 4 KB SQLite pages) for 243 events = **`67.42 B/event`** (minimal JSON payload, no commentary, no secondary indexes).

---

## 4. Cloudflare Free-Tier Budget (Measured vs. Projected)

### Verified Official Free-Tier Limits (Cloudflare Docs)
- **DO Requests:** **100,000 / day** (HTTP, RPC, incoming WS at 20:1 ratio, and alarm invocations; **outgoing WS broadcasts are free**).
- **DO Compute Duration:** **13,000 GB-s / day** (fixed 128 MB = `0.125 GB/s` per active second).
- **DO SQLite Rows Written:** **100,000 rows / day** (`INSERT`, `UPDATE`, `DELETE`, index writes, and `setAlarm()` each count).
- **DO SQLite Rows Read:** **50,000,000 rows / day**.
- **DO SQLite Storage:** **5 GB total/account** *(individual SQLite DO supports up to 10 GB on Paid, bounded by 5 GB pool on Free; table below also checks a stricter **1 GB** per-DO target)*.
- **Workers Free Requests:** **100,000 / day** (static assets via Workers Static Assets / Pages are unlimited).
- Daily quotas reset at **00:00 UTC**.

### A. Daily SQLite Row-Write Budget (Limit: 100,000 / day)

**Measured base (2.5 s PoC, 34,560 deliveries/day):**
- `INSERT events` (no secondary index): `34,560` *(projected from measured 1.0/delivery)*
- `setAlarm()`: `34,560` *(projected from measured 1.0/delivery)*
- **Simulator subtotal (2 writes/delivery):** **`69,120 / day`** (69.1% of 100k limit; **`30,880 / day` headroom**)

**Projected full Krikbuzz Live add-ons (assuming compact schema with commentary inline on `balls`, NO extra secondary index on `balls`):**

| Component | Projected Writes / Day | Basis / Assumptions |
|---|---:|---|
| Delivery `INSERT INTO balls` | `34,560` | 2,500 ms cadence, PK `seq` only (0 extra index writes) |
| Alarm `setAlarm()` | `34,560` | 1 call per delivery |
| Async AI commentary updates | `6,400` | Max local Gemini cap (200 batches × 32 lines, from `docs/phase6.md`); fallback commentary is computed inline/zero extra write |
| Predictions + settlements | `~7,200` | ~15 users × 1 pick/over (480 overs/day × 15 = 7,200 writes if batch-settled in memory or +7,200 if per-row `UPDATE` → **`14,400`** worst case!) |
| Auth (signup/login/sessions) | `~200` | Low-frequency demo/eval accounts (JWT stateless) |
| Chat messages (moderated) | `~1,000` | ~1,000 stored messages/day |
| **Total (compact, 2.5 s)** | **`~83,920 – 91,120 / day`** | **83.9%–91.1% of 100,000/day** (tight headroom!) |

**Comparison across intervals (with `+14,800` typical / `+22,000` heavy app writes):**

| Interval | Deliveries/day | Simulator (2 w/tick) | Total (Typical +14.8k) | Total (Heavy +22k) | Headroom (Typical) |
|---|---:|---:|---:|---:|---:|
| **2.5 s** | 34,560 | 69,120 | **83,920 (84%)** | **91,120 (91%)** | 16,080/day |
| **2.7 s** | 32,000 | 64,000 | **78,800 (79%)** | **86,000 (86%)** | 21,200/day |
| **2.8 s** | 30,857 | 61,714 | **76,514 (77%)** | **83,714 (84%)** | 23,486/day |
| **3.0 s** | 28,800 | 57,600 | **72,400 (72%)** | **79,600 (80%)** | 27,600/day |

> **Warning:** Adding **even 1 secondary index** on `balls` adds `+34,560` writes/day at 2.5 s (`103,680` simulator-only → **EXCEEDS 100,000/day**!). Use `seq INTEGER PRIMARY KEY` only and keep commentary inline on the `balls` row.

### B. DO Requests & Compute Duration (Daily)
- **DO Requests (2.5 s):** `34,560` alarms + ~`5,000–15,000` HTTP/API/WS upgrades + incoming WS (at 20:1 ratio) ≈ **`40,000–50,000 / day`** (40%–50% of 100,000/day). **PASS.**
- **Outgoing WS Frames:** 34,560 × 50 = 1,728,000 frames/day → **FREE** (not billed as requests). **PASS.**
- **DO Compute Duration (13,000 GB-s/day):**
  - Worst case (1 DO active 24/7 = 86,400 s × 0.125 GB/s): **`10,800 GB-s / day`** (**83.1%** of 13,000 GB-s).
  - With WebSocket Hibernation (~50–100 ms/tick): **`216–432 GB-s / day`** (**1.7%–3.3%**).
  - **PASS** — provided there is strictly **1** active `MatchRoom` DO.

### C. Storage Projection Through January 31, 2027 (39 Days: Dec 24 – Jan 31)
- **Total deliveries (2.5 s):** `34,560 × 39` = **`1,347,840` deliveries**.

| Assumption | Size / Delivery | 39-Day Total | vs. 1 GB target | vs. 5 GB Free account pool |
|---|---:|---:|---:|---:|
| Measured PoC payload (no commentary) | `67.42 B` | `90.9 MB` | 9.1% (**PASS**) | 1.8% (**PASS**) |
| Compact full app (ball + inline commentary) | `~350 B` | `471.7 MB` | 47.2% (**PASS**) | 9.4% (**PASS**) |
| Medium full app (verbose JSON + chat/picks) | `~550 B` | `741.3 MB` | 74.1% (**PASS**) | 14.8% (**PASS**) |
| Bloated row (full scorecard/extra indexes) | `~900 B` | `1.21 GB` | **121% (OVER)** | 24.3% (**PASS**) |

---

## 5. Remaining Blockers & Production Deployment Readiness

### Readiness Status: **Ready for Isolated Cloud PoC Deploy — NOT Yet Approved for Production Cutover**

**Proven locally:**
- Two-write (`1 INSERT` + `1 setAlarm()`) design works deterministically and cuts write budget by 33% vs. 3-write design.
- Cold restart state reconstruction from `events` table preserves monotonic `seq`, `tickCount`, and `running`.
- Zero `SQLITE_BUSY`, zero missing events, zero duplicate events, 84 ms max WS latency across 50 clients (25 reconnecting via `?since=N`).
- 10-minute mixed load passed with 0 HTTP errors, 0 `SQLITE_BUSY`, and p95 alarm gap `2518 ms`.

**Remaining blockers / risks to close before production cutover:**
1. **Strict `<= 3000 ms` alarm gap on edge:** One local Windows Miniflare spike (`4499 ms` on `seq=16` during 25 simultaneous WS closes) failed the strict max bound. Must verify on real Cloudflare edge.
2. **Tight write headroom at 2.5 s:** `84%–91%` of 100,000 rows/day leaves limited surge buffer if >15–20 active users submit frequent picks/chat. Consider **2.7–2.8 s** (still `< 3000 ms`, `~77%–84%`) and avoid all secondary indexes on `balls`.
3. **Full backend port still required:** `cloudflare-poc/` validates only the core DO mechanics. Auth (Web Crypto JWT), cricket reducer, predictions/settlement, chat rate limit + Gemini moderation, Ask the Match, Gemini commentary batching + fallback, and serving `client/dist` still need to be wired into a dedicated `deploy/cloudflare` branch.

### Recommended Next Step (Awaiting Your Approval)
Approve deploying `cloudflare-poc/` to your free `workers.dev` account (`npx wrangler login` → `npx wrangler deploy`) and running a **15-minute edge verification** (50 concurrent WS + disconnect spike + real Cloudflare dashboard telemetry for requests, duration, storage, and row writes) before starting the backend port on a new branch.
