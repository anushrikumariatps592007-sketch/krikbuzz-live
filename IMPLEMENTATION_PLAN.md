# Krikbuzz Live | Implementation plan

**Anushri Kumari · AccioJob India AI Open · Full Stack Developer · Build · 21 December 2026**

Planning only. Implementation starts after approval. Target a public demo that works on the first incognito visit without operator intervention. Label every match view “Simulated”. Use original assets and real persisted user activity. No external cricket API, fabricated participants, manual score edits or synthetic performance claims.

## Delivery order

|Phase|Deliverable and decision gate|Reference|
|---|---|---|
|1|Check repository provenance, shared schemas, replica set transactions, hosting fit and responsive shell|[Roadmap](DEVELOPMENT_ROADMAP.md), [UI](UI_UX_PLAN.md)|
|2|Health and identity, server permissions, contract fixtures for every route|[API](API_CONTRACT.md), [Security](SECURITY_PLAN.md)|
|3|Pure scoring rules, durable demo and read projections|[Data](DATABASE_DESIGN.md)|
|4|Prove replay and 50-client performance before adding fan traffic|[Protocol](WEBSOCKET_DESIGN.md)|
|5|Submit, lock and settle picks. Reconcile leaderboard with ledger|Below|
|6|Moderate chat, enrich each delivery, answer from computed facts|[AI](AI_ARCHITECTURE.md)|
|7|Run mandatory suites on the release candidate, fix significant issues|[Testing](TESTING_PLAN.md)|
|8|G1 and G2, then only independently tested bonuses if time permits|[Architecture](ARCHITECTURE.md)|
|9|Promote tested revision, verify public routes, prepare evidence and manual handoff|[Deployment](DEPLOYMENT_PLAN.md), [Matrix](REQUIREMENTS_MATRIX.md)|

Do a staging deployment during phase 1 and repeat from phase 4. After each phase run applicable tests, resolve regressions, record what remains, explain the main functions and trade-offs in simple Hinglish, then make a genuine focused commit. Keep an AI usage log with suggestion, verification, correction and final decision.

## Simulator specification

Proposed limited-overs model: two 11-player sides with stable fictional roster IDs and names, 20 overs each, 6 legal balls per over, 10 wickets. Alternate first batting team each cycle. Rotate five bowlers round-robin, no consecutive overs and maximum four per bowler. Test with short formats. Store rules and seed with each cycle. A seeded draw keyed by cycle and seq makes a retried transition reproducible. Tune distributions by recorded simulations. Example relative weights for dot, 1, 2, 3, 4, 6, dismissal, wide and no-ball are 28, 34, 10, 2, 11, 5, 5, 3, 2. Treat these as demo choices.

~~~mermaid
stateDiagram-v2
    [*] --> Recover
    Recover --> Ready: create or restore
    Ready --> Delivery: due and ownership confirmed
    Delivery --> Ready: more balls
    Delivery --> Change: end of first innings
    Change --> Ready: target set
    Delivery --> Result: chase or innings end
    Result --> NewCycle: archive result
    NewCycle --> Ready: keep sequence
    Delivery --> Recover: failed transaction
~~~

### Transition pseudocode

~~~text
On startup
  Verify indexes and replica set. Atomically create demo if absent with seq 0,
  cycle 1, innings 1, due now and the first prediction window.
  If already present read saved pointers, highest ball and pending jobs.
  Require head and last ball to agree. On mismatch suspend writes and reconcile
  from immutable history. Never reseed an existing match.
Start innings
  Choose batting order, first pair, next batter index 2 and first bowler.
  Zero totals, legal balls, wickets, current over and player lines.
  Set target null for first innings, otherwise first runs + 1.
On each due tick, even without viewers
  In one transaction claim demo only if expected seq, ownership epoch and due time match.
  Read active state. Assign seq = head + 1, over = floor(legal / 6) + 1.
  Sample outcome from allowed set. Compute bat, extras, completed runs, wicket and legality.
  Apply player and team rules below. Append Ball with post-delivery score.
  Lock started window and expose next eligible over, if any.
  If six legal balls in over, enqueue settlement and close over.
  If target reached, ten down or legal == 120, finalize innings and enqueue recap.
    Close partial started over, void unopened picks.
    After innings 1 initialize chase and open its over 1.
    After innings 2 record result, finish cycle, increment cycle and start fresh innings 1.
  Persist all changed innings, cycle, jobs and head. Schedule next due at tick time + 2.5 s.
  Commit with majority acknowledgement. Only then notify hub and asynchronous workers.
On conflict reread state. On uncertain commit resolve transaction outcome and inspect seq.
On downtime resume with one due tick, never generate a burst of fictional missed time.
~~~

A 2.5 s target leaves 500 ms for scheduling and storage variation. Monitor commit intervals across boundaries. Alert and record outages separately. Do not promise cadence while the database is unavailable.

### Scoring ledger

