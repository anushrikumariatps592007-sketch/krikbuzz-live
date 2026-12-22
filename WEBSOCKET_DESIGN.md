# Native WebSocket protocol and recovery

Browser WebSocket ↔ Node ws on the same public listener. GET /ws?matchId=<id>&since=<seq> over WSS. A connection subscribes to one validated match. Public read-only fan-out, all mutations over authenticated HTTP. No bearer in URLs. See [HTTP contract](API_CONTRACT.md).

## Phase 3 implementation

In this phase only ball and live sync frames are active. The remaining frame types below describe future work. Direct live deliveries add an optional card containing the public innings projection. Replay and notification repair use the canonical BallView. The client uses one REST snapshot after replay or a transition to reconcile statistics. These are the implementation choices where the original plan provided options.

- ws attaches to the same Node HTTP server in noServer mode. The Vite proxy forwards /ws to loopback and preserves the browser origin. There is no alternate API prefix.
- The room is registered before the definitive head read. Each OrderedFeed tracks next, target and a map of frames. The target can grow while the indexed page is in flight. Only one drain runs per socket. Post-commit notifications and 400 ms room repairs share this path.
- The first sync marker follows the contiguous backlog. Subsequent idle markers and native pings run every 10 seconds. A missing pong by the next check terminates the connection. Browser health checks run every two seconds, with a 30-second silence threshold and a nine-second stale-score threshold once live.
- A reconnect waits randomly between half and all of an exponentially increasing ceiling, initially 500 ms and capped at 30 seconds. Ten stable seconds reset the attempt count. After repeated failures, a REST recovery checks for stale saved state before retry. Hidden tabs rely on watchdog and network events when execution resumes.
- An unexpected persistent history gap closes the stream for repair rather than moving the cursor past it. A hard buffer limit closes the connection with 1013. A shutdown requests 1001, then terminates sockets that remain after 1.5 seconds.
- Only the local pub/sub interface is implemented. There is no Redis dependency or separate outbox in this phase. The database is the authoritative history. See [evidence](docs/phase3.md).

## Frame catalogue and future extensions

Only type "ball" and integer seq on deliveries are fixed by the supplied frame specification. Validate discriminated schemas at publication and reception. Use matchId on every data frame, cycle and innings on scoped updates. Allow additional safe fields. Ignore unknown types without advancing cursor. A malformed delivery triggers repair.

|type|Payload beyond matchId|Semantics and deduplication|
|---|---|---|
|ball|Every BallView field including seq and post-ball score|Only event that advances delivery cursor. Same shape for history and live|
|commentary|seq, text, source, revision|Upsert by match and seq when revision increases. Hold until corresponding ball exists|
|leaderboard|cycle, version, leaderboard array|Replace only newer version in current cycle|
|chat|message containing id, name, text, createdAt, cycle|Merge by message ID, sort by time then ID|
|summary|cycle, innings, seq, lines[3], source, revision|Separate terminal update keyed by innings|
|sync|head, phase replay or live|Progress indicator only, never skip to advertised head|
|error|code, retryable|No stack or user data|

Example minimum required delivery is {"type":"ball","seq":1}. Commentary at seq 1 may arrive after ball 2. Render it beside ball 1. Never discard it just because the ball cursor already advanced. After reconnect refresh side panels from bounded snapshot and leaderboard, merging by IDs and versions. On innings/cycle transitions fetch an updated scorecard, apply only with compatible head, hold newer events until aligned. Normal deliveries carry enough facts for a local projection. Validate against periodic authoritative snapshots.

## Session lifecycle

1. A new spectator obtains a consistent MatchView at H including score and recent deliveries, then connects since H. This avoids downloading weeks of history. Explicit since=0 still replays every delivery. Returning clients restore one versioned IndexedDB transaction containing match ID, applied sequence and corresponding public state. If missing or corrupt, refresh snapshot. Keep a memory cursor while active. Never store an ahead cursor separately from state.
2. Server validates request, rate and capacity. Maintain match → set of sessions and one ordered writer per session. Ensure Redis channel subscription is acknowledged before reading replay fence. On disconnect cancel DB cursor, timers and queue, remove membership. Ignore stale callbacks from earlier client connection generations.
3. Ping and require pong at the interval above. Browser automatically responds. The sync frame reports progress and liveness. Show connecting, live, reconnecting or offline plus last update.
4. Pause offline and resume with jitter. Use 1001 on shutdown, 1008 on policy violation, 1009 for oversized inbound frames, 1013 on overload and 1011 for an interrupted replay.

## Replay fence and handoff

~~~text
S = validated last applied sequence
Register session in buffering mode before the high-water read.
Set next = S + 1. Capture majority-committed primary head H.
For each indexed page of up to 250 balls in (S,H], sorted by seq:
  Require row.seq == next. Enqueue on the single ordered writer.
  Increment next only on successful enqueue. Respect send backpressure.
During all awaits, live arrivals enter ordered map keyed by seq.
Discard any seq below next, coalesce duplicates, retain future entries.
After history, remove overlap through H. Drain consecutive entries from next.
If a later entry exposes a gap, fetch the missing range and continue buffering.
When empty, switch to live within the same synchronous dispatcher turn.
Use the same contiguous gate in live mode. Never bypass the writer.
~~~

Do not await between the empty check and mode change. If DB history is unexpectedly incomplete stop at the gap, retry primary reads briefly, alert and close for repair. The cursor on the server tracks queued writes, the reconnect cursor on the browser tracks applied state. On client receipt serialize updates, ignore seq below expected, apply expected once, buffer higher values and request missing history. Keep the socket buffered during HTTP repair. If repair fails reopen from last confirmed state.

**Example.** Client processed 40. Register, then 41 arrives before the head read. H=42. During the scan notifications 42, 44 and 43 arrive. Replay 41 and 42, remove overlapping notifications, emit 43 then 44 and switch. If 44 alone is lost, a shared per-room primary head check every 400 ms detects even a missing final notification. Fetch missing committed rows once per room and route through the same gate. Compare actual repair latency with the one-second target.

## Reliability and load

- Persist first. Fast post-commit publication and retryable outbox can overlap. Deduplicate before sending. Redis outages trigger database tail repair and stale side-panel refresh. The guarantee sought is one ordered application per delivery. Transport retries can repeat data across sessions.
- Serialize frames once per room. Start with a 512 KiB soft send threshold, pause history reads there. At 2 MiB queued, 1,000 pending live frames or 10 seconds stalled, shed a slow connection with 1013. Recover from its applied sequence. Never drop a ball and silently mark the client current.
- For very old cursors use streaming indexed reads, avoid full arrays and size proxy timeouts for catch-up. Bound concurrent replays per principal with fair scheduling. Do not impose an arbitrary history cap. New spectators use snapshots. Measure replay speed above generation rate.
- Monitor active sockets per room, event-loop lag, writer queue bytes, holes, repairs, closure codes and commit-to-receive maximum. Test raw frames before UI dedup as specified in [T5–T6](TESTING_PLAN.md).

## Phase 5 fan chat

Chat frames contain type chat, matchId and message {number,name,text,at}. They never carry seq. Listen before loading history. Buffer arrivals until history resolves, drop overlaps, drain consecutive chat numbers and repair gaps from the exclusive REST cursor. Reconnect triggers a fresh history read. The visible list retains up to 300 recent messages. Losing the page starts a new latest-100 read.
