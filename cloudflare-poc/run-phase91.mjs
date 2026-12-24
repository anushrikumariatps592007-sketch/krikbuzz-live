import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8787;
const BASE = `http://127.0.0.1:${PORT}`;
const WS_BASE = `ws://127.0.0.1:${PORT}`;
const PERSIST_DIR = path.join(__dirname, ".wrangler", "state-phase91");
const RESULTS_PATH = path.join(__dirname, "phase91-results.json");

const TICK_MS = 2500;
const MIXED_LOAD_MS = Number(process.env.MIXED_LOAD_MS || 605_000); // >= 10 min default
const CONCURRENT_CLIENTS = 50;
const WS_LOAD_MS = 28_000;
const DISCONNECT_MS = 10_000;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function killTree(proc) {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      proc.kill("SIGTERM");
    }
  } catch {
    // Ignore if already exited
  }
}

function httpJsonOnce(p, method = "GET") {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: "127.0.0.1", port: PORT, path: p, method, agent: false, headers: { Connection: "close" } },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`${method} ${p} failed: ${res.statusCode} ${body}`));
          }
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

async function fetchJson(p, method = "GET") {
  try {
    return await httpJsonOnce(p, method);
  } catch (err) {
    if (err.code === "ECONNRESET" || err.code === "EPIPE") {
      await sleep(250);
      return httpJsonOnce(p, method);
    }
    throw err;
  }
}

async function waitForServer(timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetchJson("/");
      if (res.ok) return;
    } catch {
      // Retry
    }
    await sleep(300);
  }
  throw new Error("wrangler dev did not become ready in time");
}

function startWrangler(stats) {
  const isWin = process.platform === "win32";
  const bin = path.join(__dirname, "node_modules", ".bin", isWin ? "wrangler.cmd" : "wrangler");
  const args = [
    "dev",
    "--local",
    "--port",
    String(PORT),
    "--persist-to",
    PERSIST_DIR,
    "--show-interactive-dev-session=false"
  ];
  const proc = spawn(bin, args, {
    cwd: __dirname,
    shell: isWin,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: path.join(__dirname, ".wrangler", "xdg"),
      WRANGLER_SEND_METRICS: "false"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  const handleChunk = (source, chunk) => {
    const s = chunk.toString();
    for (const line of s.split(/\r?\n/)) {
      if (!line.trim()) continue;
      if (line.includes("SQLITE_BUSY")) {
        stats.sqliteBusyLogLines += 1;
        if (stats.sampleErrorLines.length < 15) stats.sampleErrorLines.push(`[${source}] ${line.trim()}`);
      } else if (line.includes("OTLP") || line.includes("error exporting spans")) {
        stats.otlpLogLines += 1;
        if (stats.sampleErrorLines.length < 15) stats.sampleErrorLines.push(`[${source}] ${line.trim()}`);
      } else if (line.includes("[ERROR]")) {
        stats.otherErrorLines += 1;
        if (stats.sampleErrorLines.length < 15) stats.sampleErrorLines.push(`[${source}] ${line.trim()}`);
      }
      if (line.includes("ALARM ")) {
        const m = line.match(/seq=(\d+)\s+gapMs=(null|\d+)\s+clients=(\d+)\s+ts=(\d+)/);
        if (m) {
          stats.alarms.push({
            seq: Number(m[1]),
            gapMs: m[2] === "null" ? null : Number(m[2]),
            clients: Number(m[3]),
            ts: Number(m[4])
          });
        }
      }
    }
  };
  proc.stdout.on("data", (d) => handleChunk("stdout", d));
  proc.stderr.on("data", (d) => handleChunk("stderr", d));
  return proc;
}

function verifySequence(seqs, startExpected) {
  let missing = 0;
  let duplicates = 0;
  const seen = new Set();
  for (const s of seqs) {
    if (seen.has(s)) duplicates++;
    else seen.add(s);
  }
  const uniq = [...seen].sort((a, b) => a - b);
  if (uniq.length > 0) {
    const expectedStart = startExpected ?? uniq[0];
    if (uniq[0] > expectedStart) missing += uniq[0] - expectedStart;
    for (let i = 1; i < uniq.length; i++) {
      if (uniq[i] !== uniq[i - 1] + 1) missing += uniq[i] - uniq[i - 1] - 1;
    }
  }
  const inOrder = seqs.every((s, i) => i === 0 || s > seqs[i - 1]);
  return {
    count: seqs.length,
    unique: uniq.length,
    missing,
    duplicates,
    inOrder,
    first: uniq[0] ?? null,
    last: uniq[uniq.length - 1] ?? null
  };
}

async function fetchAllEvents() {
  const all = [];
  let since = 0;
  for (let i = 0; i < 200; i++) {
    const data = await fetchJson(`/poc/events?since=${since}`);
    if (!data.events.length) break;
    all.push(...data.events);
    since = data.events[data.events.length - 1].seq;
    if (data.events.length < 500) break;
  }
  return all;
}

function openClient(id, since) {
  const seqs = [];
  const lags = [];
  let pongs = 0;
  let closed = false;
  let error = null;
  const ws = new WebSocket(`${WS_BASE}/ws?since=${since}`);
  const ready = new Promise((resolve) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", (e) => {
      error = e?.message || "ws error";
      resolve();
    });
  });
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "delivery" || msg.type === "replay") {
      seqs.push(msg.seq);
      if (msg.type === "delivery") {
        lags.push(Date.now() - msg.createdAt);
      }
    } else if (msg.type === "pong") {
      pongs += 1;
    }
  });
  ws.addEventListener("close", () => {
    closed = true;
  });
  return {
    id,
    ws,
    ready,
    seqs,
    lags,
    get pongs() { return pongs; },
    get error() { return error; },
    get closed() { return closed; },
    ping: () => {
      if (!closed && ws.readyState === WebSocket.OPEN) ws.send("ping");
    },
    close: () =>
      new Promise((resolve) => {
        if (closed) return resolve();
        ws.addEventListener("close", () => resolve(), { once: true });
        ws.close(1000, "test-close");
        setTimeout(resolve, 1000);
      })
  };
}