- A legal ball adds one legal delivery to team and bowler. Dots and bowler wickets count as balls faced. A normal hit adds 0, 1, 2, 3, 4 or 6 to batter, team, over and bowler conceded runs. Count only bat boundaries in fours and sixes.
- Simplified wides add one penalty, no bat run or ball faced. No-balls add one penalty plus sampled bat runs, charge both to bowler and count a ball faced in this model. Neither increments legal balls. No simultaneous wide and no-ball. No dismissal on illegal balls. Carry a free hit after a no-ball across further illegal deliveries. Exclude bowler dismissals on a free hit. Restrict generated dismissals to bowled or caught with zero runs. Byes, run-outs, weather, reviews and super overs are outside this generator.
- Swap ends on odd completed runs, excluding penalties. Replace dismissed striker with next batter unless innings ended. Swap ends again after sixth legal ball if continuing. A single on ball six leaves the same batter facing next over. Record original participants before changing ends.
- Display overs as quotient and remainder, never decimal arithmetic. At 17 legal balls display 2.5. Current rate = 6 × runs / legal. Required rate = 6 × max(target − runs, 0) / remaining legal balls. Strike rate = 100 × bat runs / faced. Economy = 6 × conceded / bowler legal. Show dash for zero denominators. Round display only to two decimals.
- Chase ends immediately even on a winning wide. Credit full winning boundary. If target met report wickets remaining, otherwise equal totals tie or first side wins by run difference. Test target one. Preserve final score in the ending Ball and result card even though current pointers advance in the same commit.

## Prediction protocol and pseudocode

Treat innings and overs as one-based. Open over 1 on innings creation. After the first delivery attempt of over N, including a wide, the only eligible window becomes N+1 within that innings. The first window can be very short. Use server state for every decision. Never infer start from legal count alone.

~~~text
Submit
  Bind authenticated user and cycle observed at request admission.
  Transactionally update Match where cycle and open innings/over equal request,
  incrementing gateVersion. If unmatched reject closed/stale (409).
  Insert pending Prediction with unique match, cycle, innings, over, user.
  Commit together or roll back both. Map unique conflict to 409.
Settle closed over
  Read immutable Balls for exact key. Sum bat + extras across all attempts.
  actualIndex = 0 for totals <= 5, 1 for <= 10, else 2
  For each pending pick in bounded batches
    distance = absolute difference between chosen and actual bucket indexes
    points = [10, 3, 0] at distance
    Transactionally change pending to settled, recording points and total.
    Only if changed, increment user's cycle Leaderboard and cycle rank version.
  Recheck no pending rows. Publish versioned top list and complete job.
~~~

Both submission and first ball write the same Match document. MongoDB will abort a conflicting transaction. Retry with the original cycle pinned and fresh gate check. First commit wins. A read followed by an unrelated insert alone would allow a late pick. The unique key also rejects an attempted replacement. Persist settlement jobs in the ball transaction, lease and retry after crashes. A retry after scoring but before publish can safely republish the same ranking version.

Assumptions pending more specific rules: settle partial started overs at innings end on actual runs, mark never-started picks void without points. Rank by points descending then user ID ascending, retain previous cycles separately. For 8 runs the middle bucket gets 10 and either neighbor gets 3. For 11 runs a low pick gets 0. Never silently retry a submission across cycles. The supplied body has no cycle token, so an old request arriving in an identical later window cannot be distinguished perfectly. Refresh UI on transition and use an optional If-Match header for first-party clients.

## Planned repository map

Only the twelve root Markdown plans exist at planning completion. Future files below describe ownership.

~~~text
krikbuzz-live/
  client/
    src/
      main.tsx, router.tsx       bootstrap, navigation and boundaries
      layouts/, pages/           shell and route composition
      components/, styles/       accessible controls, tokens and charts
      features/                  match, scorecard, predictions, chat, ask, admin
      hooks/, context/           socket lifetime, auth and match state
      services/, utils/          HTTP, event decoder, score formatting
    public/                      original icons, optional manifest and worker
    tests/                       component and browser journeys
  server/
    src/
      app.ts, main.ts            Express composition, HTTP upgrade and shutdown
      config/, middleware/       environment, DB, identity, validation and quotas
      routes/, controllers/      exact paths and request mapping
      models/, services/         Mongoose indexes, transactions and use cases
      simulator/                 rules, deterministic reducer, scheduler
      websocket/                 rooms, ordered sender, heartbeat and replay
      ai/, workers/              provider, prompts, validators, job recovery
      utils/                     clock, IDs, redaction and metrics
    tests/
      unit/, integration/        pure rules and replica set races
      contract/, load/           HTTP and frame fixtures, concurrent probes
  shared/                        public schemas only, no server credentials
  docs/                          screenshots, evidence, AI log and runbooks
  deploy/                        service config and health settings
  .github/workflows/             CI checks and authorized release gates
  package.json, lockfile         workspace commands and reproducible versions
  .env.example, .gitignore       empty settings and exclusions
  README.md, WALKTHROUGH.md      verified setup and candidate rehearsal
  ARCHITECTURE.md                maintained design with links to sibling plans
~~~

Use TypeScript if familiar, otherwise keep identical module boundaries with JavaScript and Zod. Keep time and randomness injectable. Controllers translate requests, domain functions own cricket rules, repositories own database work. No secondary scorer in React.
