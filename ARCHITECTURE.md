# Architecture | Krikbuzz Live

## Shipped through Phase 3

The Node HTTP listener accepts Express requests and upgrades /ws through ws. A socket is scoped to one match. Browser Origin, match slug, query uniqueness, safe cursor, capacity and match existence are checked before upgrade. Public read access works without bearer tokens. Incoming application messages close with 1008. Request and socket limits are in-process. A reverse proxy needs a trusted client-address design before public scaling.

The simulator calls publish only after a successful transaction. The local hub serializes a delivery once per match, including a safe scorecard projection for direct live events. A future Redis subscriber can call the same publish interface. A shared room check every 400 ms compares committed heads to idle readers and fills notification gaps from indexed Ball history. The persistent Ball log is the recovery source for Phase 3. Separate outbox jobs, AI workers and Redis below are future design.

Each socket joins its room before its second, definitive high-water read. A single writer reads at most 250 historical rows per page, merging queued notifications by seq. It will only enqueue the next consecutive value. The final queue check, live sync marker and handoff run without an intervening await. Replay and repair rows can omit the optional live card. The browser serializes processing, validates frames, and refreshes a consistent projection when needed. IndexedDB pairs the last applied cursor with the public view. Native ping/pong, idle checks, slow-reader limits and close code 1001 support cleanup and restart. See [implementation notes](docs/phase3.md).

Choose a modular Node application with one HTTP listener and one durable MongoDB replica set. A ball is a permanent fact. Scorecards and ranks are projections that can be rebuilt. An outbox is a record of pending work saved in the same transaction as the fact. It makes a crash between saving and publishing recoverable.

## Decisions

|Choice|Benefit|Cost and alternative|
|---|---|---|
|React, Vite, Router, Tailwind|Fast development, static bundle and reusable responsive controls|Client startup cost. SSR via Next adds a second rendering model with little benefit for a live room|
|Recharts, Lucide, Framer Motion|Focused chart, icon and motion primitives|Lazy load charts, use CSS for common transitions to limit bundle|
|Express and ws|One origin and ordinary browser sockets with exact frames|Manual replay and heartbeats. Socket.IO adds incompatible framing. Fastify could replace Express|
|Mongoose and MongoDB replica set|Flexible player lines, compound constraints and transactions|Replica set setup and contention on match head. PostgreSQL offers stronger relational constraints|
|Mongo-backed pending jobs|Small operational footprint and atomic enqueue|Polling overhead. Move high volume work to durable streams or managed queues|
|Redis pub/sub for G1|One publication per instance, low delay|Ephemeral delivery. Recover from MongoDB. Durable stream consumers need independent offsets per gateway|
|Gemini adapter|Structured generation, swappable provider|Quota, privacy and latency. A tested local or hosted equivalent can implement the same schemas|

## 1. Complete system

~~~mermaid
flowchart LR
  U[React client] --> E[HTTPS and WSS ingress]
  E --> A[Express routes]
  E --> W[ws rooms]
  A --> S[Auth and match services]
  S --> D[(MongoDB)]
  T[Simulator] --> D
  D --> J[Outbox and AI workers]
  J --> L[LLM]
  S --> L
  J --> B[Local bus or Redis]
  B --> W
  W --> U
~~~

## 2. Frontend and backend

~~~mermaid
sequenceDiagram
  participant UI
  participant API
  participant WS
  UI->>API: GET matches
  API-->>UI: Atomic snapshot at H
  UI->>WS: Upgrade demo since H
  WS-->>UI: Ordered balls and enrichment
  UI->>API: Bearer POST pick or chat
  API-->>UI: Accepted or explicit error
  WS-->>UI: Public changes
~~~

## 3. Database interaction

~~~mermaid
flowchart TD
  Tick --> Tx[Majority transaction]
  Tx --> Head[Match and MatchCycle]
  Tx --> Score[Innings]
  Tx --> Log[Ball]
  Tx --> Jobs[Pending jobs]
  Log --> Replay
  Jobs --> Settlement
  Settlement --> Picks[Prediction and Leaderboard]
  Jobs --> Commentary
~~~

See [schemas](DATABASE_DESIGN.md). One monotonic head per match survives all cycles. A score snapshot must have the same read timestamp as its head.

## 4. Authentication

~~~mermaid
sequenceDiagram
  participant Fan
  participant API
  participant DB
  Fan->>API: Signup
  API->>DB: Insert unique fan with password hash
  DB-->>API: Safe user fields
  API-->>Fan: User and signed JWT
  Fan->>API: Login
  API->>DB: Fetch account and compare hash in service
  API-->>Fan: New JWT on success
  Fan->>API: Bearer request
  API->>DB: Verify active role after token validation
  API-->>Fan: Result or 401 or 403
~~~

## 5. Simulator lifecycle

~~~mermaid
flowchart LR
  Due --> Claim{Current owner and due?}
  Claim -->|No| Wait
  Claim -->|Yes| Reduce[Score next attempt]
  Reduce --> End{End innings?}
  End -->|Yes| Advance[Next innings or cycle]
  End -->|No| Save
  Advance --> Save[Commit ball and state]
  Save --> Notify
  Notify --> Wait[Next due time]
  Wait --> Due
