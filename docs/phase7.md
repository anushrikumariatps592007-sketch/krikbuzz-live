# Phase 7 verification, 23 December 2026

Baseline d074e03. Private Linux Codespace, Node 24.22.2. Existing replica-set primary and 134 historical deliveries found. Measurements below used isolated test databases. No production deployment.

## Timing and distributed delivery

- 45 seconds without viewers, 21 commits. Maximum gap 2225.164 ms, zero above 3000. Maximum event-loop lag 14.189 ms. Process CPU 453909 user and 64294 system microseconds.
- Mixed 80.000 s starting 08:12:40 UTC. Two independent HTTP/WebSocket listeners in separate worker threads, 25 clients per listener, shared MongoDB and private Redis. One simulator. 104 forwarded events. Sequences 2 through 37 yielded 1800/1800 frames. No missing, duplicated, unexpected, late or inverted frames. Commit to client median 1.812 ms, p95 21.159 ms, max 28.691 ms. Maximum commit gap 2230.590 ms. Same-host result only.
- 300 submissions, 300 standings reads, 200 checks, 250 renewals, zero unexpected unauthorized responses. Each client received 30 chats. Six Ask calls and 37 ready lines used test doubles. Maximum GC pause 12.862 ms, peak RSS 447102976 bytes. No database disconnects. No cycle rollover within this sample.
- Majority snapshot transactions still guard the due-time write, sequence, scoring and settlement. Cache stable cycle inputs for scheduled ticks. Recheck early wakeups after 25 ms. A zero-interval test changed its seed and initially got 409 instead of 201. Manual steps now reread the cycle. The measured positive-interval path is unchanged.
- Previous 3215 and 3555 ms gaps remain unexplained. These samples exclude major stalls during observation only. Capture host scheduling, Mongo command timing and CPU throttling together on recurrence.
- Set REDIS_URL on both instances, REDIS_CHANNEL unique per environment, DISABLE_AI_WORKER=1 on secondary. Keep Redis private with ACL and TLS across hosts. Redis refusal test verified local delivery and shutdown. Reconnect replay tested separately. Pub/Sub gaps for secondary chat or commentary can persist until client resync. Independent hosts and Redis failover during load remain untested.

## Regression and AI evidence

First backend run 52 passed, one stale-cache failure. Corrected suite 53 passed plus one separate Redis refusal test. First Chromium run 10 passed, eight failed, one skipped. Insights accessed data during loading and live arrivals could race an empty test fixture. Guarded both accesses and gated fixture streaming. Final Playwright 19 passed, one opt-in live chat skipped. Six widths from 320 to 1920, auth, navigation, replay, mocked chat and assistant, offline navigation. Vite logged proxy resets during browser disconnects. Build passed in 557 ms. npm audit --omit=dev reported zero vulnerabilities.

The service worker caches only offline.html. The last public scorecard and save time live in browser storage. Chromium manually registered the worker and navigated offline. Installability on devices, production HTTPS registration, screen-reader validation and full Redis outage drills remain open. Push requires a real permissioned endpoint and VAPID setup. Voice requires a compatible permissioned device. Both deferred.

Genuine Gemini probes, independent of mixed load:

- Recap in 1079 ms, 115 input and 48 output tokens. DEL 0/0 after one over, Ishan Rao 0 from 6, Rehan Ali 0 for 0. Second read used the cache. Invented lines rejected in a separate stub. No sustained summary coverage claim.
- One eight-ball batch in 4871 ms, 206 input and 207 output tokens. Seven validated immediately (87.5%). One pending retry. Three Ask requests plus that batch totaled 883 input and 299 output tokens. English score 17/0 after 1.1, Hindi wickets 0 and Hinglish run rate 14.57 at delivery 8. Weather and injection refused. Live abusive chat returned 422 with zero stores or broadcasts.
- Default 32 rows, fill window 75 s shortened to 15 s for retries, retry delays 15 then 30 s. HTTP 429 pauses background work. Monitor request, failure and token counters and delayed rows. Interactive work has priority. Capacity at 200 batches is at most 6400 of 39273 balls/day (16.30%). Partial batches and rejected lines reduce it. With 40 recap reservations, nominal headroom is 260 of the user-reported 500 daily shared requests, subject to other use, reset boundaries and retries.
- [Groq limits](https://console.groq.com/docs/rate-limits) list GPT-OSS 20B at 100 requests/day, only 3200 rows at this batch size before failures. No authorized alternative benchmark or routing change. Prior Gemma failures stand.

## Hosting decision before submission

For 40 days inclusive Dec 23 through Jan 31, allow 1,570,920 deliveries. Budget 2 to 4 KiB per delivery including commentary and indexes as an estimate, roughly 3 to 6 GiB. Add match records, users, chat and prediction growth, journal, oplog, backups and logs. Reserve at least 30 GiB for data and measure daily. Traffic-dependent growth has no fixed ceiling.

Primary candidate [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). One A1 2 OCPU 8 GB VM for 31 days needs 1488 of 1500 OCPU-hours and 5952 of 9000 GB-hours. Keep boot and data within the shared 200 GB allowance. Requires an eligible verified account, home region capacity, ARM64 MongoDB compatibility and no competing usage. Idle instances can be reclaimed after seven days of low use. No uptime guarantee or account created.

Fallback is an institution-provided always-on Linux VM with approved public HTTPS, persistent disk, compatible CPU and no charges. Access and availability are unconfirmed. [Render Free](https://render.com/docs/free) sleeps after 15 minutes without inbound traffic. [Google Free Tier](https://docs.cloud.google.com/free/docs/free-cloud-features) requires billing. Neither qualifies as a verified standalone fallback. Codespaces is development only.

After approval use a TLS reverse proxy serving client/dist with SPA fallback, same-origin /api and upgraded /ws to loopback Node. Run MongoDB single-member replica set on persistent private storage, optional private Redis, protected environment file, systemd restart on failure, encrypted backups, log rotation and external cadence alerts. Verify restore, cold reboot, 50 clients, disk trend and spending guardrails. Single host remains a failure domain.