let proc = null;
const logStats = {
  sqliteBusyLogLines: 0,
  otlpLogLines: 0,
  otherErrorLines: 0,
  sampleErrorLines: [],
  alarms: []
};
const report = {
  startedAt: new Date().toISOString(),
  tickMs: TICK_MS,
  mixedLoadTargetMs: MIXED_LOAD_MS,
  observabilityDisabled: true
};

try {
  console.log("[1] Starting wrangler dev --local (observability=false, tick=2500ms)...");
  proc = startWrangler(logStats);
  await waitForServer();

  console.log("[2] Starting alarm and running baseline check...");
  await fetchJson("/poc/start", "POST");
  await sleep(10_500);
  const baseline = await fetchJson("/poc/status");
  report.baseline = baseline;
  console.log(`[2] Baseline head=${baseline.head} gap=${baseline.maxAlarmGapMs}ms writes=${baseline.trackedSqlRowsWritten}+${baseline.trackedAlarmSets}alarms`);

  // 3. 50 concurrent WebSocket clients + reconnect replay
  console.log("[3] Running 50-concurrent-WebSocket + 25-client reconnect replay test...");
  const anchorSince = baseline.head;
  const clients = [];
  for (let i = 0; i < CONCURRENT_CLIENTS; i++) {
    clients.push(openClient(i, anchorSince));
    await sleep(15);
  }
  await Promise.all(clients.map((c) => c.ready));

  // Wait for live broadcasts and send pings
  const pingInterval = setInterval(() => {
    for (let i = 0; i < clients.length; i += 10) clients[i].ping();
  }, 5000);
  await sleep(WS_LOAD_MS);
  clearInterval(pingInterval);

  const split = 25;
  const disconnected = clients.slice(0, split);
  const staying = clients.slice(split);
  const lastSeen = disconnected.map((c) => (c.seqs.length ? Math.max(...c.seqs) : anchorSince));
  await Promise.all(disconnected.map((c) => c.close()));

  await sleep(DISCONNECT_MS);

  const reconnected = [];
  for (let idx = 0; idx < disconnected.length; idx++) {
    reconnected.push(openClient(disconnected[idx].id, lastSeen[idx]));
    await sleep(15);
  }
  await Promise.all(reconnected.map((c) => c.ready));
  await sleep(6_500);
  await Promise.all([...staying, ...reconnected].map((c) => c.close()));

  const postWs = await fetchJson("/poc/status");
  let missing = 0;
  let duplicates = 0;
  let allInOrder = true;
  let maxLagMs = 0;
  let p95LagMs = 0;
  const allLags = [];
  for (let i = 0; i < CONCURRENT_CLIENTS; i++) {
    const seqs = i < split ? [...disconnected[i].seqs, ...reconnected[i].seqs] : staying[i - split].seqs;
    const lags = i < split ? [...disconnected[i].lags, ...reconnected[i].lags] : staying[i - split].lags;
    const check = verifySequence(seqs, anchorSince + 1);
    missing += check.missing;
    duplicates += check.duplicates;
    if (!check.inOrder) allInOrder = false;
    allLags.push(...lags);
  }
  allLags.sort((a, b) => a - b);
  if (allLags.length) {
    maxLagMs = allLags[allLags.length - 1];
    p95LagMs = allLags[Math.floor(allLags.length * 0.95)];
  }
  const totalPongs = clients.reduce((sum, c) => sum + c.pongs, 0);

  report.ws50Load = {
    clients: CONCURRENT_CLIENTS,
    anchorSince,
    endHead: postWs.head,
    totalLiveFrames: allLags.length,
    totalMissingAcrossClients: missing,
    totalDuplicatesAcrossClients: duplicates,
    allInOrder,
    p95LiveLatencyMs: p95LagMs,
    maxLiveLatencyMs: maxLagMs,
    maxAlarmGapMs: postWs.maxAlarmGapMs,
    totalPongs,
    sampleStayingCount: staying[0].seqs.length,
    sampleReconnectedCount: disconnected[0].seqs.length + reconnected[0].seqs.length,
    pass:
      missing === 0 &&
      duplicates === 0 &&
      allInOrder &&
      maxLagMs < 1000 &&
      postWs.maxAlarmGapMs <= 3000
  };
  console.log("[3] 50-WS Load:", JSON.stringify(report.ws50Load));

  // 4. Minimum 10-minute mixed-load test (active WS viewers + periodic reconnects + pings + HTTP reads)
  console.log(`[4] Starting ${MIXED_LOAD_MS / 1000}s mixed-load test...`);
  const mixStart = await fetchJson("/poc/status");
  const mixT0 = Date.now();
  const mixViewers = [];
  for (let i = 0; i < 10; i++) {
    mixViewers.push(openClient(100 + i, mixStart.head));
    await sleep(20);
  }
  await Promise.all(mixViewers.map((c) => c.ready));

  let httpProbes = 0;
  let httpErrors = 0;
  let reconnectCycles = 0;
  const endAt = mixT0 + MIXED_LOAD_MS;
  while (Date.now() < endAt) {
    await sleep(15_000);
    // HTTP status probe + events probe
    try {
      const st = await fetchJson("/poc/status");
      await fetchJson(`/poc/events?since=${Math.max(0, st.head - 5)}`);
      httpProbes += 2;
    } catch {
      httpErrors += 1;
    }
    // Ping subset of viewers
    for (let i = 0; i < mixViewers.length; i += 2) mixViewers[i].ping();

    // Every ~60s, disconnect and reconnect 2 viewers with replay
    if (Math.floor((Date.now() - mixT0) / 15_000) % 4 === 0 && mixViewers.length >= 2) {
      const v0 = mixViewers.shift();
      const v1 = mixViewers.shift();
      const s0 = v0.seqs.length ? Math.max(...v0.seqs) : mixStart.head;
      const s1 = v1.seqs.length ? Math.max(...v1.seqs) : mixStart.head;
      await Promise.all([v0.close(), v1.close()]);
      await sleep(3500);
      const r0 = openClient(v0.id, s0);
      const r1 = openClient(v1.id, s1);
      await Promise.all([r0.ready, r1.ready]);
      mixViewers.push(r0, r1);
      reconnectCycles += 1;
    }
  }
  await Promise.all(mixViewers.map((c) => c.close()));
  const mixEnd = await fetchJson("/poc/status");
  const mixElapsedMs = Date.now() - mixT0;
  const mixGenerated = mixEnd.head - mixStart.head;
  const mixWritesDelta = mixEnd.trackedSqlRowsWritten - mixStart.trackedSqlRowsWritten;
  const mixAlarmSetsDelta = mixEnd.trackedAlarmSets - mixStart.trackedAlarmSets;
  const mixReadsDelta = mixEnd.trackedSqlRowsRead - mixStart.trackedSqlRowsRead;
  const mixSizeDelta = mixEnd.sqliteDatabaseSizeBytes - mixStart.sqliteDatabaseSizeBytes;

  report.mixedLoad = {
    elapsedSec: Number((mixElapsedMs / 1000).toFixed(2)),
    startHead: mixStart.head,
    endHead: mixEnd.head,
    generated: mixGenerated,
    expectedApprox: Math.round(mixElapsedMs / TICK_MS),
    maxAlarmGapMs: mixEnd.maxAlarmGapMs,
    httpProbes,
    httpErrors,
    reconnectCycles,
    sqlRowsWrittenDelta: mixWritesDelta,
    alarmSetsDelta: mixAlarmSetsDelta,
    totalWritesDelta: mixWritesDelta + mixAlarmSetsDelta,
    sqlWritesPerDelivery: Number((mixWritesDelta / Math.max(1, mixGenerated)).toFixed(3)),
    alarmSetsPerDelivery: Number((mixAlarmSetsDelta / Math.max(1, mixGenerated)).toFixed(3)),
    totalWritesPerDelivery: Number(((mixWritesDelta + mixAlarmSetsDelta) / Math.max(1, mixGenerated)).toFixed(3)),
    sqlRowsReadDelta: mixReadsDelta,
    storageGrowthBytes: mixSizeDelta,
    bytesPerEventMeasured: Number((mixSizeDelta / Math.max(1, mixGenerated)).toFixed(2)),
    pass:
      mixElapsedMs >= MIXED_LOAD_MS - 1000 &&
      mixGenerated >= Math.floor(mixElapsedMs / TICK_MS) - 2 &&
      mixEnd.maxAlarmGapMs <= 3000 &&
      httpErrors === 0
  };
  console.log("[4] Mixed load:", JSON.stringify(report.mixedLoad));

  // 5. Restart persistence verification (state reconstructed purely from events table)
  console.log("[5] Restarting wrangler dev to verify SQLite state reconstruction...");
  const preRestart = mixEnd;
  killTree(proc);
  await sleep(2000);
  proc = startWrangler(logStats);
  await waitForServer();

  const postImmediate = await fetchJson("/poc/status");
  await sleep(6_500);
  const postLater = await fetchJson("/poc/status");

  report.restartPersistence = {
    preHead: preRestart.head,
    preTickCount: preRestart.tickCount,
    postImmediateHead: postImmediate.head,
    postImmediateTickCount: postImmediate.tickCount,
    postLaterHead: postLater.head,
    runningPreserved: postImmediate.running === true,
    pass:
      postImmediate.head >= preRestart.head &&
      postImmediate.tickCount >= preRestart.tickCount &&
      postImmediate.running === true &&
      postLater.head > postImmediate.head
  };
  console.log("[5] Restart persistence:", JSON.stringify(report.restartPersistence));

  // 6. Stop simulator & verify full DB sequence integrity
  const stopped = await fetchJson("/poc/stop", "POST");
  const finalStatus = await fetchJson("/poc/status");
  const allEvents = await fetchAllEvents();
  const dbCheck = verifySequence(allEvents.map((e) => e.seq), 1);

  report.dbIntegrity = {
    ...dbCheck,
    finalStatus,
    pass: dbCheck.missing === 0 && dbCheck.duplicates === 0 && dbCheck.inOrder && dbCheck.last === finalStatus.head
  };
  report.stopped = stopped;
  const validGaps = logStats.alarms.filter((a) => a.gapMs !== null).map((a) => a.gapMs).sort((a, b) => a - b);
  const gapsOver3000 = logStats.alarms.filter((a) => a.gapMs !== null && a.gapMs > 3000);
  report.logStats = {
    sqliteBusyLogLines: logStats.sqliteBusyLogLines,
    otlpLogLines: logStats.otlpLogLines,
    otherErrorLines: logStats.otherErrorLines,
    sampleErrorLines: logStats.sampleErrorLines,
    totalAlarmLogs: logStats.alarms.length,
    p50AlarmGapMs: validGaps.length ? validGaps[Math.floor(validGaps.length * 0.5)] : 0,
    p95AlarmGapMs: validGaps.length ? validGaps[Math.floor(validGaps.length * 0.95)] : 0,
    maxLoggedAlarmGapMs: validGaps.length ? validGaps[validGaps.length - 1] : 0,
    minLoggedAlarmGapMs: validGaps.length ? validGaps[0] : 0,
    alarmGapsOver3000Count: gapsOver3000.length,
    alarmGapsOver3000Sample: gapsOver3000.slice(0, 10),
    zeroClientAlarmsDuring50Ws: logStats.alarms.filter((a) => a.seq > anchorSince && a.seq <= postWs.head && a.clients === 0).length
  };
  report.finishedAt = new Date().toISOString();

  fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2));
  console.log("PHASE91_RESULTS_SAVED:", RESULTS_PATH);
  console.log(JSON.stringify({
    ws50Pass: report.ws50Load.pass,
    mixedLoadPass: report.mixedLoad.pass,
    restartPass: report.restartPersistence.pass,
    dbIntegrityPass: report.dbIntegrity.pass,
    sqliteBusyLogLines: report.logStats.sqliteBusyLogLines,
    otlpLogLines: report.logStats.otlpLogLines,
    maxAlarmGapMs: report.logStats.maxLoggedAlarmGapMs,
    totalWritesPerDelivery: report.mixedLoad.totalWritesPerDelivery
  }, null, 2));
} catch (err) {
  console.error("PHASE91_ERROR:", err);
  fs.writeFileSync(RESULTS_PATH, JSON.stringify({ ...report, error: String(err), logStats }, null, 2));
  process.exitCode = 1;
} finally {
  if (proc) killTree(proc);
  process.exit(process.exitCode || 0);
}