~~~

Only one scheduler owns demo. Use a renewable database lease with increasing epoch and server-time expiry. Each tick writes the same document conditioned on its epoch and due time. A paused former owner cannot commit over a new owner. See [scoring and locking](IMPLEMENTATION_PLAN.md).

## 6. Broadcast pipeline

~~~mermaid
flowchart LR
  Commit --> Fast[Notify after commit]
  Commit --> Retry[MongoDB gap recovery]
  Fast --> Bus
  Retry --> Bus
  Bus --> Room[Match dispatcher]
  Room --> Gate[Per-socket sequence gate]
  Gate --> Client
~~~

## 7. Reconnect and replay

~~~mermaid
sequenceDiagram
  participant C as Client
  participant G as Gateway
  participant M as MongoDB
  C->>G: since S
  G->>G: Attach buffer first
  G->>M: Read committed head H
  G->>M: Scan S less than seq through H
  M-->>G: Sorted pages
  G-->>C: Contiguous history
  G->>G: Drop overlap and drain queued successors
  G-->>C: Ordered live stream
~~~

[Protocol](WEBSOCKET_DESIGN.md) defines the atomic handoff and repair of silent loss.

## 8. Prediction settlement

~~~mermaid
flowchart TD
  Pick --> Gate{Write open window}
  Gate -->|Conflict| Reject
  Gate -->|Success| Unique[Unique pending pick]
  First[First attempt] --> Lock[Move same window]
  Lock --> Close[Over closes]
  Close --> Sum[Sum including extras]
  Sum --> Once[Pending to settled and increment rank atomically]
  Unique --> Once
  Once --> Board[Publish versioned leaderboard]
~~~

## 9. Commentary

~~~mermaid
flowchart LR
  Ball --> Job --> Facts --> Model
  Model --> Check{Grounded?}
  Check -->|Yes| Store
  Check -->|No or timeout| Fallback --> Store
  Store --> Update[Same sequence update]
~~~

Q&A uses the same fact checks after deterministic queries. See [AI boundaries](AI_ARCHITECTURE.md).

## 10. Chat moderation

~~~mermaid
flowchart LR
  POST --> Validate --> Limit{Within quota?}
  Limit -->|No| Throttle[429]
  Limit -->|Yes| AI{Moderation}
  AI -->|Block| Deny[422]
  AI -->|Unavailable| Hold[503]
  AI -->|Allow| Save[Persist approved text]
  Save --> Room
~~~

## 11. Redis scaling

~~~mermaid
flowchart TD
  Owner[Single fenced simulator] --> DB[(MongoDB)]
  DB --> Publisher
  Publisher --> R[(Redis)]
  R --> A[Gateway A]
  R --> B[Gateway B]
  A --> FansA
  B --> FansB
  A --> DB
  B --> DB
~~~

