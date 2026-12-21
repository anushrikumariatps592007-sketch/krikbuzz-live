# Phase 4 verification · 21 December 2026

## Scope and audit

Reviewed the existing auth, simulator, REST and WebSocket paths, client cache, routing, styles and tests against the supplied M4 brief. The old home and account views lacked next-over actions, standings and personal history. The shared live layout keeps one room across live routes. Authentication routes release it. The menu now exposes sign-in, registration, fan activity, logout and role-dependent admin access. Login preserves a prediction return path. Bearer tokens remain in memory to avoid persistent browser token storage. A hard refresh requires login again.

A Chrome console assertion caught a resource 404 during home navigation. After adding the site icon the check passed. The earlier browser setup created accounts in the development database. Tests now start separate Vite, API and MongoDB instances. The dev proxy occasionally logged ECONNABORTED while browser tests navigated or disconnected. Socket retry, cleanup and replay checks passed. No existing development records were reset.

The first mixed load showed delayed generation. Per-match local queuing reduces conflicting prediction writes. The server still rechecks the window inside MongoDB. The exact cause of the largest gap was not isolated. The shorter retest cannot rule out a future stall. No public origin, network latency, multi-node load or production uptime was measured.

## Chrome captures

These are actual screenshots of a disposable match and three QA accounts. The fans registered, submitted through the API and earned points based on actual simulated overs. These are separate captures, so the score can advance.

[Desktop home](screenshots/arena-home-1440.jpg) · [Mobile home](screenshots/arena-home-390.jpg) · [Account navigation](screenshots/arena-account.jpg) · [Mobile drawer](screenshots/arena-drawer.jpg) · [Prediction](screenshots/arena-prediction.jpg) · [Leaderboard](screenshots/arena-leaderboard.jpg) · [Profile](screenshots/arena-profile.jpg)

## Recorded runs

- npm test passed all 40 tests including 20 concurrent duplicate requests, a first-wide race, no-ball handling, invalid or forged input, bucket boundaries, repeat settlement, profile totals, MongoDB restart and partial chase rollover. Unattended gaps in the final regression were 2205, 2218 and 2213 ms.
- npm run test:browser passed 14 Chrome tests in about 1.5 minutes. Responsive checks covered 320, 390, 768, 1024, 1440 and 1920 px. The fan journey includes a pushed podium, offline and online recovery, authenticated profile and mobile logout. Admin roles are covered at API level with a browser redirect check. No independent screen-reader or physical-device certification.
- npm run build succeeded with Vite 8.4.4. JS 304.77 kB and CSS 32.14 kB before gzip, 96.88 and 9.18 kB compressed. Local art is separate.
- Node v26.13.0 on Windows. The load worker uses the same monotonic clock as the simulator. Latency starts at transaction completion and ends at socket receipt in the worker. Database rows establish expected deliveries. Each socket also counts leaderboard frames, which have no ball seq.

|50-socket run|Duration|Picks / reads|Board frames per client|Balls / receipts|p95 / max ms|Longest inter-commit gap|
|---|---:|---:|---:|---:|---:|---:|
|[Initial](evidence/mixed-summary.json) · [CSV](evidence/mixed-arrivals.csv)|600 s|1850 / 1850|36|244 / 12200|6.1018 / 38.498|50.578 s, cadence failed|
|[Queued](evidence/mixed-queued-summary.json) · [CSV](evidence/mixed-queued-arrivals.csv)|135 s|500 / 500|8|61 / 3050|4.1651 / 6.5468|2.232 s|

Both traces had zero missing, duplicate, inverted and over-one-second ball frames. The report pass flag measures delivery integrity, not simulator cadence. Recheck full duration after any hosting or concurrency change. For exact offline verification and a fresh short run from the root use PowerShell.

```powershell
node server/tests/load/check-evidence.js
node server/tests/load/check-evidence.js mixed
node server/tests/load/check-evidence.js mixed-queued
$env:MIXED='1'
$env:LOAD_SECONDS='135'
npm run test:load -w server
```

The short run writes to ignored server/.local/load. The queued evidence here was copied from that directory. Runs of 600 seconds or more replace the corresponding long-run files. Preserve a copy before repeating.

## AI usage log

Codex assisted with M4 design, code, the editorial layout, test design, trace analysis and documentation. Original cricket artwork is served locally. The initial contention strategy was revised after observing timing evidence. The planned second ranking collection was replaced by aggregation of settled predictions to eliminate duplicate counters. Actual performance claims come from the recorded local runs. There is no inference, generated commentary, Q&A or chat moderation in this release.
