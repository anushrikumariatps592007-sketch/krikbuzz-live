# Verification plan | Krikbuzz Live

Phase 3 local results are in the [evidence log](docs/phase3.md). The catalogue below includes future gates. The current suite uses node:test, Supertest, Playwright and real ws clients. Automated server tests use disposable MongoDB databases with real indexes. The development browser suite uses the running local application. Redis, provider and deployment verification remain future work.

## Test catalogue

|ID|Layer and scenario|Procedure and expected result|
|---|---|---|
|T1|Auth integration|Race email case variants, inspect hash, try signup role field and malformed inputs, login with wrong and valid password, verify expiry and disabled user. Exactly one fan, safe user DTO, no plaintext, 401 invalid, 403 fan simulate, admin successful, throttled attempts 429|
|T2|Simulator soak|Cold start empty DB and leave unattended through multiple cycles. Compare committed timestamps including innings changes. demo always resumes, max healthy interval ≤3 s, no duplicate keys, score and last seq match UI|
|T3|Rules unit/property|Apply fixtures below plus seeded full matches. Rebuild independently after each attempt. Nonnegative totals, wickets ≤10, sum bat+extras=team, bowler legal sum=innings legal, no post-result delivery in old innings|
|T4|Durability integration|Race two schedulers and repeated admin requests. Stop before commit, after commit before publish and after rank write. Restart from same DB. Exactly one ball per committed seq, no partial state, expired owner fenced, pending work recovered|
|T5|WebSocket load|Use protocol below. Report counts, all percentiles and worst client. Every live ball arrives within 1 s on all 50 clients|
|T6|Replay and isolation|Pause history between pages, inject overlapping and out-of-order notifications plus a lost final notification. Cross cycle, reconnect with saved cursor, restore after process restart. Exact range in order, no duplicates or cross-match leakage. Verify heartbeat cleanup and invalid origins|
|T7|Pick races|Send 20 identical concurrent submissions, then race a second fan against first delivery including a wide. One success for duplicate set, all others 409. In race accept only commits before gate moves. Reject past, future outside window, wrong innings and invalid bucket|
|T8|Settlement|Run entire scoring matrix and extra-heavy over, retry job in two workers and interrupt mid-batch. Exactly one increment per settled row. Ties deterministic, live ranks equal REST, next cycle independent, void never-started picks|
|T9|Chat and moderation|Five valid sends in rolling 10 s, sixth 429 even across instances, boundary retry at exactly 10 s. After quota reset check abuse/harassment/hate 422, clean criticism accepted, malformed AI or timeout 503. Inspect DB, publication job, observer and logs for rejected content. Verify name, time and history after refresh|
|T10|AI commentary|Delay, rate-limit, duplicate and corrupt provider output. Each attempt has one stored current line at same seq. Late/update revisions merge, invalid names and numbers rejected, labelled fallback and bounded retry, scoreboard unaffected. Verify real generation separately|
|T11|Grounding|Ask all six example intents from known fixture, tied leaders, missing data, future result and instruction injection. Check exact facts, scope, units and refusal string. Deliberately mismatch a valid number to wrong batter and require rejection|
|T12|Frontend|Check 320, 390, 768, 1024 and 1440 px, desktop and mobile browsers, keyboard only, 200% zoom, reduced motion, NVDA and automated accessibility. Complete forms, navigation, live updates, pick, chat, Ask and admin paths. No inaccessible actions, unexpected overflow or critical accessibility violations|
|T13|Contract and engineering|Parameterize every route in [API contract](API_CONTRACT.md) for valid and invalid body, method, status, role and response keys. Check health exact, cursor 0/equal/ahead/malformed, streamed large JSON, WSS 101, CORS, sensitive fields, safe errors and clean-clone README|
|T14|Public acceptance|Incognito on separate network, direct deep links, test accounts, no visitors interval, database persistence, actual AI, same host paths and WSS, rollback drill in staging. Record revision, public URL, origin and readiness evidence|
|T15|G1|Split clients across two known gateways, submit on A and observe B and reverse. Check shared quota. Interrupt Redis and scheduler owner separately. Verify no skipped/duplicate applied ball, restored subscription and exactly one generator|
|T16|G2|Complete normal and short innings, duplicate final job. Exactly three supported highlights anchored to endSeq, one stored summary, AI source verified|
|T17|Bonus|Test push permission grant/deny, duplicate wicket job, revoked endpoint and background notification. Install PWA, go offline, check dated score, reconnect over a cycle. Test voice permission refusal, speech input, editable transcript, spoken answer, stop and text fallback|

## Golden fixtures

- Sequence of dot, wide, no-ball with two bat runs, single, two, three, four, six yields 20 runs (18 bat + 2 extras), six legal attempts, eight deliveries, 1.0 overs and rate 20.00. Test that a penalty alone does not rotate strike.
- Five legal dots then wide still displays 0.5. A single on the sixth legal ball swaps twice. A wicket on the last legal ball replaces the batter and changes ends. Exclude bowler wicket on free hit. Test 17 legal balls and 34 runs → 2.5 overs, rate 12.00.
- Zero target deficit on a wide ends chase immediately. First innings 99 and chase 99 after last ball ties. Chase 98 loses by one. Tenth wicket stops batting. Verify winning boundary and no new batter on all-out.
- Include illegal attempts when summing totals 0, 5, 6, 8, 10, 11 and 20. Rows are chosen bucket, columns actual.

