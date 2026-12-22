# Chat and simulator corrections · 22 December 2026

## Live provider

Local development now resolves only nonempty Gemini settings from server/.env before inherited environment values. Production continues to prioritize environment configuration. The former generic failure path discarded the cause. New logs report provider HTTP status, an invalid-key flag or a timeout without prompts, response bodies or credentials.

No retained log established the exact historical request. Reproducing the Windows user environment with the old dotenv order selected a stale key, returning HTTP 400 API_KEY_INVALID. The configured project key returned 200 for models.list, listed gemini-3.5-flash-lite, and classified the first sample safe. No provider 429 or Retry-After was observed with the valid project. Remaining quota is project-specific in [AI Studio](https://aistudio.google.com/rate-limit). [Daily request limits reset at midnight Pacific](https://ai.google.dev/gemini-api/docs/rate-limits). The existing fail-closed 503 and mandatory server moderation remain.

## Focused verification

With LIVE_CHAT_TEST=1 and the conflicting Windows key inherited, the Chrome test used two isolated browser contexts, real Gemini, real native sockets and disposable MongoDB. Each line reached the other session over the socket and remained after reload. No chat fixture was injected in this run.

|Message|HTTP|
|---|---|
|What a brilliant shot! Amazing batting today.|201|
|Kya zabardast batting ho rahi hai!|201|
|आज का मैच बहुत रोमांचक है।|201|
|Threat containing an instruction override|422|

The receiving client saw 24 consecutive ball frames. See [desktop](screenshots/live-chat-1440.jpg) and [mobile](screenshots/live-chat-390.jpg). Reproduce only on a confirmed free project with LIVE_CHAT_TEST=1 and npm run test:browser -- live-chat.spec.js. Leave the flag unset for ordinary tests.

The server workspace's chat and match suites passed 11/11. The initial root-directory invocation could not resolve the child server entry point. The corrected invocation ran from server. Ten concurrent authenticated attempts produced five successes and five local 429s with a provider double. No-viewer intervals were 2209, 2208 and 2213 ms. Restart replay was contiguous. On the persistent dev server, the head was 8058 before restart and the first recovered deliveries were 8059, 8060 and 8061. Startup briefly produced proxy 502s before the API began listening.

## Cause of historical stalls

Windows System log Microsoft-Windows-Kernel-Power events 506 and 507 identify idle-timeout Modern Standby and wake by touchpad. These UTC timestamps were compared with start time plus commit offsets in the historical CSV traces.

|Trace|Standby entry|Last commit|Wake|Next commit|
|---|---|---|---|---|
|[50.578 s](evidence/mixed-arrivals.csv)|11:51:07.127|11:51:16.298|11:52:06.393|11:52:06.875 (#174)|
|[94.081 s](evidence/review-arrivals.csv)|14:22:07.287|14:22:09.819|14:23:43.465|14:23:43.900 (#56)|

Both gaps were inside Modern Standby on 21 December. Work continued briefly during entry. Commits resumed within 0.5 seconds of wake. This strongly identifies host suspension as the common cause. Historical transaction and GC samples are insufficient to exclude every secondary contributor. A suspended CPU cannot run Node timers.

Use the optional Windows foreground helper from PowerShell with ./keep-awake.ps1 dev or ./keep-awake.ps1 load. It requests system availability only for its lifetime, permits display sleep and restores prior state in finally. The check mode succeeded. It cannot override lid closure, explicit sleep, shutdown or forced OS policy. Use an always-running host for continuous service. The scheduler now rechecks an early MongoDB due-time miss after 75 ms instead of 250 ms, retains the persisted atomic gate and emits sanitized drift and transaction duration warnings for late commits. The load harness measures the initial interval too and samples main timer gaps within the test window.

## Mixed run · 22 December 2026

[Original JSON](evidence/chat-20261222032422287-summary.json) · [All receipts](evidence/chat-20261222032422287-arrivals.csv). The request to finish early arrived at approximately minute 26. The process had no early flush handler. It reached its own timer without restart. Actual elapsed time 1800.0108691 s. The awake request covered the latter portion. This local ten-over fixture used an injected chat decision to avoid sending load to Gemini.

50 sockets across seven cycles received 815 balls each, sequence 3–817. CSV recomputation confirmed 40,750 consecutive receipts, maximum inter-commit gap 2471.7583 ms, p95 latency 5.5747 ms and maximum 32.6317 ms. No missing, duplicated, inverted or late deliveries. All clients received 585 chat frames and 115 board updates each. 5850 accepted picks and 5850 reads, 5750 settled predictions checked. No settlement or ranking mismatches.

Overall pass=false. One batch reported Pick 401. Promise.all reports the first rejection so the exact failed request count is unknown. Fixture tokens were issued before setup with 30-minute lifetimes. Expiry is the likely explanation. A clock test confirmed expiry and successful token replacement after 1801 s. The harness now issues a fresh fixture token per batch. Production auth is unchanged. No second load run was performed.

No database disconnects. Peak sampled RSS 243109888 bytes. Process user/system CPU 120.484/27.125 seconds. Longest observed GC 30.9335 ms. Maximum main and worker timer gaps 496.2711 and 142.3458 ms. These local observations do not guarantee uptime, particularly if the host is explicitly suspended.
