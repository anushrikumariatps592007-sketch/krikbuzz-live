# Delivery roadmap | Anushri Kumari

Full Stack Developer, Build · All dates December 2026 IST. Planning only. **Candidate deadline 27 Dec, 11:59 PM IST** per supplied document and Round 2 email. [Public rules](https://acciojob.com/aiopen/rules) also show 26 Dec, 11:59 PM. Protect against the earlier cutoff by targeting manual submission readiness by 26 Dec 18:00. Confirm actual portal window before relying on 27 Dec. No automatic submission.

## Effort and critical path

High complexity for a solo week. Estimate 53–64 focused hours for core work and release checks, excluding stretch work and ongoing operations. Assumes familiarity with React/Node and availability of hosting and AI capacity. A planning delay reduces available build time. Do not trade integrity tests for optional features. Start staging early. Keep at least four hours of the 26th for deployment issues and the 27th as contingency if permitted.

|Date and effort|Dependencies|Tasks and expected output|Tests and completion criterion|Proposed genuine commit checkpoints|
|---|---|---|---|---|
|21 Dec · 7–8 h|Planning approval, eligible fresh repo, hosting decision|Set up workspace, CI, environment validation, local replica set, shared contract fixtures, UI shell, signup/login, admin seed. Prove staging health and model access if authorized|T1 and T13 subset. Fan role enforced, admin private, staging risk recorded|Project foundation and tokens · Auth and role tests|
|22 Dec · 9–11 h|DB transactions and account model|Indexes, seeded reducer, simulator lease, durable state, cycle transition, scoreboard snapshot and history|T2–T4. Independent totals and restart agree. Start overnight soak|Scoring fixtures · Durable demo and scorecard|
|23 Dec · 9–11 h|Durable Ball and head|Upgrade, room queues, replay buffer, heartbeat, connection UI and measurement harness. Staging WSS and early deployment rehearsal|T5–T6. All 50 clients meet gates. Resolve missing events first|Ordered stream · Replay recovery and timing evidence|
|24 Dec · 9–11 h|Ordered stream, auth and provider probe|Prediction gate, points ledger, live ranks, approved chat history, quota and moderation|T7–T9. Reject late picks, reconcile ranks, 422 and 429 verified|Pick locking · Idempotent leaderboard · Moderated chat|
|25 Dec · 9–11 h|Reliable jobs, AI access and deterministic stats|Commentary, grounded Q&A, timeout paths, finish mandatory screens, full regression, prepare production candidate and documentation|T1–T14 as applicable. Deployed rehearsal, redacted evidence and defect list. Freeze new scope if any mandatory issue remains|Grounded AI · Mandatory journeys · Release candidate|
|26 Dec · 7–8 h core|Release candidate, credentials, public URL|Polish responsive and accessible UX, promote production, verify accounts, rehearse rollback and prepare submission package. G1, G2 or bonuses only if spare time and all mandatory checks pass|T12–T14 plus T15–T17 for claimed features. Aim ready by 18:00. Save receipt after candidate submits|Accessibility fixes · Verified deployment docs · Separate optional commits only if tested|
|27 Dec · 3–4 h|Verified production revision and actual submission status|Final production deployment if still needed and permitted, repeat public smoke, check documentation and walkthrough preparation. Avoid changing submitted revision without permission|T14, timed rehearsal, check live origin, receipt and organizer email|Final evidence and walkthrough notes if still within permitted window|

Each day record actual versus estimated time, blockers and test output. Commit only genuine work and preserve history. No placeholder commits. If deployment or quota access is unresolved on day one, treat it as an immediate release risk. If core work is behind on the 24th, reduce animation and chart variety and defer optional screens beyond the requested set. Preserve accessible flows and all mandatory behavior.

## Stretch budget outside core estimate

G1 requires roughly 4–7 h for two instances, shared quota and failover exercises. G2 needs 2–3 h using existing fact validators. Offline PWA needs 3–5 h, voice 2–4 h, push 4–7 h including device tests. Combined 15–26 extra hours makes all five high risk. Prefer already-tested G2 reuse, then G1 where infrastructure is available. Choose bonuses after mandatory verification based on remaining time and browser access. Do not count untested features. Re-run full smoke after each optional change.

## Future README and delivery package

- Overview, competition scope, clear simulator label, original screenshots from actual build, stack and completed/pending feature table.
- Clean install commands, pinned runtime, replica set setup, environment example with no values, admin provisioning, disposable test access, exact public endpoints and socket examples.
- Commands and real results for unit, integration, contract, UI and 50-client runs, reference revision and environment, deployment steps, limitations and rollback instructions.
- AI usage log showing where coding help was accepted or corrected, production prompts, actual provider versus fallback evidence and cost constraints. Keep ARCHITECTURE.md aligned with shipped code.
- Check repository visibility and creation timestamp, links in incognito, three accurate submission lines covering product, distinctive behavior and verified evidence. Candidate submits manually. Monitor through 31 Jan 2027 inclusive.

## WALKTHROUGH.md rehearsal outline

The organizer's Round 2 email says a walkthrough link arrives within 24 hours after submission and gives 48 hours to take it. Watch the actual invite. Reserve a quiet uninterrupted session, laptop, microphone and camera. One attempt. The candidate must answer independently. The following is a practice allocation, not a claim about exact interviewer questions.

|Minutes|Demonstration and likely question|Answer Anushri should be able to explain|
|---|---|---|
|0–2|What did you build and why one server?|One public origin serves UI, API and socket. Fewer routing mistakes and one live stream|
|2–5|How do you trust a score or account?|Trace JWT verification and fan/admin split. Show wide versus legal count and atomic MongoDB update|
|5–8|Why no missed balls on reconnect?|Draw buffer first, snapshot head, replay sorted history, then drain. Demonstrate disconnect and restart|
|8–11|What prevents a late pick or double award?|Show shared write gate, unique key, pending guard, 8-run example and rank reconciliation|
|11–15|Where can AI go wrong?|Show moderation 422, computed rate, exact refusal, commentary job and fallback. Explain a rejected AI suggestion from the real log|
|15–18|How do you know it works?|Read real raw load evidence, maximum latency, a failure and fix. Explain Redis loss and bandwidth at 100k|
|18–20|What remains risky?|Walk through deployment, quota, retention, scaling limits and honest omissions|

For each implemented core function add its real file, input, output, side effects, failure path and proving test to the future walkthrough. Practice in plain words: “Ball pehle database mein save hoti hai. Connection tootne par last processed number ke baad ki balls order mein milti hain. AI score decide nahi karta.”
