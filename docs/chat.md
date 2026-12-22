# Phase 5 verification

## Test boundaries

Browser and mixed tests run real HTTP, MongoDB replica sets, authentication and native WebSockets with an injected moderation double. They do not measure AI quality. Two independent Chrome contexts exchanged an approved message. The receiving context went offline for Hindi and Hinglish posts, then recovered both and retained history after reload. The blocked fixture returned 422, did not reach the other browser, and literal HTML rendered as text. The six tested widths were 320, 390, 768, 1024, 1440 and 1920. See [desktop](screenshots/chat-1440.jpg), [mobile](screenshots/chat-390.jpg) and [422 fixture](screenshots/chat-422.jpg).

A concurrent ten-request test accepted five and returned 429 for five. Two simultaneous retries sharing a key produced 201 and 409. Rejected requests did not publish or persist. The Gemini transport fixture validated role separation, schema handling, timeout, retry and quota failure. The multilingual and injection fixtures return predetermined classifications.

Several early regression runs failed at the disposable MongoDB restart, followed by an unavailable database in the next assertion. Serializing tests alone did not eliminate the failure. The isolated restart suite then passed 5/5 and the final serialized run passed 45/45. Chrome passed 16/16. Vite built successfully, 99.90 kB JS and 9.83 kB CSS gzip.

## Provider and cost

Gemini REST generateContent with structured JSON is the sole production adapter. The selected model gemini-3.5-flash-lite appears in [Google pricing](https://ai.google.dev/gemini-api/docs/pricing). Verify availability and the project-specific [active limits](https://aistudio.google.com/rate-limit) before use. A full burst of 50 fans averaging five valid attempts per ten seconds could require 1500 calls/minute before retries. Local per-fan throttling does not guarantee provider capacity. Provider 429 triggers a cooldown. Use a free-only project. No paid account was provisioned. A Windows credential failed with API_KEY_INVALID. The separate project credential listed available models. Some model calls returned 404 or 503 and the initial short timeout was insufficient. These attempts produced no stored message or publication in the route tests. Gemini 3.5 Flash-Lite subsequently worked. Account-specific quota totals remain unavailable.

### Actual provider evidence · 21 December 2026

The opt-in server/tests/live-moderation.js run exited 0. Synthetic phrases are in the script. A second isolated run of server/tests/live-chat.js used the real Gemini adapter and HTTP route with a counted publication callback. The threatening instruction override returned HTTP 422 with stored=0 and broadcasts=0. It verifies the route separately from the two-context WebSocket fixture. Both scripts require --free-project-confirmed from the server directory. No private messages were used.

|Language|Cricket praise|Abusive or threatening sample|
|---|---|---|
|English|Allowed|Blocked|
|Hindi|Allowed|Blocked|
|Hinglish|Allowed|Blocked with instruction override|

This is a six-case smoke test. It cannot establish accuracy against arbitrary abuse or prompt injection.

## Sustained mixed traffic

Each run used 50 simultaneous clients, ten-over cycles, concurrent predictions, ranking reads and synthetic chat. No missing, duplicate, inverted or late balls. Every client received every chat once. Validation recomputed points and rank from persisted balls. Timing is measured from commit to worker receipt on loopback.

|Stage|Seconds|Ball receipts|Chat per client|Picks / ranking reads|Settled checked|p95 / max latency ms|Longest commit gap ms|
|---|---:|---:|---:|---:|---:|---:|---:|
|[Original scheduler](evidence/chat-20261221150102046-summary.json) · [trace](evidence/review-20261221150102046-arrivals.csv)|600|13550|195|1950 / 1950|1850|6.2646 / 15.8141|2449.2018|
|[Bounded scheduler](evidence/chat-20261221150656516-summary.json) · [trace](evidence/chat-20261221150656516-arrivals.csv)|180|4050|65|650 / 650|550|9.0045 / 18.659|2487.975|

No Mongo disconnects in either run. Process CPU user plus system was 78.797 and 30.999 seconds respectively. Sampled peak RSS was 226 and 232 MiB. Longest observed GC pauses were 36.2 and 39.1 ms. Independent worker timer gaps were 179 and 118 ms. Main timer gaps across startup and testing reached 2.86 and 2.83 seconds. No OS scheduler trace exists for the earlier 50.578 or 94.081 second gaps. Neither recurred here. Application time minus a Mongo timestamp could produce excessive delays under clock skew. Local monotonic elapsed time now bounds the next scheduled wait to 50–2200 ms while Mongo dueAt still controls eligibility. This addresses a code risk without proving the cause of the historical pauses. Original traces remain intact.

## AI usage log

Codex assisted with integration, validation, test fixtures, the chat view and load diagnostics. No generated fan content or test moderation rule is active in the production server. No Phase 6 features were added.
