# Krikbuzz Live

Phase 4 · Anushri Kumari · AccioJob India AI Open · Full Stack Build

React, Vite, Tailwind and Express share an npm workspace. The match centre follows a simulated T20 game between two fictional teams. One native browser WebSocket receives committed deliveries. The app uses REST for first load, recovery and innings changes. Fans can predict the next over and see standings update in the same socket. Fan chat requires configured moderation. Commentary AI, Q&A and deployment remain future work.

## Phase 4 demo

Use npm run dev. Register a fan and navigate in the same tab to [Predictions](http://localhost:5173/predictions). Select a range and submit before the indicated over starts. Allow about two overs for a result. Open [Leaderboard](http://localhost:5173/leaderboard) in another tab to watch the public ranking. Use the avatar or mobile menu for My Profile. The browser restores the session until logout or token expiry. A new cycle resets standings and keeps personal history.

[Audit, real screenshots, AI usage and mixed-load evidence](docs/phase4.md) · [Interview guide](WALKTHROUGH.md). Run npm test, npm run test:browser and npm run build from the root. For the mixed test use PowerShell with MIXED set to 1 and LOAD_SECONDS set to 135 as shown in the evidence. Long runs write under docs/evidence.

## Phase 3 real-time demo

Local verification passed with 50 connected sockets for ten minutes. All 13,600 expected frames arrived in order across two match cycles. Commit-to-receipt p95 was 2.925 ms and the maximum was 5.552 ms. Public WSS performance is still untested. See [measured results and limitations](docs/phase3.md).

Open [the scoreboard](http://localhost:5173/matches/demo) in two tabs. Compare delivery numbers and watch Live change to Offline when the browser loses its network. Restore connectivity after several balls. Reconnecting shows the last known score until synchronization finishes. The refresh button forces a new snapshot. No login is needed for a read-only match.

Connect directly at `ws://127.0.0.1:4000/ws?matchId=demo&since=100` after delivery 100, or use since=0 for the full log. The Vite origin proxies /ws with Upgrade enabled. A browser must send the configured PUBLIC_ORIGIN. Use matching HTTPS/WSS in production. Discard duplicate ball sequences and treat sync as a progress marker. The current score and cursor share one IndexedDB record. Clearing browser storage starts a fresh REST bootstrap.

Run `npm run test:load -w server` separately for the ten-minute, 50-client test. It starts an isolated replica set and a loopback HTTP server, and writes [summary](docs/evidence/ws-summary.json) and [raw timing rows](docs/evidence/ws-arrivals.csv). For a quick diagnostic set LOAD_SECONDS=15 in your shell. Short runs use ignored server/.local storage. See [Phase 3 evidence](docs/phase3.md) for scope, limitations, AI usage and walkthrough notes.

[Desktop scorecard](docs/screenshots/scorecard-1440.png) · [Mobile scorecard](docs/screenshots/scorecard-390.png) · [Timeline](docs/screenshots/timeline.png) · [Second innings](docs/screenshots/chase.png)

## Live simulator

- GET /api/matches returns a matches array with demo, a committed head, both available innings, rosters, recent balls, and the prior result after rollover. The response uses a transactional snapshot.
- GET /api/matches/demo/balls?since=0 streams one JSON object with a balls array. The lower bound is exclusive. A request captures a fixed upper bound and sorts by seq ascending. For a long history use the last processed sequence instead of zero.
- POST /api/matches/demo/simulate requires an admin Bearer token. This is an idempotent wake-up. It uses the same due-time gate as the scheduler and cannot reset the match or force extra deliveries.

Local MongoDB now uses a single-node replica set for transactions, retaining the existing data directory. External MONGODB_URI must point to a transaction-capable replica set. A single local node does not provide high availability. Stop any earlier development process before restarting.

The server targets one attempt every 2.2 seconds, including when no browser is open. Each transaction updates Match only when MongoDB server time has reached dueAt, allocates head + 1 and writes the Ball and Innings together. Competing transactions recheck that gate. The unique matchId/seq index is a second guard. MatchCycle stores the seed, roster, start/end and result. Sequence numbering never resets. An outage pauses deliveries, and recovery resumes from the committed head without simulating downtime.

The scoring engine models six legal balls per over, 20 overs, ten wickets, a two-innings chase, five rotating bowlers, caught/bowled dismissals and free hits. A wide adds one without a ball faced. A no-ball adds one plus bat runs, counts as faced in this model and preserves the legal count. Bat runs alone determine strike changes before end-of-over rotation. Other dismissal types, byes, weather and super overs are outside this simulator. Ties remain ties.

## Local development

Tested with Node 26.13.0, npm 11.20.0 and Windows. Run from the repository root.

~~~sh
npm ci
npm run dev
~~~

Open [Home](http://localhost:5173/), [register](http://localhost:5173/signup), open [your profile](http://localhost:5173/profile), log out, then [log in](http://localhost:5173/login). Try [Match centre](http://localhost:5173/matches/demo) and switch between Scorecard and Commentary. [Health](http://127.0.0.1:4000/api/health) should return exactly {"status":"ok"}. Stop both services with Ctrl+C.

Vite proxies /api to the API on 127.0.0.1:4000. Keep that port unless updating the proxy too. Development starts a loopback MongoDB server on port 27027 with persistent WiredTiger files under server/.local/mongo. First startup or integration test may download a large MongoDB binary (about 882 MB here). This local database has no authentication. Use only on a trusted development machine. For an existing database copy [.env.example](.env.example) to server/.env and set MONGODB_URI. Do not use a production database for development or browser tests.

Development creates a temporary signing secret when JWT_SECRET is absent. For stable signing, set a randomly generated secret of at least 32 bytes in server/.env. The browser keeps tokens in memory. Reloading requires another login, while accounts persist. Do not put secrets in Vite variables. The standalone server start requires the database URI and secret.

## Access and tests

POST /api/auth/signup accepts email, password and name. POST /api/auth/login accepts email and password. Both return token and user. Signup always creates a fan. Phase 1 uses 6 or more characters and bcrypt's 72-byte limit, without mandatory symbol or mixed-case rules. Login attempts are limited by IP and normalized account within a single process. Shared limits are pending multi-instance work.

GET /api/auth/me and GET /api/admin/status are supplementary protected routes using Authorization Bearer. For a local operator, start the server, set ADMIN_EMAIL and a unique strong ADMIN_PASSWORD of 16 or more characters in server/.env, run npm run admin in another terminal, then remove these two values. Log in with that account and visit /admin. The command refuses to overwrite existing users. Never publish operator credentials.

~~~sh
npm test
npm run build
npm run test:browser
~~~

The API suite creates a disposable MongoDB database. The browser suite uses installed Chrome, starts isolated services on ports 5184 and 4084 with a disposable replica set and saves screenshots under ignored test-results. The build checks the client bundle. See [verification plan](TESTING_PLAN.md) for future gates.

### Phase 2 verification · 21 December 2026

|Run|Observed local result|
|---|---|
|npm test|23 passed in 18.94 s. Includes the eight Phase 1 checks, seeded scoring, transaction rollback, eight concurrent claimants, saved history, restart and client merging|
|npm run test:browser|8 Chrome checks passed in 17.5 s across 320, 390, 768 and 1440 px. The former empty commentary assertion now runs in a controlled empty-history test. Real match tests compare the score to the persisted delivery|
|npm run build|Successful Vite production build|

The automated no-viewer process recorded 2,216, 2,211 and 2,206 ms gaps. Integration tests used a one-over cycle to cover rollover quickly. The local T20 history audit found 187 consecutive unique sequences, matching run, wicket and legal-ball totals in both innings. One deliberate restart of the backend and local database caused a 9.669 s gap. The latest 50 intervals at that audit were at most 2.216 s. This is a local sample, not a production uptime guarantee.

## Hosting and AI feasibility

[Oracle Cloud Always Free compute](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) is a candidate for a self-managed VM with Node, TLS proxy and process supervision. Home-region capacity and reclamation of idle instances make availability uncertain. [Render Free](https://render.com/docs/free) can sleep after 15 minutes, unsuitable for continuous unattended play. No free option has been verified through January. No service provisioned.

At the planned 2.5-second cadence, 34,560 deliveries need commentary daily. Measure [actual Gemini project quotas](https://ai.google.dev/gemini-api/docs/rate-limits) before selecting a model. Reserve chat and Q&A capacity, batch commentary where latency permits, enforce a shared daily budget and visibly label deterministic fallback. See [AI design](AI_ARCHITECTURE.md) and [deployment plan](DEPLOYMENT_PLAN.md).

## AI usage

The [Phase 3 AI log](docs/phase3.md) records the socket design, code review, failed run and corrections. See the [Hinglish rehearsal guide](WALKTHROUGH.md) for an independent explanation of replay, reliability and latency.

Codex assisted with planning, implementation and automated verification. The original cricket hero was generated for this project. The product has no live LLM integration at this stage. Browser review identified an incorrect mobile image crop. The mobile background now uses explicit cover sizing.

Phase 2 work used Codex for the reducer, transaction design, scorecard and tests. A failed duplicate-insert test exposed a Mongoose nested version-key mismatch during rollback. Aligning the nested schema options restored the expected duplicate-key error. A Node import failure led to extracting the UI history merge into a separate testable module. All match decisions use deterministic server logic.

### Phase 4 AI usage

See the [implementation and review log](docs/phase4.md#ai-usage-log). The local competition demo uses deterministic server scoring. AI features remain upcoming.

## Phase 4 review corrections

Use http://localhost:5173 in development. The browser can restore a session on reload for the original 30-minute token lifetime. Use Logout on shared devices. See [review findings, screenshots and measurements](docs/review.md).

## Phase 5 fan chat

Open [Fan Chat](http://localhost:5173/chat) after npm run dev. Guests can read the latest discussion. Sign in to post. Set AI_PROVIDER to gemini, AI_MODEL to gemini-3.5-flash-lite or another available model and GEMINI_API_KEY in ignored server/.env. AI_TIMEOUT_MS is optional. Restart the server after editing. An unavailable decision returns 503. See [test scope and limitations](docs/chat.md).

## December 22 correction

[Live chat verification and simulator timing evidence](docs/corrections.md). Windows dev demo ke liye PowerShell mein ./keep-awake.ps1 dev chala sakte hain. Idle standby mein CPU pause hua tha. Local server/.env ki Gemini settings ko development mein priority milti hai. Production mein host settings priority leti hain.

## Phase 6 local review

Capacity update — compact 32-delivery batches with a 75-second partial flush threshold and 96 active jobs per match. Hindi and Hinglish answers use verified localized facts. See [capacity benchmark and limits](docs/phase6.md). Continuous coverage remains unverified.

Open /matches/demo#commentary or sign in and use /insights#ask. Run npm run dev with the existing server/.env configuration. COMMENTARY_BATCHES_PER_DAY defaults to 200. Set it to 0 to pause new commentary batches. Never commit credentials. See [measurements and limitations](docs/phase6.md).

### AI usage log
Codex assisted with the worker, assistant, reauthentication feedback and tests. Live Gemini generated constrained sentences and selected verified answers. We tightened the answer check from a key to a key plus matching sentence and corrected brittle browser selectors. Local tests use doubles unless explicitly enabled.

## Gemma review

AI usage log — Codex added the opt-in Gemma benchmark. Eight live failures prevented selection. Gemini remains active. See [evidence](docs/phase6.md).

[Phase 6 recovery evidence](docs/codespace-recovery.md) covers the fresh Linux development replica set. Run the browser suite separately from LIVE_CHAT_TEST=1, which selects only the live chat fixture. The default suite uses AI doubles.

## Phase 7 verification

Run npm ci and npm run build. Set REDIS_URL only for private Redis. Production builds register a service worker for the public offline scorecard. The live data source remains MongoDB. [Evidence and limits](docs/phase7.md)
