# Krikbuzz Live | Evidence and scoring matrix

Anushri Kumari · Full Stack Developer · Build · Round 2 · December 2026

## Source boundaries

Basis: the candidate's planning instructions and the single supplied 22-section Krikbuzz text combining competition requirements and build guidance. Sections 3–12 and 19 control contract, features and marks. There is no separately labelled original in the attachment to compare independently. An explicit organizer requirement overrides a design preference. Preserve the exact supplied shapes in [API contract](API_CONTRACT.md). Reconcile any additional portal examples before freezing tests. The [public overview](https://acciojob.com/aiopen) gives general guidance.

[Public rules](https://acciojob.com/aiopen/rules) specify solo work, fresh history after unlock, three submission lines, a working link through January and one walkthrough attempt. They list 26 Dec versus 27 Dec in the 21 Dec organizer email and candidate request. Aim for 26 Dec 18:00 IST and check portal. Never backdate commits.

P0 = mandatory. G = separately listed goals whose exact scoring needs confirmation. B = named bonus. Numbers denote **shared category maxima**, counted once. G and B have no verified individual weights. Planned means no implementation or test evidence yet. Test IDs refer to [verification](TESTING_PLAN.md).

|ID|Official requirement as supplied|Approach|Components|Database dependency|API dependency|Acceptance criteria|Testing strategy|Marks|Priority|Implementation status|
|---|---|---|---|---|---|---|---|---|---|---|
|M1a|Signup and login|Hash, verify, issue JWT|Forms, auth service|User|signup, login|Unique email, hashed password, fan JWT, throttled failures|T1 integration|10 auth|P0|Implemented and verified locally, see Phase 4|
|M1b|Fan and admin|Server role check|Guard, admin panel|User, Match|simulate|Fan forbidden, admin allowed|T1 role table|10 auth|P0|Implemented and verified locally, see Phase 4|
|M2a|Always live demo|Due clock and single writer|Scheduler, scoreboard|Match, MatchCycle|matches, health|No gap over 3 s in healthy soak, loops unattended|T2 soak|12 feed|P0|Local cadence and loop tested, extended soak pending|
|M2b|Cricket model|Deterministic reducer|Engine, scorecard|Innings, Ball|balls|Recomputed totals agree after extras and wickets|T3 fixtures|12 feed|P0|Implemented and tested locally|
|M2c|Durability|Commit sequence with ball|Transaction, recovery|Match, Ball|balls|Restart and cycle never reuse seq|T4 crash|12 feed|P0|Implemented and restart tested locally|
|M3a|Native real time|Per-room send|ws hub, UI store|Ball|/ws|50 connected, every ball within 1 s|T5 load|20 realtime|P0|Local pass, 13,600 frames, max 5.552 ms|
|M3b|Reconnect|Subscribe, fence, drain|Replay reader, cursor|Ball, Match|/ws, balls|Strict contiguous stream including replay boundary|T6 race|20 realtime|P0|Local pass, 50/50 exact histories after reconnect|
|M4a|Upcoming over only|Shared write gate|Pick panel, simulator|Match, Prediction|predictions|One pick per user, late and duplicate rejected|T7 contention|15 predictions|P0|Implemented and verified locally, see Phase 4|
|M4b|Three buckets, extras and points|Settle once|Scorer, ranking|Prediction, Ball, computed ranking|leaderboard, /ws|10, 3, 0 and live cycle ranking|T8 matrix|15 predictions|P0|Implemented and verified locally, see Phase 4|
|M5a|Fan chat|Rolling per-user limit|Composer, history|ChatMessage, limiter|chat, /ws|Five in 10 s, sixth denied, name and time survive reload|T9 concurrent|10 chat|P0|Local HTTP, MongoDB and socket checks passed with moderation double|
|M5b|AI moderation|Decide before storage|Classifier, guard|ChatMessage|chat|Abuse 422, no broadcast|T9 safety|10 chat|P0|Gemini 3.5 Flash-Lite 6/6 live samples and HTTP 422 verified, see docs/chat.md|
|M6a|AI commentary|Async verified facts|Worker, timeline|Ball, Commentary|/ws, balls|One line per delivery, same seq, persisted, fallback labeled|T10 outage|18 AI|P0|Partial - daily capacity limited|
|M6b|Ask the Match|Compute then verbalize|Intent, facts, assistant|Innings, Ball|ask|Exact numbers, unknowns declined|T11 golden set|18 AI|P0|Locally verified - current innings|
|M7a|Product quality|Adaptive states|All views|Public projections|All|Mobile and keyboard paths usable|T12 browser|15 engineering|P0|Partial, local Chrome and test evidence|
|M7b|Engineering and deployed product|Contract tests, secure config, runbook|CI, single origin|Indexes, backups|All|Public origin in incognito, test accounts, real AI and durable data|T13–T14|15 engineering|P0|Planned|
|G1|Redis horizontal scaling|Pub/sub plus repair|Two hubs|Redis, MongoDB|/ws|Both nodes agree after disconnect|T15|Unallocated|G|Planned|
|G2|AI innings summary|Final fact snapshot|Worker, recap|Innings, Commentary|/ws|Exactly three grounded highlights per innings|T16|Unallocated|G|Planned|
|B1|Wicket notifications|Opt-in Web Push|Service worker|PushSubscription|Additional consent routes|One alert per wicket and device under test|T17|Bonus pool|B|Planned|
|B2|Offline PWA|Cache public snapshot|Manifest, service worker|IndexedDB|matches, /ws|Install, dated offline view then catch-up|T17|Bonus pool|B|Planned|
|B3|Voice Ask|Review transcript|Mic control|As M6b|ask|Speech input, spoken answer and text fallback|T17|Bonus pool|B|Planned|

|ID|Delivery requirement|Approach|Components|Database dependency|API dependency|Acceptance criteria|Testing strategy|Marks|Priority|Implementation status|
|---|---|---|---|---|---|---|---|---|---|---|
|M7c|Documentation and tests §§16–18|Capture real evidence|README, architecture, CI|Test replica set|All|Fresh clone reproducible, screenshots and limitations accurate|T13|15 engineering|P0|Partial, local Chrome and test evidence|
|D1|Repository and availability §17|Fresh public GitHub history and monitoring|Deployment, ops|Durable cluster|Live origin|Creation after 21 Dec 00:00 IST, accessible through 31 Jan 2027|T14 and daily checks|Submission|P0|Planned|
|D2|Walkthrough §§19–21|Own explanations and AI log|Walkthrough notes|Redacted fixtures|Live demo|Candidate can trace a ball, explain failures and complete session|Timed rehearsal|50% final|P0|Planned|

## Evidence checklist

- [ ] 10 auth. Record redacted signup/login and 401/403/admin success.
- [ ] 12 feed. Save cycle boundary sequence, scoring fixture and restart trace.
- [x] 20 real time. [Local evidence](docs/phase3.md) covers timing, sequence comparison and recovery. Public WSS verification pending.
- [ ] 15 predictions. Save conflicting requests and final ledger reconciliation.
- [ ] 10 chat. Capture allow, 422 and 429 with second browser observing.
- [ ] 18 AI. Show a real generated line, grounded answer, refusal and forced outage.
- [ ] 15 engineering. Provide setup instructions, architecture, CI report, device screenshots, limitations and live smoke record.
- [ ] Up to +30 total bonus per candidate. Show only verified features with device and failure evidence. Confirm eligibility and caps. No projected award.
- [ ] Submission. Confirm accessible GitHub history, exact live URL, three lines and receipt. Complete walkthrough in organizer window.

Base sums to 100. Prepare equally for project and walkthrough (50% each per candidate). No assumption about normalization of bonus marks.

## Phase 4 evidence

[M4 tests and limitations](docs/phase4.md) cover the 15-mark category once across both rows. M1–M3 regression tests passed locally. The initial mixed run missed M2 cadence despite good M3 delivery latency. The shorter queued run met both bounds. Repeat the full soak in the submission environment. M5, M6, public deployment and bonus work remain open. No marks awarded or inferred.

## Corrective review

M1–M4 and the local M7 UI checks passed in the final runs. M2 retains an intermittent pause risk. Both ten-minute runs and all screenshots are in the [review report](docs/review.md). M5, M6, public deployment and bonuses remain open.

## Phase 6 local review

Capacity follow-up — 63/64 validated across two full 32-line Gemini samples. Maximum 16.30% daily at the local cap. M6a remains partial. Hindi and Hinglish answers verified locally.

M4 expiry and renewed submissions verified locally. M6 shares 18 marks across both rows. Live batch success does not establish continuous coverage. [Evidence](docs/phase6.md).

## Gemma review

M6a remains partial. No Gemma batch passed live verification. [Benchmark](docs/phase6.md).

### Windows recovery checkpoint

M2 and database-dependent M1–M6 regression checks await an approved MongoDB binary. Offline copy hash verified. M6a remains partial at a theoretical 6,400 of 39,273 deliveries per day (16.30%). [Recovery evidence](docs/phase6.md).

Official 8.3.16 Community MSI verified, then rolled back after Windows blocked UpdateMongoYAML (1723, exit 1603). M2 recovery and dependent M1–M6 tests remain blocked. [Evidence](docs/phase6.md).

[Codespace recovery](docs/codespace-recovery.md) verified M1, M3, M4 and moderation locally. M2 missed cadence twice. M6a remains capacity limited. M6b multilingual probes passed. Deployment pending.

## Phase 7 verification

M1, M3, M4 and M5 retain regression evidence. M2 passed two short samples, long-term cadence remains conditional. M6 multilingual Ask passed, continuous commentary remains partial. M7 Chromium and build passed, manual assistive technology and production remain open. G1 two listeners passed. G2 constrained recap generation and caching passed on one live fixture. Offline scorecard tested. Push and voice deferred. [Evidence and limits](docs/phase7.md)

## Cloudflare Production Status (Phases 9–12.3)

- **Live URL:** `https://krikbuzz-live.me` (fallback: `https://krikbuzz-live.anushrikumariatps592007.workers.dev`)
- **M1 (Auth & RBAC):** Verified live (`201` signup, `Secure; HttpOnly; SameSite=Strict` cookie, restore, logout, `401`/`403` guards).
- **M2 (Always-live simulator & durability):** Verified live through `cycle: 24` / `head: 2812` with `0` `SQLITE_BUSY` and `2504–2509 ms` max PoC edge alarm gap. Current deployed backend uses `TICK_MS = 2700 ms` + O(1) read optimization; **post-reset confirmation pending after `25 Dec 2026, 05:30 AM IST`.**
- **M3 (WebSocket & reconnect replay):** Verified live with 50 concurrent WS clients (`missing: 0`, `duplicates: 0`, `ordered: true`, `p50: 166 ms`, `p95: 819 ms`) and local optimized regression (`missing: 0`, `duplicates: 0`, `ordered: true`, `p95: 246 ms`).
- **M4 (Predictions & leaderboard):** Verified live (`201` pending, `409` duplicate/locked, `200` empty real board).
- **M5 (Moderated fan chat):** Verified live with Gemini `gemini-3.5-flash-lite` (`201` allow, `422` abuse, fail-closed `503` without key).
- **M6 (AI commentary & Ask AI):** Verified live (`2/11` to `20/61` ready in fresh cycles; **~20% daily free-tier cap max** at `6,400 / 32,000` deliveries, fallback honestly separated). Ask AI verified exact score + weather refusal.
- **M7 (Engineering, UI & security):** Single-line desktop header & accessible mobile `<dialog>` fix deployed; non-blocking `Auth.jsx` guest fallback live (`5812b72a...`); Phase 12.3 durable write-budget checkpointing & `alarmNeedsRecovery` verified locally (undeployed); secret scan `0` hits; `.gitignore` hardened.
- **PWA (`B2`):** Safe public-only `manifest.webmanifest`, `offline.html`, and `sw.js` (`kb-offline-v1`, excludes `/api`) preserved from remote `origin/main` (`68854cd`).
