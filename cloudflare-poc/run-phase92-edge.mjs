import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = (process.argv[2] || "").replace(/\/$/, "");
const TOKEN = process.env.POC_ADMIN_TOKEN || "";
if (!BASE || !TOKEN) {
  console.error("Usage: POC_ADMIN_TOKEN=... node run-phase92-edge.mjs https://krikbuzz-live-poc.<subdomain>.workers.dev");
  process.exit(1);
}
const WS_BASE = BASE.replace(/^http/, "ws");
const RESULTS_PATH = path.join(__dirname, "phase92-results.json");
const TICK_MS = 2500;
const EDGE_SOAK_MS = Number(process.env.EDGE_SOAK_MS || 605_000); // >= 10 min default
const CONCURRENT_CLIENTS = 50;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJson(p, { method = "GET", auth = false } = {}) {
  const headers = {};
  if (auth) headers.Authorization = `Bearer ${TOKEN}`;
  const res = await fetch(`${BASE}${p}`, { method, headers });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON response
  }
  return { status: res.status, ok: res.ok, json, text };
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

async function fetchAllEvents(maxPages = 50) {
  const all = [];
  let since = 0;
  for (let i = 0; i < maxPages; i++) {
    const r = await fetchJson(`/poc/events?since=${since}`);
    if (!r.ok || !r.json?.events?.length) break;
    all.push(...r.json.events);
    since = r.json.events[r.json.events.length - 1].seq;
    if (r.json.events.length < 500) break;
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
    const timer = setTimeout(() => {
      if (!error && ws.readyState !== WebSocket.OPEN) error = "open timeout";
      resolve();
    }, 10_000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
    ws.addEventListener("error", () => {
      error = "ws error";
      clearTimeout(timer);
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
    ping: () => {
      if (!closed && ws.readyState === WebSocket.OPEN) ws.send("ping");
    },
    close: () =>
      new Promise((resolve) => {
        if (closed) return resolve();
        ws.addEventListener("close", () => resolve(), { once: true });
        try {
          ws.close(1000, "test-close");
        } catch {
          return resolve();
        }
        setTimeout(resolve, 1500);
      })
  };
}

const report = {
  startedAt: new Date().toISOString(),
  url: BASE,
  tickMs: TICK_MS,
  edgeSoakTargetMs: EDGE_SOAK_MS
};

try {
  // 1. Verify admin protection
  console.log("[1] Checking unauthenticated /poc/start returns 401...");
  const unauthStart = await fetchJson("/poc/start", { method: "POST", auth: false });
  const unauthStop = await fetchJson("/poc/stop", { method: "POST", auth: false });
  report.adminAuthCheck = {
    unauthStartStatus: unauthStart.status,
    unauthStopStatus: unauthStop.status,
    pass: unauthStart.status === 401 && unauthStop.status === 401
  };
  console.log("[1] Admin auth check:", report.adminAuthCheck);

  // 2. Start simulator with auth
  console.log("[2] Starting cloud simulator alarm...");
  const started = await fetchJson("/poc/start", { method: "POST", auth: true });
  if (!started.ok) throw new Error(`Failed to start: ${started.status}`);
  await sleep(10_500);
  const baseline = (await fetchJson("/poc/status")).json;
  report.baseline = {
    head: baseline.head,
    tickCount: baseline.tickCount,
    running: baseline.running,
    maxAlarmGapMs: baseline.maxAlarmGapMs,
    sqliteDatabaseSizeBytes: baseline.sqliteDatabaseSizeBytes,
    sqliteBusyErrors: baseline.sqliteBusyErrors
  };
  console.log("[2] Baseline:", report.baseline);

  // 3. 50 concurrent WebSocket clients + simultaneous 25-client disconnect & replay stress
  console.log("[3] Opening 50 concurrent WebSocket clients to Cloudflare edge...");
  const anchorSince = baseline.head;
  const clients = [];
  for (let i = 0; i < CONCURRENT_CLIENTS; i++) {
    clients.push(openClient(i, anchorSince));
    await sleep(20);
  }
  await Promise.all(clients.map((c) => c.ready));
  const openErrors = clients.filter((c) => c.error).length;
  console.log(`[3] Connected 50 clients (openErrors=${openErrors}). Collecting live frames for 25s...`);

  for (let i = 0; i < clients.length; i += 10) clients[i].ping();
  await sleep(25_000);

  // Simultaneous disconnect stress (25 clients closed together with Promise.all)
  const split = 25;
  const disconnected = clients.slice(0, split);
  const staying = clients.slice(split);
  const lastSeen = disconnected.map((c) => (c.seqs.length ? Math.max(...c.seqs) : anchorSince));
  console.log("[3] Triggering simultaneous 25-client disconnect stress...");
  await Promise.all(disconnected.map((c) => c.close()));

  await sleep(12_000);

  console.log("[3] Reconnecting 25 clients with ?since=<lastSeen>...");
  const reconnected = [];
  for (let i = 0; i < disconnected.length; i++) {
    reconnected.push(openClient(disconnected[i].id, lastSeen[i]));
    await sleep(20);
  }
  await Promise.all(reconnected.map((c) => c.ready));
  await sleep(8_000);
  await Promise.all([...staying, ...reconnected].map((c) => c.close()));

  const postWs = (await fetchJson("/poc/status")).json;
  let missing = 0;
  let duplicates = 0;
  let allInOrder = true;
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
  const p50Lag = allLags.length ? allLags[Math.floor(allLags.length * 0.5)] : null;
  const p95Lag = allLags.length ? allLags[Math.floor(allLags.length * 0.95)] : null;
  const maxLag = allLags.length ? allLags[allLags.length - 1] : null;
  const wsGaps = (postWs.recentGaps || []).filter((g) => g.seq > anchorSince && g.seq <= postWs.head);
  const wsMaxGap = wsGaps.reduce((m, g) => Math.max(m, g.gapMs), 0);

  report.ws50Edge = {
    clients: CONCURRENT_CLIENTS,
    openErrors,
    anchorSince,
    endHead: postWs.head,
    totalLiveFrames: allLags.length,
    totalMissingAcrossClients: missing,
    totalDuplicatesAcrossClients: duplicates,
    allInOrder,
    p50LiveLatencyMs: p50Lag,
    p95LiveLatencyMs: p95Lag,
    maxLiveLatencyMs: maxLag,
    maxAlarmGapDuringWsMs: wsMaxGap,
    gapsOver3000DuringWs: wsGaps.filter((g) => g.gapMs > 3000),
    sqliteBusyErrors: postWs.sqliteBusyErrors,
    totalPongs: clients.reduce((s, c) => s + c.pongs, 0),
    pass:
      openErrors === 0 &&
      missing === 0 &&
      duplicates === 0 &&
      allInOrder &&
      maxLag !== null &&
      maxLag < 1000 &&
      wsMaxGap <= 3000 &&
      postWs.sqliteBusyErrors === 0
  };
  console.log("[3] 50-WS Edge:", JSON.stringify(report.ws50Edge));

  // 4. >= 10-minute unattended edge soak (with periodic status checks every 60s)
  console.log(`[4] Running ${EDGE_SOAK_MS / 1000}s unattended edge soak...`);
  const soakStart = (await fetchJson("/poc/status")).json;
  const soakT0 = Date.now();
  const samples = [];
  const soakEndAt = soakT0 + EDGE_SOAK_MS;
  while (Date.now() < soakEndAt) {
    await sleep(Math.min(60_000, Math.max(1000, soakEndAt - Date.now())));
    const r = await fetchJson("/poc/status");
    if (r.ok) {
      samples.push({
        tSec: Math.round((Date.now() - soakT0) / 1000),
        head: r.json.head,
        clients: r.json.connectedClients,
        maxAlarmGapMs: r.json.maxAlarmGapMs,
        bytes: r.json.sqliteDatabaseSizeBytes,
        busy: r.json.sqliteBusyErrors
      });
      console.log(`  [soak +${samples[samples.length - 1].tSec}s] head=${r.json.head} maxGap=${r.json.maxAlarmGapMs}ms bytes=${r.json.sqliteDatabaseSizeBytes} busy=${r.json.sqliteBusyErrors}`);
    }
  }
  const soakEnd = (await fetchJson("/poc/status")).json;
  const soakElapsedMs = Date.now() - soakT0;
  const soakGenerated = soakEnd.head - soakStart.head;
  const soakGaps = (soakEnd.recentGaps || []).filter((g) => g.seq > soakStart.head && g.seq <= soakEnd.head);
  const gapVals = soakGaps.map((g) => g.gapMs).sort((a, b) => a - b);
  const soakWritesDelta = soakEnd.trackedSqlRowsWritten - soakStart.trackedSqlRowsWritten;
  const soakAlarmSetsDelta = soakEnd.trackedAlarmSets - soakStart.trackedAlarmSets;
  const soakReadsDelta = soakEnd.trackedSqlRowsRead - soakStart.trackedSqlRowsRead;
  const soakBytesDelta = soakEnd.sqliteDatabaseSizeBytes - soakStart.sqliteDatabaseSizeBytes;

  report.edgeSoak = {
    elapsedSec: Number((soakElapsedMs / 1000).toFixed(2)),
    startHead: soakStart.head,
    endHead: soakEnd.head,
    generated: soakGenerated,
    expectedApprox: Math.round(soakElapsedMs / TICK_MS),
    p50AlarmGapMs: gapVals.length ? gapVals[Math.floor(gapVals.length * 0.5)] : null,
    p95AlarmGapMs: gapVals.length ? gapVals[Math.floor(gapVals.length * 0.95)] : null,
    minAlarmGapMs: gapVals.length ? gapVals[0] : null,
    maxAlarmGapMs: gapVals.length ? gapVals[gapVals.length - 1] : null,
    gapsOver3000: soakGaps.filter((g) => g.gapMs > 3000),
    sqlRowsWrittenDelta: soakWritesDelta,
    alarmSetsDelta: soakAlarmSetsDelta,
    totalWritesDelta: soakWritesDelta + soakAlarmSetsDelta,
    sqlWritesPerDelivery: Number((soakWritesDelta / Math.max(1, soakGenerated)).toFixed(3)),
    alarmSetsPerDelivery: Number((soakAlarmSetsDelta / Math.max(1, soakGenerated)).toFixed(3)),
    totalWritesPerDelivery: Number(((soakWritesDelta + soakAlarmSetsDelta) / Math.max(1, soakGenerated)).toFixed(3)),
    sqlRowsReadDelta: soakReadsDelta,
    storageGrowthBytes: soakBytesDelta,
    bytesPerEventMeasured: Number((soakBytesDelta / Math.max(1, soakGenerated)).toFixed(2)),
    sqliteBusyErrors: soakEnd.sqliteBusyErrors,
    samples,
    pass:
      soakGenerated >= Math.floor(soakElapsedMs / TICK_MS) - 2 &&
      (gapVals.length ? gapVals[gapVals.length - 1] <= 3000 : false) &&
      soakEnd.sqliteBusyErrors === 0
  };
  console.log("[4] Edge soak summary:", JSON.stringify({
    elapsedSec: report.edgeSoak.elapsedSec,
    generated: report.edgeSoak.generated,
    p50: report.edgeSoak.p50AlarmGapMs,
    p95: report.edgeSoak.p95AlarmGapMs,
    max: report.edgeSoak.maxAlarmGapMs,
    gapsOver3000: report.edgeSoak.gapsOver3000.length,
    totalWritesPerDelivery: report.edgeSoak.totalWritesPerDelivery,
    bytesPerEvent: report.edgeSoak.bytesPerEventMeasured,
    pass: report.edgeSoak.pass
  }));

  // 5. Stop cloud simulator & verify final DB sequence integrity
  console.log("[5] Stopping cloud simulator alarm...");
  const stopped = await fetchJson("/poc/stop", { method: "POST", auth: true });
  const finalStatus = (await fetchJson("/poc/status")).json;
  const allEvents = await fetchAllEvents();
  const dbCheck = verifySequence(allEvents.map((e) => e.seq), 1);

  report.stopped = { ok: stopped.ok, status: stopped.status, running: finalStatus.running, nextAlarmAt: finalStatus.nextAlarmAt };
  report.dbIntegrity = {
    ...dbCheck,
    finalHead: finalStatus.head,
    finalTickCount: finalStatus.tickCount,
    sqliteDatabaseSizeBytes: finalStatus.sqliteDatabaseSizeBytes,
    sqliteBusyErrors: finalStatus.sqliteBusyErrors,
    pass: dbCheck.missing === 0 && dbCheck.duplicates === 0 && dbCheck.inOrder && dbCheck.last === finalStatus.head
  };
  report.finishedAt = new Date().toISOString();

  fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2));
  console.log("PHASE92_RESULTS_SAVED:", RESULTS_PATH);
  console.log("SUMMARY:", JSON.stringify({
    adminAuthPass: report.adminAuthCheck.pass,
    ws50Pass: report.ws50Edge.pass,
    edgeSoakPass: report.edgeSoak.pass,
    dbIntegrityPass: report.dbIntegrity.pass,
    simulatorStopped: report.stopped.running === false && report.stopped.nextAlarmAt === null
  }, null, 2));
} catch (err) {
  console.error("PHASE92_ERROR:", err);
  fs.writeFileSync(RESULTS_PATH, JSON.stringify({ ...report, error: String(err) }, null, 2));
  try {
    await fetchJson("/poc/stop", { method: "POST", auth: true });
  } catch {
    // Best effort stop
  }
  process.exit(1);
}
