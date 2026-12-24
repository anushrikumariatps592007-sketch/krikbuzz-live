# MongoDB design | Durable facts and read models

Use Mongoose strict schemas and [replica-set transactions](https://www.mongodb.com/docs/manual/core/transactions/) with primary snapshot reads, majority writes and driver-supported retries. Create collections and verify unique indexes before accepting traffic. Database constraints resolve races even if two requests pass application validation.

## Dictionary conventions

Every collection has a required unique _id (generated ObjectId except Match's supplied slug), createdAt and updatedAt (UTC Date, default now). S = trimmed string, N = safe nonnegative integer, D = UTC Date, O = ObjectId, B = boolean. All fields required without defaults unless marked ? (nullable, default null) or =default. Brackets mean typed arrays. M expands to matchId:S referencing Match._id. C expands to M plus cycle:N referencing MatchCycle by matchId and cycle. I adds innings:N to C. U means unique compound index, Q query index in listed order, minus descending. Examples show logical records with symbolic IDs, generated fields and defaults omitted. Examples are independent.

### User

email:S lowercase normalized, name:S 1–60, passwordHash:S bcrypt encoded, role:S=fan (fan/admin), active:B=true, tokenVersion:N=0. Never expose hash. U(email). Reject malformed emails and user-supplied roles.

> {_id:u1, email:"fan@example.test", name:"Mira", passwordHash:"<redacted bcrypt hash>"}

### Match

_id:S slug, teams:[Team] exactly two, cycle:N=1, innings:N=1, head:N=0, open:?{innings:N,over:N}, gateVersion:N=0, dueAt:D=now, leaseOwner:?S, leaseUntil:?D, epoch:N=0, lastBallAt:?D. Team = {id:S,name:S,players:[{id:S,name:S}]} with 11 distinct players, stable during cycle. U(_id), Q(dueAt). Open null means no eligible window. Only demo scheduler active.

> {_id:"demo",teams:[NorthXI,SouthXI],head:41,cycle:1,innings:1,open:{innings:1,over:8}}

### MatchCycle

C, seed:S, roster:[Team], firstBat:S team ID, oversLimit:N=20, startSeq:N, endSeq:?N, status:S=live (live/complete), result:?{winner:?S,margin:N,unit:S}, rankVersion:N=0. U(M,cycle), U(M) partial where live, Q(M,-startSeq). Require positive cycle, end at or after start and complete result for closed cycles. Null winner only for tie. If a unique partial index prevents a same-transaction replacement on the target server, use the Match pointer as sole active selector and omit that partial index before launch.

> {matchId:"demo",cycle:1,seed:"s1",roster:[NorthXI,SouthXI],firstBat:"N",startSeq:1}

### Innings

I, batting:S, bowling:S, striker:?S, nonStriker:?S, nextIndex:N=2, bowler:S, runs:N=0, wickets:N=0, legal:N=0, extras:N=0, overRuns:N=0, freeHit:B=false, target:?N, closed:B=false, batters:[Bat]=[], bowlers:[Bowl]=[]. Bat = {id:S,runs:N=0,faced:N=0,fours:N=0,sixes:N=0,out:B=false}. Bowl = {id:S,legal:N=0,conceded:N=0,wickets:N=0}. U(I). Distinct opponents and active pair, IDs from roster, at most 11 lines per side. Innings 1 or 2, wickets ≤10, legal ≤6 × limit. Target positive only in chase. Derive rates.

> {matchId:"demo",cycle:1,innings:1,batting:"N",bowling:"S",striker:"N1",nonStriker:"N2",bowler:"S7"}

### Ball

I, seq:N, over:N, striker:S, nonStriker:S, bowler:S, bat:N, extraType:S=none (none/wide/noBall), extras:N=0, total:N, legal:B, dismissal:?S (caught/bowled), score:{runs:N,wickets:N,legal:N}, at:D=now, endsInnings:B=false, endsCycle:B=false. U(M,seq), Q(I,over,seq). Positive seq and one-based over. Require total = bat + extras, legal iff none, no wide bat runs and no illegal dismissal. Append-only. Repeated over labels on extras are valid.

> {matchId:"demo",cycle:1,innings:1,seq:1,over:1,striker:"N1",nonStriker:"N2",bowler:"S7",bat:0,extraType:"wide",extras:1,total:1,legal:false,score:{runs:1,wickets:0,legal:0}}

### Prediction

I, over:N, userId:O→User, bucket:S enum "0-5","6-10","11+", state:S=pending (pending/settled/void), actual:?N, points:?N, settledAt:?D. U(I,over,userId), Q(I,over,state,_id). Only configured overs, immutable pick. Settled points in 0,3,10 with timestamp and actual total. Void excludes award.

> {matchId:"demo",cycle:1,innings:1,over:2,userId:u1,bucket:"6-10"}

### Leaderboard

C, userId:O→User, points:N=0, settledCount:N=0. U(C,userId), Q(C,-points,userId). Validate points ≤10 × settledCount. Resolve public display names in a single batched projection. Rebuild by summing settled Prediction rows.

> {matchId:"demo",cycle:1,userId:u1,points:13,settledCount:2}

### ChatMessage

C, userId:O→User, name:S, text:S 1–300, moderation:S=allow, policyVersion:S. Q(M,-createdAt,-_id) for newest 50 and stable cursor. Store only approved plain text and server display name. Same text can recur. Unique _id deduplicates delivery. Preserve match history across cycles with badges.

> {matchId:"demo",cycle:1,userId:u1,name:"Mira",text:"Great catch!",policyVersion:"v1"}

### Commentary

I, seq:N→Ball within M, kind:S=ball (ball/summary), source:S (ai/fallback), lines:[S], model:?S, revision:N=1, promptVersion:S. U(M,seq,kind), Q(I,kind,seq). Require one line for a delivery or three for summary at terminal seq. Require model on AI output. Replace fallback only with validated newer revision.

> {matchId:"demo",cycle:1,innings:1,seq:1,source:"fallback",lines:["Wide. One extra."],promptVersion:"v1"}

### PushSubscription (bonus)

userId:O→User, M, endpointHash:S, endpointEncrypted:S, p256dhEncrypted:S, authEncrypted:S, expiresAt:?D, enabled:B=true, lastSentSeq:N=0. U(userId,M,endpointHash), Q(M,enabled), TTL(expiresAt) at expiry. Reject expired endpoints and unknown push origins. Disable existing owner on device reassignment. Validate key encoding before encryption.

> {userId:u1,matchId:"demo",endpointHash:"digest-A",endpointEncrypted:"sealed-A",p256dhEncrypted:"sealed-B",authEncrypted:"sealed-C"}

### Supporting records

Job holds key:S unique, kind:S, ref:S, dueAt:D=now, attempts:N=0, leaseUntil:?D, owner:?S, state:S=ready, finishedAt:?D. Q(state,dueAt), Q(state,leaseUntil), TTL on finishedAt after 24 hours. Keys include kind, match and seq or cycle/innings/over. Lease atomically, reclaim expired work, bound retries, audit dead letters and retry safely. Publish, commentary, summary and settlement have independent keys. Push includes subscription ID. A RateWindow document per scoped principal holds at most the allowed timestamps plus expiresAt with TTL. Atomically prune and append with database time. TTL is cleanup only.

## Relationships

~~~mermaid
erDiagram
  Match ||--o{ MatchCycle : loops
  MatchCycle ||--|{ Innings : contains
  Innings ||--o{ Ball : records
  Ball ||--o{ Commentary : anchors
  Innings ||--o{ Prediction : targets
  User ||--o{ Prediction : submits
  User ||--o{ Leaderboard : earns
  MatchCycle ||--o{ Leaderboard : scopes
  MatchCycle ||--o{ ChatMessage : groups
  User ||--o{ ChatMessage : sends
  User ||--o{ PushSubscription : owns
  Match ||--o{ PushSubscription : alerts
~~~

## Integrity operations

- Atomic compare-and-write of Match, Ball, Innings, cycle and Job makes a rollback leave no sequence hole. Pointer advance and next innings creation happen together. Read the latest committed head after restart. Never derive seq from document count.
- Submission increments gateVersion against the exact open window. The simulator writes that same gate. Only a pending → settled transition and rank increment in one transaction can award points. See [race examples](IMPLEMENTATION_PLAN.md).
- Join enrichment in batches by match and sequence. Keep large histories out of Match. Never expire Ball or Commentary during evaluation. Reconcile heads, legal counts, bat plus extras, leaderboard sums and missing commentary daily. Test restore into an isolated database before promotion.

## Phase 4 storage as shipped

This supersedes the planned Leaderboard collection and MatchCycle.rankVersion. Match.gateVersion is a nonnegative counter defaulting to zero. Increment also creates the field on older documents. No reset, backfill or removal of existing data is needed. Prediction stores matchId, cycle, innings, over, userId, bucket, state and createdAt. Settlement records settledAt and settledSeq. Only settled picks have actual and points. No public endpoint accepts these derived fields.

The unique key is (matchId, cycle, innings, over, userId). Secondary indexes are (matchId, cycle, state) for standings and (matchId, userId, _id descending) for activity. Ball has the over prefix for summing attempts. The pending filter makes repeated settlement a no-op. An entered partial over counts its actual total. A future over that never starts is void and excluded from accuracy.

Group settled rows by fan, sum points, count exact hits and all settled picks including zero scores. Join only display names, sort points descending then user ID ascending and assign ordinal ranks. Version is the maximum settledSeq, initially zero. Personal totals span all cycles for this match ID. The latest 100 picks appear in history. Transactions require a MongoDB replica set.

## Phase 4 review corrections

A separate archive read selects the newest earlier cycle containing settled predictions. It uses the same aggregate and tie rules. Pending and void picks never enter the podium. The review added no database migration and no seed users to the development database.

## Phase 5 fan chat

Chat stores matchId, monotonically increasing number, verified userId, display name snapshot, text, requestId and server timestamp at. Unique keys are (matchId, number) and (matchId, userId, requestId). ChatHead holds a per-match counter. ChatQuota is keyed by user ID and stores up to six attempt dates with a one-minute TTL. Only approved text is persisted. History spans cycles of the same match.

## Phase 6 local review

Commentary has unique (matchId, seq), cycle, at, state, attempts, due, lease, fallback, text, model and readyAt. Scan upserts from the last recorded sequence, initially from current cycle start. A UUID fences writes for each 60-second lease. Expired work is reclaimable. Failures delay 15 seconds times attempt, then become unavailable after three attempts. CommentaryBudget counts admissions per UTC day via conditional increment. Historical cycles before activation are excluded.

## Phase 7 verification

Summary uses the persisted innings ID as its unique key. Lines and model record a validated selection. Tries and due implement a 60-second lease with a maximum of three attempts. A conditional write fences late replies. SummaryBudget counts reservations by UTC date, capped at 40. [Evidence and limits](docs/phase7.md)