|Pick|0-5|6-10|11+|
|---|---|---|---|
|0-5|10|3|0|
|6-10|3|10|3|
|11+|0|3|10|

## T5 measurement protocol

1. Record revision, topology, DB size, runtime, TLS, location, client CPU and clock uncertainty. Instrument the server at commit acknowledgement immediately before publication. Use monotonic timestamps on a shared clock for controlled runs. For remote runs estimate offset and bound uncertainty with repeated synchronization. Use arrival time before parsing. Capture generation-to-arrival separately. Do not use inter-ball interval as delivery latency.
2. Start 50 independent native sockets with upgrade and ping support. Wait for all to be live, choose common lower fence H0 and run at least 10 minutes and 200 balls. Record each raw (client, match, seq, arrival) before deduplication and each application. Record a final committed H1 and allow final measurement to finish. Compare each trace with the independent MongoDB range (H0,H1].
3. Require 50 simultaneously connected throughout steady phase, 50 × (H1−H0) raw live deliveries, zero missing, zero duplicates, zero inversions, and maximum latency including uncertainty ≤1,000 ms. An unscheduled disconnect fails the steady run. If clocks are insufficiently accurate report inconclusive. Report min, median, p95, p99 and max, worst seq/client, memory and event-loop delay. Repeat three times including mixed prediction, chat and AI load.
4. Separately disconnect ten clients for 15 seconds, trigger restart and replay while live traffic continues. Require complete contiguous applied sequences, zero duplicate applications, no missing tail and eventual convergence. Report catch-up time separately from live latency. Test one stalled reader and a 50-client reconnect burst. Healthy clients must retain their live target. Re-run on two gateways for G1.

## Exit evidence

Save sanitized fixtures, CI output, raw timing CSV, per-client diffs, screenshot matrix, moderation outcomes, real provider samples and failure notes under docs/evidence by revision. Mark each case pending, passed, failed or blocked with date and environment. Re-run affected suites and full mandatory smoke after fixes. Any failing mandatory test blocks a completion claim. Omit unstable optional features and document limitations.

## Phase 4 execution

See [measured results, commands, traces and caveats](docs/phase4.md). T7 and T8 use server/tests/integration/predictions.test.js with a real MongoDB replica set, real transactions and controlled outcomes. Assert one success in 20 concurrent attempts, then reject after the first wide and no-ball. Compare actual to persisted deliveries and reapply settlement. Restart MongoDB before checking private totals. Force an early chase and confirm void handling and cycle isolation.

T12 now runs the isolated browser harness in server/tests/browser.js. The arena suite follows home links, asserts no home console errors, exercises a keyboard drawer dismissal, registers test fans, submits a real prediction and verifies a socket ranking frame, recovery GET, profile and logout. Preserve both initial and queued mixed measurements. The original long trace exceeded simulator cadence. Require a new full-duration run in the deployment environment before claiming sustained compliance.

## Phase 4 review corrections

Run npm run test:browser with Chrome installed. The review test uses disposable fan and operator identities and measures layout at six widths. Run MIXED=1 with npm run test:load -w server for a ten-minute isolated ten-over fixture. The harness compares each pick and rank with persisted balls. The pass condition now includes maximum inter-commit gap. Mixed runs write timestamped summaries and traces. See [review evidence](docs/review.md).

## Phase 5 fan chat

Run npm test and npm run test:browser. Browser and mixed-load test servers inject explicit test decisions. Integration exercises real MongoDB, HTTP and fixtures for provider failures, JSON separation and multilingual decision mapping. A separate manual live check runs from server with node tests/live-moderation.js --free-project-confirmed only after verifying the project and model are free. It sends six synthetic messages and prints classifications only. Never run on a paid project.

## December 22 correction

[Live chat verification and simulator timing evidence](docs/corrections.md). Windows dev demo ke liye PowerShell mein ./keep-awake.ps1 dev chala sakte hain. Idle standby mein CPU pause hua tha. Local server/.env ki Gemini settings ko development mein priority milti hai. Production mein host settings priority leti hain.

## Phase 6 local review

See [Phase 6 evidence](docs/phase6.md). Keep simulated 30-minute expiry separate from a real ten-minute run with proactive renewal. Compare every CSV sequence per client, independently recompute points from deliveries, and inspect provider coverage separately. Live tests consume quota. Only run server/tests/live-m6.js --free-project-confirmed on a confirmed free project.

## Gemma review

Only on a confirmed free project, node server/tests/gemma.js --free-project-confirmed probes eight model and batch combinations using fixtures. Validate persisted deliveries separately after provider recovery and authorized MongoDB availability.

## Phase 7 verification

Run npm test and npx playwright test with a compatible test mongod. Use node server/tests/load/isolated.js first. Set TEST_REDIS_URL to a private test endpoint, MIXED=1 and LOAD_SECONDS=80 for node server/tests/load/realtime.js. LIVE_RECAP=1 opts the summary integration test into real provider usage. [Evidence and limits](docs/phase7.md)
