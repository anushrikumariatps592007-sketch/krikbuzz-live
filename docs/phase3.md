# Phase 3 · Local verification and AI usage

Anushri Kumari · 21 December 2026 · Native WebSocket M3

The changes are relative to ec040a7. All measurements here use one Windows development machine with Node 26.13.0, ws 8.23.4 and local MongoDB. No production environment, remote network, TLS or Redis is part of this result. [Walkthrough in Hinglish](../WALKTHROUGH.md).

## What was exercised

**Accepted ten-minute run** · 21 Dec 2026, 10:43:57 UTC. All 50 clients remained connected for 600.011 seconds. MongoDB recorded 272 deliveries across cycles 1 and 2, sequences 2 through 273 inclusive. Every client received the entire range in order. Total 13,600 of 13,600 frames, zero missing, duplicate, unexpected, inverted or late frames. No client errors. The longest interval between committed deliveries was 2.239 seconds.

|Commit to socket receipt|Milliseconds|
|---|---:|
|Minimum|0.1739|
|Median|1.3259|
|p95|2.9250|
|p99|3.8805|
|Maximum, client 43 at seq 20|5.5519|

An independent CSV check reproduced the p95, maximum, totals and per-client ordering. Run `node server/tests/load/check-evidence.js` to verify the saved evidence without starting MongoDB.

|Command from repository root|Evidence|
|---|---|
|npm test|35 passed, 0 failed in 27.60 s. All prior server checks plus upgrade policy, ordered replay, gaps, multi-page reads, heartbeat, slow readers and client application logic.|
|npm run test:browser|10 passed, 0 failed in 42.0 s. Chrome at 320, 390, 768 and 1440 px, persisted score, profile and authentication, real offline gap, forced socket close, automatic retry, reload recovery and route cleanup.|
|npm run build|Vite production bundle completed successfully.|
|npm run test:load -w server|Isolated primary benchmark. See [summary](evidence/ws-summary.json) and [raw rows](evidence/ws-arrivals.csv).|
|node server/tests/load/reconnect.js|[50-client disconnect and restart trace](evidence/ws-reconnect.json).|
|node server/tests/load/proxy.js|[60 s proxy check](evidence/ws-proxy.json). Requires the local application on localhost:5173.|

Chrome captures show [live](screenshots/ws-live.png) and [offline](screenshots/ws-offline.png) views. The browser test observed the cursor before the offline interval and checked the next connection URL and recovered score. Test-only empty history remains covered. A dropped connection does not erase the last verified score.

## Timing method

The primary harness starts a clean, single-member Mongo replica set, the production Express app and ws upgrade handler, and the real 2.2-second simulator. A separate Node worker receives frames on 50 independent TCP sockets. After every client has synchronized, the harness fixes a common starting sequence. The measurement runs for ten minutes, then stops the simulator, allows 1.1 s for final arrivals and compares each raw trace against the independently queried Ball collection.

Both sides read process.hrtime.bigint on the same machine. The first timestamp is taken immediately after the awaited transaction returns. The second is taken on entry to the worker's WebSocket message callback before parsing. This includes serialization, socket fan-out, local network and callback scheduling. It excludes database work before acknowledgement, UI rendering and internet transport. CSV times are milliseconds relative to the same monotonic start. Sort the latency column and use the nearest-rank percentile, rounding the desired rank up. Client IDs are zero-based. Maximum, missing, duplicate, inversion, unexpected, late and connection error counts are mandatory checks. The sample must include at least 200 deliveries.

### Incomplete first attempt

The [original report](evidence/interrupted/ws-summary.json) and [arrival rows](evidence/interrupted/ws-arrivals.csv) show 174 deliveries and 8,700 raw receptions. There was a 219.139 s interval between two commits. The timing coincided with a tool runtime interruption, and the precise cause is unconfirmed. All committed frames arrived within the threshold, but the run failed the 200-delivery sample gate. The original JSON pass flag measured only frame checks. The process exited with code 1. The harness now incorporates minimum duration and sample size in the flag and records the longest commit interval. This attempt is excluded from the final benchmark.

## Reconnect and transport checks

- Ten of fifty clients disconnected for 15 seconds. Six deliveries were missed during the outage. Reconnect through first live sync took at most 48.873 ms. The gateway and simulator then shut down and restarted against the same database. All 50 returned together, with a maximum 195.971 ms to sync. Every combined trace matched sequences 1–11. These times start at reconnection, excluding offline duration.
- A separate backend process test stopped and relaunched Node against the same database and consumed missed frames on the new process. A shortened match fixture tested the boundary between cycles. Another test paused the history read, committed more deliveries and deliberately submitted duplicate and reversed notifications. The subscriber received each exactly once in order. A separate room remained isolated.
- The multi-page test read 506 records with a 250-record page bound. A missing middle notification and a missing tail notification were repaired. Heartbeat tests used a short interval with a real client withholding pong. Slow-reader tests controlled bufferedAmount to exercise soft pause and hard closure. No network bandwidth shaper was used.
- A separate 60-second run through the actual Vite /ws proxy compared 50 raw traces with the REST replay. All 1,350 frames from 27 commits matched. p95 was 25 ms and maximum 28 ms from the stored ball timestamp to receipt, using the host wall clock. That interval includes database work. Do not combine it with the primary latency distribution.

## Limits and next verification gates

There is no guarantee for disconnected clients during an outage. Each healthy socket has ordered frames, and cursor-based recovery allows overlap to be ignored safely. The dashboard retains current-cycle history, while the server retains the cross-cycle log. IndexedDB is optional and does not cache the full application for offline startup. Repeated very old replay requests still require indexed database reads. Per-IP limits are local to one process. Production testing should account for proxy addresses, TLS, host CPU, memory, event-loop delay and mixed workloads. The planned three repeated mixed-load runs and multi-instance tests remain pending future features. No points are claimed.

## AI usage log

Codex assisted with the ws gateway, single-writer replay, browser recovery hook, tests, benchmark and documentation. The candidate should explain the order of operations from commit to applied score, and the difference between receipt and rendering. Verification used MongoDB, Chrome and real sockets. The signup regression initially selected the wrong sign-up link during navigation. The test now scopes that action to the form to preserve the return path and still asserts the profile email. Benchmark review found and corrected the sample gate described above. No LLM participates in scoring or WebSocket delivery.
