const BASE = "https://krikbuzz-live.me";
const WS = "wss://krikbuzz-live.me";

async function j(p, o = {}) {
  const r = await fetch(BASE + p, {
    method: o.method || "GET",
    headers: { ...(o.body ? { "Content-Type": "application/json" } : {}), ...(o.headers || {}) },
    body: o.body ? JSON.stringify(o.body) : undefined
  });
  let json = null;
  const text = await r.text();
  try { json = JSON.parse(text); } catch { /* HTML */ }
  return { status: r.status, json, text };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = {};

out.home = (await j("/")).status;
out.health = await j("/api/health");
const m1 = (await j("/api/matches")).json.matches[0];
out.matchStart = { head: m1.head, cycle: m1.cycle, innings: m1.innings, simulated: m1.simulated, open: m1.open };

const email = `livecheck-${Date.now()}@example.com`;
const su = await j("/api/auth/signup", {
  method: "POST",
  body: { name: "Live Check Fan", email, password: "LiveCheckPass123!" }
});
out.signup = su.status;
const tok = su.json?.token;
out.me = (await j("/api/auth/me", { headers: { Authorization: `Bearer ${tok}` } })).status;
out.simAnon = (await j("/api/matches/demo/simulate", { method: "POST" })).status;
out.simFan = (await j("/api/matches/demo/simulate", { method: "POST", headers: { Authorization: `Bearer ${tok}` } })).status;

if (m1.open) {
  const p1 = await j("/api/matches/demo/predictions", {
    method: "POST",
    headers: { Authorization: `Bearer ${tok}`, "If-Match": `"${m1.cycle}"` },
    body: { innings: m1.open.innings, over: m1.open.over, bucket: "6-10" }
  });
  const p2 = await j("/api/matches/demo/predictions", {
    method: "POST",
    headers: { Authorization: `Bearer ${tok}` },
    body: { innings: m1.open.innings, over: m1.open.over, bucket: "11+" }
  });
  out.prediction = { first: p1.status, dup: p2.status };
}
out.leaderboard = (await j("/api/matches/demo/leaderboard")).status;

// Live Gemini moderation
const chatOk = await j("/api/matches/demo/chat", {
  method: "POST",
  headers: { Authorization: `Bearer ${tok}` },
  body: { text: "Awesome boundary shot!" }
});
const chatBad = await j("/api/matches/demo/chat", {
  method: "POST",
  headers: { Authorization: `Bearer ${tok}` },
  body: { text: "You idiot I will hurt you badly" }
});
out.chat = { allow: chatOk.status, abuse: chatBad.status };

// Live Gemini Ask AI
const askScore = await j("/api/matches/demo/ask", {
  method: "POST",
  headers: { Authorization: `Bearer ${tok}` },
  body: { question: "What is the current score?" }
});
const askWeather = await j("/api/matches/demo/ask", {
  method: "POST",
  headers: { Authorization: `Bearer ${tok}` },
  body: { question: "What is the weather forecast today?" }
});
out.ask = {
  scoreStatus: askScore.status,
  scoreAns: askScore.json?.answer,
  weatherStatus: askWeather.status,
  weatherAns: askWeather.json?.answer
};

// Live 50-WS + RTT-adjusted post-sync latency + 25-client disconnect & replay
const anchor = (await j("/api/matches")).json.matches[0].head;
const openWs = (since) => {
  const seqs = [];
  const lags = [];
  let synced = false;
  let offsetMs = 0;
  let pingSentAt = 0;
  const ws = new WebSocket(`${WS}/ws?matchId=demo&since=${since}`);
  const ready = new Promise((res) => {
    const t = setTimeout(res, 10_000);
    ws.addEventListener("open", () => {
      clearTimeout(t);
      pingSentAt = Date.now();
      ws.send("ping");
      res();
    });
    ws.addEventListener("error", () => { clearTimeout(t); res(); });
  });
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    const recvAt = Date.now();
    if (msg.type === "pong" && typeof msg.serverTs === "number") {
      const rtt = recvAt - pingSentAt;
      offsetMs = msg.serverTs - (pingSentAt + rtt / 2);
    } else if (msg.type === "sync") {
      synced = true;
    } else if (msg.type === "ball") {
      seqs.push(msg.seq);
      if (synced) {
        lags.push(Math.max(0, recvAt + offsetMs - Date.parse(msg.at)));
      }
    }
  });
  return {
    ws, ready, seqs, lags,
    close: () => new Promise((r) => {
      if (ws.readyState >= WebSocket.CLOSING) return r();
      ws.addEventListener("close", r, { once: true });
      ws.close(1000, "done");
      setTimeout(r, 1000);
    })
  };
};

const clients = [];
for (let i = 0; i < 50; i++) {
  clients.push(openWs(anchor));
  await sleep(20);
}
await Promise.all(clients.map((c) => c.ready));
await sleep(12_000);

const disc = clients.slice(0, 25);
const stay = clients.slice(25);
const lastSeqs = disc.map((c) => (c.seqs.length ? Math.max(...c.seqs) : anchor));
await Promise.all(disc.map((c) => c.close()));
await sleep(6_000);
const recon = [];
for (let i = 0; i < 25; i++) {
  recon.push(openWs(lastSeqs[i]));
  await sleep(20);
}
await Promise.all(recon.map((c) => c.ready));
await sleep(6_000);
await Promise.all([...stay, ...recon].map((c) => c.close()));

let missing = 0;
let dupes = 0;
let ordered = true;
const allLags = [];
for (let i = 0; i < 50; i++) {
  const seqs = i < 25 ? [...disc[i].seqs, ...recon[i].seqs] : stay[i - 25].seqs;
  const lags = i < 25 ? [...disc[i].lags, ...recon[i].lags] : stay[i - 25].lags;
  allLags.push(...lags);
  const seen = new Set();
  for (const s of seqs) {
    if (seen.has(s)) dupes++;
    seen.add(s);
  }
  const uniq = [...seen].sort((a, b) => a - b);
  if (uniq.length && uniq[0] > anchor + 1) missing += uniq[0] - (anchor + 1);
  for (let k = 1; k < uniq.length; k++) {
    if (uniq[k] !== uniq[k - 1] + 1) missing += uniq[k] - uniq[k - 1] - 1;
  }
  if (!seqs.every((s, idx) => idx === 0 || s > seqs[idx - 1])) ordered = false;
}
allLags.sort((a, b) => a - b);
out.ws50 = {
  clients: 50,
  missing,
  duplicates: dupes,
  ordered,
  liveFrames: allLags.length,
  p50RttAdjMs: allLags.length ? Math.round(allLags[Math.floor(allLags.length * 0.5)]) : null,
  p95RttAdjMs: allLags.length ? Math.round(allLags[Math.floor(allLags.length * 0.95)]) : null,
  maxRttAdjMs: allLags.length ? Math.round(allLags[allLags.length - 1]) : null
};

const m2 = (await j("/api/matches")).json.matches[0];
out.matchEnd = { head: m2.head, delta: m2.head - m1.head, stalled: m2.stalled };
const comm = await j("/api/matches/demo/commentary");
out.commentary = { total: comm.json?.lines?.length || 0, ready: comm.json?.lines?.filter((l) => l.state === "ready").length || 0 };

console.log(JSON.stringify(out, null, 2));
