# Phase 6 recovery • 23 December 2026

Base 6b9db3d, two-core Ubuntu Codespace, Node 24, MongoDB Community 8.0.40 on loopback with a single voting member. Development history starts fresh. No Windows data migration. No standalone production availability claim.

## Database and realtime

An initial collection-count assertion failed because Mongoose creates empty collections on connect. Zero Match and Ball documents were confirmed before initialization. The rollback probe observed head 123 inside a transaction, deliberately aborted and verified head 0 outside. A real simulator commit persisted head 1 and one ball. After stopping the simulator, disconnecting and reopening Mongoose, the first new sequence was 2. This exercises a simulator restart, not a machine crash.

300.002 seconds, 133 new deliveries, final head and distinct sequences 134. All 50 sockets disconnected together and recovered. 6,450 live frames plus 200 replay frames equal 6,650 expected. All reached head 134 without sequence errors. Max live latency 7.32 ms from commit callback to loopback receipt. Two intervals exceeded three seconds (3.215 and 3.555 seconds). The latter logged 1.370 seconds in advance with near-zero timer drift. Browser dependency setup and test work overlapped on the same VM. This is correlation only. Isolate workloads and investigate transaction timing before signing off M2.

## Gemini 3.5 Flash-Lite

At cutoff 128 ready including the seed, thus 127/133 new lines (95.49%). Immediate drain reached 132/133. A later explicit worker retry validated #132, bringing measured deliveries to 133/133 eventually. The 134 stored lines include the seed. Mean delay 43.779 s, max 123.638 s from ball timestamp to readyAt. Peak outstanding sampled every ten seconds was 40 including unqueued balls. Example #132 “Manav Gill to Abir Patel — a no-ball plus 6 off the bat.”

Six requests through drain including one 503, 2,456 input and 3,683 output tokens, plus one retry (117 input, 44 output). Totals include seed, exclude interactive and separate test calls. Failed request token usage unknown. Seven admissions of the app's 200 UTC-day ceiling. This does not establish account quota remaining. With 32 lines per full batch the maximum daily coverage remains 16.30%. Factual fallback excluded.

Separate Gemini API probes on disposable test fixtures returned HTTP 422 with no abusive message stored or sent. A separate eight-line generation returned 503 and all eight stayed delayed. At #8 the assistant returned DEL 13/0 in 1.1 overs, zero wickets in Hindi and 11.14 runs per over in Hinglish. Weather and system disclosure requests were refused. These cases cannot establish universal grounding.

## Reproduction

Only on an explicitly approved fresh development replica set, run node server/tests/recovery.mjs --approved-clean-dev with the development URI and Codespaces secrets loaded. This initializes records and spends AI quota. The committed harness adds an opt-in guard to the run. Do not repeat on the populated database. The final deferred retry was separate from the harness.

The package lock diff removed 14 libc selectors only. Excluded to preserve platform metadata. Backend 52/52 passed including authorization, settlement, rankings, moderation, replay and scoring. Vite build succeeded in 823 ms. Integration suites use temporary isolated MongoDB processes. No production changes.

Chromium initially lacked libatk. After installing dependencies, a mixed live/mock run failed two tests because the shared server used real moderation for mock fixtures and inherited chat history. One overlapping restart found the port busy. Separate runs passed 18 standard checks (one live-only skip) plus one live chat case (201, 201, 201, 422 and 21 consecutive deliveries). Vite logged ECONNRESET during disconnects. Responsive widths covered 320, 390, 768, 1024, 1440 and 1920. The committed selector isolates live chat and uses bundled Chromium in Codespaces. Discovery checked both modes (19 and 1). The full runs used equivalent CLI filtering and a temporary Chromium config.
