import { DurableObject } from "cloudflare:workers";

const TICK_MS = 2500;
const MIN_GAP_GUARD_MS = TICK_MS - 250;
const REPLAY_LIMIT = 500;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/" && request.method === "GET") {
      return Response.json({
        ok: true,
        service: "krikbuzz-live-cf-poc",
        tickMs: TICK_MS,
        writeDesign: "2-write-per-delivery (1 INSERT events + 1 setAlarm)",
        routes: [
          "GET  /poc/status",
          "POST /poc/start",
          "POST /poc/stop",
          "GET  /poc/events?since=0",
          "GET  /ws?since=0"
        ]
      });
    }

    const stub = env.MATCH_ROOM.get(env.MATCH_ROOM.idFromName("demo"));
    return stub.fetch(request);
  }
};

export class MatchRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.running = false;
    this.head = 0;
    this.tickCount = 0;
    this.lastAlarmAt = null;
    this.lastAlarmGapMs = null;
    this.maxAlarmGapMs = 0;
    this.recentGaps = [];
    this.trackedSqlRowsRead = 0;
    this.trackedSqlRowsWritten = 0;
    this.trackedAlarmSets = 0;
    this.sqliteBusyErrors = 0;

    this.ctx.blockConcurrencyWhile(async () => {
      this.initSchemaAndReconstruct();
    });
  }

  initSchemaAndReconstruct() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        running INTEGER NOT NULL DEFAULT 0
      )
    `);
    this.sql.exec(`INSERT OR IGNORE INTO meta (id, running) VALUES (1, 0)`);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY,
        created_at INTEGER NOT NULL,
        payload TEXT NOT NULL
      )
    `);

    const metaRow = this.sql.exec("SELECT running FROM meta WHERE id = 1").toArray()[0];
    this.running = metaRow?.running === 1;

    // Reconstruct monotonic match state directly from durable events table (no state table writes per tick)
    const agg = this.sql
      .exec("SELECT COUNT(*) AS cnt, MAX(seq) AS max_seq, MAX(created_at) AS max_ts FROM events")
      .toArray()[0];
    this.head = Number(agg?.max_seq || 0);
    this.tickCount = Number(agg?.cnt || 0);
    this.lastAlarmAt = agg?.max_ts ? Number(agg.max_ts) : null;
  }

  execTracked(query, params = []) {
    const cursor = this.sql.exec(query, ...params);
    const rows = cursor.toArray();
    const r = cursor.rowsRead || 0;
    const w = cursor.rowsWritten || 0;
    this.trackedSqlRowsRead += r;
    this.trackedSqlRowsWritten += w;
    return { rows, rowsRead: r, rowsWritten: w };
  }

  getEventsSince(since, limit = REPLAY_LIMIT) {
    const res = this.execTracked(
      "SELECT seq, created_at, payload FROM events WHERE seq > ? ORDER BY seq ASC LIMIT ?",
      [since, limit]
    );
    return res.rows.map((r) => ({
      seq: r.seq,
      createdAt: r.created_at,
      payload: JSON.parse(r.payload)
    }));
  }

  broadcast(message) {
    const raw = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(raw);
      } catch {
        // Closed socket; runtime removes it
      }
    }
  }

  isAuthorizedAdmin(request) {
    const expected = this.env.POC_ADMIN_TOKEN;
    if (!expected) return false;
    const auth = request.headers.get("Authorization") || "";
    const prefix = "Bearer ";
    if (!auth.startsWith(prefix)) return false;
    const provided = auth.slice(prefix.length);
    if (provided.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) {
      diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    }
    return diff === 0;
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/poc/status" && request.method === "GET") {
      const alarmAt = await this.ctx.storage.getAlarm();
      return Response.json({
        ok: true,
        tickMs: TICK_MS,
        head: this.head,
        tickCount: this.tickCount,
        running: this.running,
        nextAlarmAt: alarmAt,
        lastAlarmAt: this.lastAlarmAt,
        lastAlarmGapMs: this.lastAlarmGapMs,
        maxAlarmGapMs: this.maxAlarmGapMs,
        recentGaps: this.recentGaps,
        connectedClients: this.ctx.getWebSockets().length,
        sqliteDatabaseSizeBytes: this.sql.databaseSize,
        trackedSqlRowsRead: this.trackedSqlRowsRead,
        trackedSqlRowsWritten: this.trackedSqlRowsWritten,
        trackedAlarmSets: this.trackedAlarmSets,
        totalWritesIncludingAlarms: this.trackedSqlRowsWritten + this.trackedAlarmSets,
        sqliteBusyErrors: this.sqliteBusyErrors
      });
    }

    if (url.pathname === "/poc/start" && request.method === "POST") {
      if (!this.isAuthorizedAdmin(request)) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      const now = Date.now();
      this.execTracked("UPDATE meta SET running = 1 WHERE id = 1");
      this.running = true;
      const existing = await this.ctx.storage.getAlarm();
      if (!existing) {
        await this.ctx.storage.setAlarm(now + TICK_MS);
        this.trackedAlarmSets += 1;
      }
      return Response.json({
        ok: true,
        running: true,
        tickMs: TICK_MS,
        head: this.head,
        nextAlarmAt: await this.ctx.storage.getAlarm()
      });
    }

    if (url.pathname === "/poc/stop" && request.method === "POST") {
      if (!this.isAuthorizedAdmin(request)) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      this.execTracked("UPDATE meta SET running = 0 WHERE id = 1");
      this.running = false;
      await this.ctx.storage.deleteAlarm();
      return Response.json({ ok: true, running: false, head: this.head });
    }

    if (url.pathname === "/poc/events" && request.method === "GET") {
      const since = Math.max(0, Number.parseInt(url.searchParams.get("since") || "0", 10) || 0);
      const events = this.getEventsSince(since);
      return Response.json({ ok: true, since, count: events.length, events });
    }

    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 426 });
      }
      const since = Math.max(0, Number.parseInt(url.searchParams.get("since") || "0", 10) || 0);
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      this.ctx.acceptWebSocket(server);
      const events = this.getEventsSince(since);

      server.send(
        JSON.stringify({
          type: "hello",
          head: this.head,
          since,
          replayCount: events.length
        })
      );
      for (const evt of events) {
        server.send(JSON.stringify({ type: "replay", ...evt }));
      }
      server.send(
        JSON.stringify({
          type: "replay_complete",
          head: this.head
        })
      );

      return new Response(null, { status: 101, webSocket: client });
    }

    return Response.json({ ok: false, error: "Not found" }, { status: 404 });
  }

  async alarm() {
    const now = Date.now();
    let outcome;
    try {
      outcome = this.ctx.storage.transactionSync(() => {
        if (!this.running) {
          return { skip: true, stop: true };
        }
        // Re-check durable head inside transaction for safety
        const latest = this.sql.exec("SELECT MAX(seq) AS max_seq, MAX(created_at) AS max_ts FROM events").toArray()[0];
        const dbHead = Number(latest?.max_seq || 0);
        const dbLastTs = latest?.max_ts ? Number(latest.max_ts) : null;
        this.trackedSqlRowsRead += 1;

        if (dbLastTs !== null && now - dbLastTs < MIN_GAP_GUARD_MS) {
          return { skip: true, stop: false, rescheduleAt: dbLastTs + TICK_MS };
        }

        const nextSeq = dbHead + 1;
        const gapMs = dbLastTs !== null ? now - dbLastTs : null;
        const payload = {
          over: `${Math.floor((nextSeq - 1) / 6)}.${((nextSeq - 1) % 6) + 1}`,
          runs: nextSeq % 7 === 0 ? 0 : nextSeq % 5 === 0 ? 4 : nextSeq % 11 === 0 ? 6 : 1,
          wicket: nextSeq % 17 === 0
        };

        // Write #1 of 2: single INSERT into events (no state table UPDATE)
        this.execTracked(
          "INSERT INTO events (seq, created_at, payload) VALUES (?, ?, ?)",
          [nextSeq, now, JSON.stringify(payload)]
        );

        this.head = nextSeq;
        this.tickCount += 1;
        this.lastAlarmAt = now;
        this.lastAlarmGapMs = gapMs;
        if (gapMs !== null) {
          this.recentGaps.push({ seq: nextSeq, gapMs, ts: now, clients: this.ctx.getWebSockets().length });
          if (this.recentGaps.length > 500) this.recentGaps.shift();
          if (gapMs > this.maxAlarmGapMs) this.maxAlarmGapMs = gapMs;
        }

        return { skip: false, nextSeq, gapMs, payload };
      });
    } catch (err) {
      if (String(err?.message || err).includes("SQLITE_BUSY")) {
        this.sqliteBusyErrors += 1;
      }
      throw err;
    }

    if (outcome.skip) {
      if (!outcome.stop && outcome.rescheduleAt) {
        await this.ctx.storage.setAlarm(Math.max(Date.now() + 100, outcome.rescheduleAt));
        this.trackedAlarmSets += 1;
      }
      return;
    }

    // Write #2 of 2: schedule next alarm immediately after DB commit (before WS fan-out)
    const nextAt = Math.max(Date.now() + 100, now + TICK_MS);
    await this.ctx.storage.setAlarm(nextAt);
    this.trackedAlarmSets += 1;

    const wsList = this.ctx.getWebSockets();
    console.log(`ALARM seq=${outcome.nextSeq} gapMs=${outcome.gapMs} clients=${wsList.length} ts=${now}`);
    this.broadcast({
      type: "delivery",
      seq: outcome.nextSeq,
      createdAt: now,
      gapMs: outcome.gapMs,
      clients: wsList.length,
      payload: outcome.payload
    });
  }

  async webSocketMessage(ws, message) {
    if (message === "ping") {
      ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
    }
  }

  async webSocketClose(ws, code, reason) {
    try {
      const safeCode = code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 ? code : 1000;
      ws.close(safeCode, reason || "");
    } catch {
      // Already closed
    }
  }

  async webSocketError(ws) {
    try {
      ws.close(1011, "WebSocket error");
    } catch {
      // Already closed
    }
  }
}
