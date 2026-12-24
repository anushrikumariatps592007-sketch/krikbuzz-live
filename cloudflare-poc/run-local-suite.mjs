import { spawn, execFileSync } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8787;
const BASE = `http://127.0.0.1:${PORT}`;
const WS_BASE = `ws://127.0.0.1:${PORT}`;
const PERSIST_DIR = path.join(__dirname, ".wrangler", "state-poc");

const UNATTENDED_MS = Number(process.env.UNATTENDED_MS || 305_000); // > 5 min default
const CONCURRENT_CLIENTS = 50;
const LOAD_WINDOW_MS = 32_000;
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

async function waitForServer(timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/`);
      if (res.ok) return;
    } catch {
      // Retry
    }
    await sleep(300);
  }
  throw new Error("wrangler dev did not become ready in time");
}

function startWrangler() {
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
  let logs = "";
  proc.stdout.on("data", (d) => {
    const s = d.toString();
    for (const line of s.split(/\r?\n/)) {
      if (line.includes("ALARM")) console.log("  " + line.trim());
    }
    logs += s;
    if (logs.length > 8000) logs = logs.slice(-8000);
  });
  proc.stderr.on("data", (d) => {
    const s = d.toString();
    for (const line of s.split(/\r?\n/)) {
      if (line.includes("ALARM") || line.includes("ERROR")) console.log("  [stderr] " + line.trim());
    }
    logs += s;
    if (logs.length > 8000) logs = logs.slice(-8000);
  });
  return { proc, getLogs: () => logs };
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

async function fetchAllEvents() {
  const all = [];
  let since = 0;
  for (let i = 0; i < 100; i++) {
    const data = await fetchJson(`/poc/events?since=${since}`);
    if (!data.events.length) break;
    all.push(...data.events);
    since = data.events[data.events.length - 1].seq;
    if (data.events.length < 200) break;
  }
  return all;
}

function verifySequence(seqs, startExpected) {
  let missing = 0;
  let duplicates = 0;
  const seen = new Set();
  const sorted = [...seqs].sort((a, b) => a - b);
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
  return { count: seqs.length, unique: uniq.length, missing, duplicates, inOrder, first: sorted[0] ?? null, last: sorted[sorted.length - 1] ?? null };
}

function openClient(id, since) {
  const seqs = [];
  const arrivals = [];
  let closed = false;
  let err = null;
  const ws = new WebSocket(`${WS_BASE}/ws?since=${since}`);
  const ready = new Promise((resolve) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", (e) => {
      err = e?.message || "ws error";
      resolve();
    });
  });
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "delivery" || msg.type === "replay") {
      seqs.push(msg.seq);
      arrivals.push({ type: msg.type, seq: msg.seq, lagMs: Date.now() - msg.createdAt });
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
    arrivals,
    get error() { return err; },
    get closed() { return closed; },
    close: () =>
      new Promise((resolve) => {
        if (closed) return resolve();
        ws.addEventListener("close", () => resolve(), { once: true });
        ws.close(1000, "test-close");
        setTimeout(resolve, 1000);
      })
  };
}

let server = null;
const report = {};

try {
  // 1. Start Wrangler
  console.log("[1] Starting wrangler dev --local ...");
  server = startWrangler();
  await waitForServer();

  // 2. Start alarm & run test-ws.mjs
  console.log("[2] Starting simulator alarm...");
  await fetchJson("/poc/start", "POST");
  console.log("[3] Running test-ws.mjs...");
  const testWsOut = execFileSync("node", [path.join(__dirname, "test-ws.mjs"), BASE], {
    encoding: "utf8"
  });
  console.log(testWsOut.trim());
  report.testWs = { pass: true, output: testWsOut.trim() };

  const preRestart = await fetchJson("/poc/status");
  report.preRestart = preRestart;
  console.log("[3] Pre-restart head:", preRestart.head, "size:", preRestart.sqliteDatabaseSizeBytes);

  // 4. Restart persistence
  console.log("[4] Restarting wrangler dev to test SQLite persistence...");
  killTree(server.proc);
  await sleep(2000);
  server = startWrangler();
  await waitForServer();

  const postRestartImmediate = await fetchJson("/poc/status");
  await sleep(7500);
  const postRestartLater = await fetchJson("/poc/status");
  report.restartPersistence = {
    preHead: preRestart.head,
    postImmediateHead: postRestartImmediate.head,
    postLaterHead: postRestartLater.head,
    runningPreserved: postRestartImmediate.running === true,
    pass:
      postRestartImmediate.head >= preRestart.head &&
      postRestartImmediate.running === true &&
      postRestartLater.head > postRestartImmediate.head
  };
  console.log("[4] Restart persistence:", report.restartPersistence.pass ? "PASS" : "FAIL", report.restartPersistence);

  // 5. Unattended simulation (>= 5 min, 0 viewers, no polling)
  console.log(`[5] Running unattended simulation for ${UNATTENDED_MS / 1000}s with 0 clients...`);
  const unattendedStart = await fetchJson("/poc/status");
  const t0 = Date.now();
  await sleep(UNATTENDED_MS);
  const unattendedEnd = await fetchJson("/poc/status");
  const elapsedMs = Date.now() - t0;
  const generated = unattendedEnd.head - unattendedStart.head;
  report.unattended = {
    elapsedSec: Number((elapsedMs / 1000).toFixed(2)),
    startHead: unattendedStart.head,
    endHead: unattendedEnd.head,
    generated,
    expectedApprox: Math.round(elapsedMs / 3000),
    maxAlarmGapMs: unattendedEnd.maxAlarmGapMs,
    storageGrowthBytes: unattendedEnd.sqliteDatabaseSizeBytes - unattendedStart.sqliteDatabaseSizeBytes,
    rowsWrittenDelta: unattendedEnd.trackedSqlRowsWritten - unattendedStart.trackedSqlRowsWritten,
    rowsReadDelta: unattendedEnd.trackedSqlRowsRead - unattendedStart.trackedSqlRowsRead,
    pass: generated >= Math.floor(elapsedMs / 3000) - 2
  };
  console.log("[5] Unattended result:", report.unattended);

  // 6. 50 concurrent WebSocket clients + reconnect replay
  console.log(`[6] Opening ${CONCURRENT_CLIENTS} concurrent WebSocket clients (20ms stagger)...`);
  const loadStart = await fetchJson("/poc/status");
  const anchorSince = loadStart.head;
  const clients = [];
  for (let i = 0; i < CONCURRENT_CLIENTS; i++) {
    clients.push(openClient(i, anchorSince));
    await sleep(20);
  }
  await Promise.all(clients.map((c) => c.ready));

  await sleep(LOAD_WINDOW_MS);

  // Disconnect first 25 clients, remember their last seq
  const split = 25;
  const disconnected = clients.slice(0, split);
  const staying = clients.slice(split);
  const lastSeenMap = disconnected.map((c) => (c.seqs.length ? Math.max(...c.seqs) : anchorSince));
  await Promise.all(disconnected.map((c) => c.close()));

  await sleep(DISCONNECT_MS);

  // Reconnect first 25 clients with ?since=<lastSeen>
  const reconnected = [];
  for (let idx = 0; idx < disconnected.length; idx++) {
    reconnected.push(openClient(disconnected[idx].id, lastSeenMap[idx]));
    await sleep(20);
  }
  await Promise.all(reconnected.map((c) => c.ready));
  await sleep(7500);

  await Promise.all([...staying, ...reconnected].map((c) => c.close()));
  const loadEnd = await fetchJson("/poc/status");

  // Validate contiguous histories across all 50
  let totalMissing = 0;
  let totalDuplicates = 0;
  let allInOrder = true;
  let maxDeliveryLagMs = 0;
  for (let i = 0; i < CONCURRENT_CLIENTS; i++) {
    const combinedSeqs =
      i < split ? [...disconnected[i].seqs, ...reconnected[i].seqs] : staying[i - split].seqs;
    const check = verifySequence(combinedSeqs, anchorSince + 1);
    totalMissing += check.missing;
    totalDuplicates += check.duplicates;
    if (!check.inOrder) allInOrder = false;

    const arrivals =
      i < split
        ? [...disconnected[i].arrivals, ...reconnected[i].arrivals]
        : staying[i - split].arrivals;
    for (const a of arrivals) {
      if (a.type === "delivery" && a.lagMs > maxDeliveryLagMs) maxDeliveryLagMs = a.lagMs;
    }
  }

  const stopped = await fetchJson("/poc/stop", "POST");
  report.stopped = stopped;

  // Verify full persisted SQLite sequence integrity
  const loadEndStopped = await fetchJson("/poc/status");
  const allEvents = await fetchAllEvents();
  const dbCheck = verifySequence(allEvents.map((e) => e.seq), 1);

  report.ws50Load = {
    clients: CONCURRENT_CLIENTS,
    anchorSince,
    endHead: loadEnd.head,
    totalMissingAcrossClients: totalMissing,
    totalDuplicatesAcrossClients: totalDuplicates,
    allInOrder,
    maxLiveDeliveryLagMs: maxDeliveryLagMs,
    sampleStayingFirst: staying[0].seqs.slice(0, 5),
    sampleStayingLast: staying[0].seqs.slice(-5),
    sampleStayingCount: staying[0].seqs.length,
    sampleReconnectedFirst: [...disconnected[0].seqs, ...reconnected[0].seqs].slice(0, 5),
    sampleReconnectedLast: [...disconnected[0].seqs, ...reconnected[0].seqs].slice(-5),
    sampleReconnectedCount: disconnected[0].seqs.length + reconnected[0].seqs.length,
    sampleError: clients.find((c) => c.error)?.error || null,
    pass: totalMissing === 0 && totalDuplicates === 0 && allInOrder
  };
  report.dbIntegrity = {
    ...dbCheck,
    finalStatus: loadEndStopped,
    pass: dbCheck.missing === 0 && dbCheck.duplicates === 0 && dbCheck.last === loadEndStopped.head
  };

  console.log("[6] 50-WS load:", report.ws50Load);
  console.log("[6] DB integrity:", {
    count: dbCheck.count,
    missing: dbCheck.missing,
    duplicates: dbCheck.duplicates,
    last: dbCheck.last,
    pass: report.dbIntegrity.pass
  });

  // 7. Stop simulator already done above
  console.log("[7] Simulator stopped.");
  console.log("REPORT_JSON_START");
  console.log(JSON.stringify(report, null, 2));
  console.log("REPORT_JSON_END");
} catch (err) {
  console.error("SUITE_ERROR:", err);
  if (server) console.error("WRANGLER_LOGS_TAIL:\n" + server.getLogs());
  process.exitCode = 1;
} finally {
  if (server) {
    killTree(server.proc);
  }
  process.exit(process.exitCode || 0);
}
