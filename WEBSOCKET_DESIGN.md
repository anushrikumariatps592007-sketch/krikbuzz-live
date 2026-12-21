# Native WebSocket protocol and recovery

Browser WebSocket ↔ Node ws on the same public listener. GET /ws?matchId=<id>&since=<seq> over WSS. A connection subscribes to one validated match. Public read-only fan-out, all mutations over authenticated HTTP. No bearer in URLs. See [HTTP contract](API_CONTRACT.md).

## Proposed JSON frames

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
3. Send native ping every 20 seconds, require pong before next interval or terminate. Browser automatically responds. A lightweight application sync frame every 10 seconds shows head and liveness. Client watchdog after 30 seconds of silence reconnects. On tab resume check head. Show connecting, replaying, live, reconnecting or offline plus last update.
4. Retry network failures with full jitter between zero and min(30 seconds, 500 ms × 2^attempt), reset after stable live period. Pause offline and resume with jitter. Close 1000 on intentional navigation, 1001 on shutdown, 1008 on policy violation, 1009 oversized inbound, 1013 overload, 1011 internal error. For opaque browser handshake failures recheck match snapshot and cursor before retry. Never loop on a known invalid ID.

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