Use separate publisher and subscriber connections, environment and match scoped channels and a shared limiter. Both nodes subscribe including the publisher. Do not double-send locally. Read from durable history on subscription recovery. [Redis delivery semantics](https://redis.io/docs/latest/develop/pubsub/) require independent gap repair.

## 12. Production deployment

~~~mermaid
flowchart LR
  Git[Reviewed GitHub revision] --> CI[Build and tests]
  CI --> Release[Approved release]
  Release --> Node[Persistent Render service]
  Browser --> TLS[Public TLS origin]
  TLS --> Node
  Node --> Static[Vite assets]
  Node --> Atlas[(Atlas)]
  Node --> Provider[Gemini]
  Node -. G1 .-> KV[(Redis compatible service)]
~~~

## Capacity and failure order

At 2.5 seconds per delivery a single room sends 20 ball frames/s averaged over 50 fans, in bursts of 50. At 100,000 this becomes 40,000/s and a burst of 100,000. At an assumed 1 KB per frame that is about 40 MB/s before TLS, commentary, replay or chat. One chat message per second to everyone adds 100,000 sends/s. These are estimates only.

Likely first limits are socket memory, file descriptors, event-loop delay and outbound bandwidth. An unrestricted global chat can dominate even earlier. Benchmark per-node memory and drain time before picking replica counts. Split stateless gateways behind upgrade-aware load balancing, serialize once per room, isolate slow sockets and partition chat rooms with explicit product approval. Cache rank snapshots and recent immutable ranges by sequence. Keep authorizations and prediction gates authoritative. Batch rank pushes, partition prediction writes by over if hot, and retain an atomic close barrier.

Use randomized retries, staged admission and shared replay pages to absorb reconnect storms. Index range reads and scale read projections with explicit freshness checks. Separate AI concurrency budgets from socket workers. Monitor lag, queue age, retries, RSS, outbound bytes, DB contention and percentile latency. Rehearse gateway loss, Redis outage and primary election at increasing loads. No 100,000-user capacity claim.

## Phase 4 implementation decision

This section takes precedence over the planned materialized leaderboard. One shared React layout owns the match subscription while navigating home, arena, analysis, standings, profile and scorecard. Auth routes release it. Keep the active bearer in memory with the browser restore mechanism below. Only public match history goes to IndexedDB.

1. Snapshot or committed ball supplies the open innings and over. During play the next over stays open throughout the preceding over. A fresh innings offers its first over until the first attempt, often only one simulator tick.
2. The API pins the current cycle, queues local admission by match and writes Match.gateVersion in a MongoDB transaction. A competing tick writes the same document. MongoDB retries a conflict with a fresh snapshot, so the losing admission rechecks the committed attempt and cycle. The queue reduces contention. It cannot authorize a pick.
3. At over or innings end, the simulator sums persisted Ball.total including its own new row. It settles pending predictions and voids unstarted picks within the same transaction as scoring. Rollback removes all these effects. After commit the hub sends the delivery immediately and calculates rankings separately.
4. Each board is a full projection with its own cycle and version. The client discards older snapshots and fetches the latest board at socket sync and cycle change. A missed board needs no replay. Personal history refreshes on submission, sync, cycle and ranking version change.

This keeps one authoritative points ledger and removes the crash window between settlement and updating a second collection. Grouping and sending every rank is practical for this local evaluation. Large rooms would need paginated standings, a top slice plus self rank, bounded admission queues, shared throttling and a measured scaling test.

## Phase 4 review corrections

Layout owns one header and footer across routes. LiveLayout remains scoped to match consumers. AuthProvider restores the original bearer through a separate browser endpoint on boot. The private React session is recreated after verifying the token and account. A fresh token is never minted during restoration.

## Phase 5 fan chat

The REST route verifies a fan or admin, validates input, checks the rolling limit and awaits a structured moderation decision outside any transaction. On allow, increment the separate ChatHead and insert Chat in one majority transaction. After commit publish to synced members of the match room. A crash after commit can delay visibility until a gap or reconnect triggers history recovery. No durable outbox or cross-node pub/sub in this phase.

## Phase 6 local review

Committed balls feed an independent 3-second scan for demo. The worker leases up to 32 oldest eligible jobs within the latest 96 deliveries and publishes type commentary with matchId and line only after persistence. Ball replay cursors never advance on these events. Reconnect fetches current-cycle lines. Ask reads an innings snapshot and supplies computed facts to Gemini. See [capacity](docs/phase6.md).

## Gemma review

Gemma plain JSON transport is limited to commentary probes. Production settings still select Gemini. Production commentary retains its persisted 200/day limit.

## Phase 7 verification

Each process emits locally before publishing a typed Redis envelope. A random process ID suppresses echoes. The MongoDB sequence cursor repairs missing balls. Chat and commentary use their history APIs on reconnect. Redis is transient. Run one commentary worker per match. [Evidence and limits](docs/phase7.md)

## Production Cloudflare Architecture (Phases 9–12.3)

Production runs on **Cloudflare Free (\$0/month)** at `https://krikbuzz-live.me` (with `workers.dev` preserved), serving the unchanged React/Vite SPA (`client/dist`) and backend from one origin:

~~~mermaid
flowchart LR
  U[React SPA / Browser] --> E[Cloudflare Edge HTTPS/WSS]
  E -->|Static assets, free| A[Workers Static Assets]
  E -->|/api/health| W[Worker liveness]
  E -->|/api/* and /ws| DO[Single SQLite Durable Object: MatchRoom demo]
  DO --> SQL[(Embedded SQLite: meta, balls, users, predictions, chat)]
  DO --> AL[Recurring Alarm: 2700 ms, self-healing]
  DO --> MEM[In-Memory Caches: lastBallsCache, pendingCommentary, lbCache, rate limits]
  DO --> AI[Gemini 3.5 Flash-Lite: moderation, commentary, Ask AI]
~~~

### Key Production Design Decisions
- **Two-write-per-delivery simulator:** normal ticks execute `1 INSERT INTO balls` (PK `seq` only, zero secondary indexes) + `1 setAlarm()`. `meta` is written only on innings/cycle transitions, AI budget increments, or durable write-budget checkpoints (every 200 writes).
- **O(1) read optimization (Phase 12.1):** `runCommentaryBatch()` uses an in-memory bounded queue (`≤ 96` entries, cold-rebuilt via `WHERE seq > head - 96`) and exact PK lookups (`WHERE seq IN (...)`). `/commentary`, `/ask`, and over settlement use `seq >= startSeq` / `seq >= overLower` PK bounds.
- **Write-budget guard & self-healing (Phases 12.2–12.3):** `reconstructWriteBudgetFloor(metaRow)` loads durable `meta.write_budget_day` / `write_budget_used`; above `82,000` writes/UTC day, non-essential AI commentary DB writes pause automatically while live balls, alarms, predictions, and chat continue. Failed `setAlarm()` calls set `alarmNeedsRecovery = true` so the next incoming request re-arms the alarm cleanly after quota reset.
- **Graceful outage UX:** `Auth.jsx` never blocks public routes when `/api/auth/restore` fails (guest fallback, bounded retries `5 s → 10 s → 20 s`), and `useMatch.js` caps reconnects (`MAX_RETRIES = 6`) while displaying the last verified IndexedDB public scorecard with `Offline` status.
