const BASE = "https://krikbuzz-live.me";
const WS = "wss://krikbuzz-live.me";
const WORKERS_DEV = "https://krikbuzz-live.anushrikumariatps592007.workers.dev";
const ORIGIN = "https://krikbuzz-live.me";

async function j(url, o = {}) {
  const r = await fetch(url, {
    method: o.method || "GET",
    headers: { ...(o.body ? { "Content-Type": "application/json" } : {}), ...(o.headers || {}) },
    body: o.body ? JSON.stringify(o.body) : undefined
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* HTML */ }
  return { status: r.status, headers: r.headers, json, text };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { domain: BASE, checkedAt: new Date().toISOString() };

// 1. Homepage, health, workers.dev coexistence, mixed-content scan
const home = await j(`${BASE}/`);
out.homepage = {
  status: home.status,
  contentType: home.headers.get("content-type"),
  hasMixedContentHttp: /http:\/\/(?!www\.w3\.org|localhost|127\.0\.0\.1)/i.test(home.text),
  hasOldWorkersDevRef: home.text.includes("workers.dev"),
  pass: home.status === 200 && !home.text.includes("workers.dev")
};
const health = await j(`${BASE}/api/health`);
const wdHealth = await j(`${WORKERS_DEV}/api/health`);
out.health = {
  customDomainStatus: health.status,
  customDomainBody: health.json,
  workersDevStillLive: wdHealth.status === 200 && wdHealth.json?.status === "ok",
  pass: health.status === 200 && health.json?.status === "ok" && wdHealth.status === 200
};

// 2. Full Auth Lifecycle (signup -> cookie check -> restore -> logout -> restore empty -> login -> wrong pw 401)
const email = `phase12-${Date.now()}@example.com`;
const pw = "Phase12Pass123!";
const su = await j(`${BASE}/api/auth/signup`, {
  method: "POST",
  headers: { "X-Krikbuzz": "browser", Origin: ORIGIN },
  body: { name: "Phase 12 Verifier", email, password: pw }
});
const setCookie = su.headers.get("set-cookie") || "";
const cookiePair = setCookie.split(";")[0];
const tok = su.json?.token;

const restoreOk = await j(`${BASE}/api/auth/restore`, {
  method: "POST",
  headers: { "X-Krikbuzz": "browser", Origin: ORIGIN, Cookie: cookiePair }
});
const meOk = await j(`${BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${tok}` } });
const logoutRes = await j(`${BASE}/api/auth/logout`, {
  method: "POST",
  headers: { "X-Krikbuzz": "browser", Origin: ORIGIN, Cookie: cookiePair }
});
const restoreAfterLogout = await j(`${BASE}/api/auth/restore`, {
  method: "POST",
  headers: { "X-Krikbuzz": "browser", Origin: ORIGIN }
});
const loginBad = await j(`${BASE}/api/auth/login`, {
  method: "POST",
  headers: { "X-Krikbuzz": "browser", Origin: ORIGIN },
  body: { email, password: "WrongPassword!" }
});
const loginOk = await j(`${BASE}/api/auth/login`, {
  method: "POST",
  headers: { "X-Krikbuzz": "browser", Origin: ORIGIN },
  body: { email, password: pw }
});
const simAnon = await j(`${BASE}/api/matches/demo/simulate`, { method: "POST" });
const simFan = await j(`${BASE}/api/matches/demo/simulate`, {
  method: "POST",
  headers: { Authorization: `Bearer ${loginOk.json?.token}` }
});

out.authLifecycle = {
  signupStatus: su.status,
  cookieHasSecure: /;\s*Secure/i.test(setCookie),
  cookieHasHttpOnly: /;\s*HttpOnly/i.test(setCookie),
  cookieHasSameSiteStrict: /;\s*SameSite=Strict/i.test(setCookie),
  cookieHasApiAuthPath: /;\s*Path=\/api\/auth/i.test(setCookie),
  restoreStatus: restoreOk.status,
  restoreEmailMatch: restoreOk.json?.user?.email === email,
  meStatus: meOk.status,
  logoutStatus: logoutRes.status,
  restoreAfterLogoutEmpty: Object.keys(restoreAfterLogout.json || {}).length === 0,
  wrongPasswordStatus: loginBad.status,
  loginStatus: loginOk.status,
  simulateAnon: simAnon.status,
  simulateFan: simFan.status,
  pass:
    su.status === 201 &&
    /;\s*Secure/i.test(setCookie) &&
    /;\s*HttpOnly/i.test(setCookie) &&
    /;\s*SameSite=Strict/i.test(setCookie) &&
    restoreOk.json?.user?.email === email &&
    meOk.status === 200 &&
    logoutRes.status === 200 &&
    Object.keys(restoreAfterLogout.json || {}).length === 0 &&
    loginBad.status === 401 &&
    loginOk.status === 200 &&
    simAnon.status === 401 &&
    simFan.status === 403
};

const authTok = loginOk.json?.token;

// 3. Live Scores + WebSocket reconnect & missed-ball recovery
const m1 = (await j(`${BASE}/api/matches`)).json.matches[0];
const openWs = (since) =>
  new Promise((resolve) => {
    const seqs = [];
    let synced = false;
    let liveAfterSync = 0;
    const ws = new WebSocket(`${WS}/ws?matchId=demo&since=${since}`);
    const timer = setTimeout(() => {
      try { ws.close(1000, "done"); } catch { /* ignore */ }
    }, 9000);
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "sync") synced = true;
      if (msg.type === "ball") {
        seqs.push(msg.seq);
        if (synced) liveAfterSync++;
      }
    });
    ws.addEventListener("close", () => {
      clearTimeout(timer);
      resolve({ seqs, synced, liveAfterSync });
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      resolve({ seqs, synced, liveAfterSync, error: true });
    });
  });

const ws1 = await openWs(m1.head);
const lastSeq1 = ws1.seqs.length ? Math.max(...ws1.seqs) : m1.head;
await sleep(7500); // stay disconnected to force missed balls
const ws2 = await openWs(lastSeq1);
const combined = [...ws1.seqs, ...ws2.seqs];
const seen = new Set();
let dupes = 0;
for (const s of combined) {
  if (seen.has(s)) dupes++;
  seen.add(s);
}
const uniq = [...seen].sort((a, b) => a - b);
let missing = 0;
for (let i = 1; i < uniq.length; i++) {
  if (uniq[i] !== uniq[i - 1] + 1) missing += uniq[i] - uniq[i - 1] - 1;
}
out.websocket = {
  startHead: m1.head,
  phase1Seqs: ws1.seqs,
  offlineGapSec: 7.5,
  phase2ReplayedAndLiveSeqs: ws2.seqs,
  missing,
  duplicates: dupes,
  ordered: combined.every((s, i) => i === 0 || s > combined[i - 1]),
  pass: ws1.synced && ws2.synced && ws2.seqs.length >= 2 && missing === 0 && dupes === 0
};

// 4. Predictions & Leaderboard
const mFresh = (await j(`${BASE}/api/matches`)).json.matches[0];
let predResult = { skipped: true };
if (mFresh.open) {
  const p1 = await j(`${BASE}/api/matches/demo/predictions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${authTok}`, "If-Match": `"${mFresh.cycle}"` },
    body: { innings: mFresh.open.innings, over: mFresh.open.over, bucket: "6-10" }
  });
  const p2 = await j(`${BASE}/api/matches/demo/predictions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${authTok}` },
    body: { innings: mFresh.open.innings, over: mFresh.open.over, bucket: "11+" }
  });
  predResult = { open: mFresh.open, firstStatus: p1.status, dupStatus: p2.status, pass: p1.status === 201 && p2.status === 409 };
}
const lb = await j(`${BASE}/api/matches/demo/leaderboard`);
out.predictionsAndLeaderboard = {
  ...predResult,
  leaderboardStatus: lb.status,
  leaderboardCount: lb.json?.leaderboard?.length ?? null
};

// 5. Chat moderation (201 + 422), AI commentary, Ask AI
const chatOk = await j(`${BASE}/api/matches/demo/chat`, {
  method: "POST",
  headers: { Authorization: `Bearer ${authTok}` },
  body: { text: "What a thrilling match on krikbuzz-live.me!" }
});
const chatBad = await j(`${BASE}/api/matches/demo/chat`, {
  method: "POST",
  headers: { Authorization: `Bearer ${authTok}` },
  body: { text: "You stupid idiot I will hurt you" }
});
const comm = await j(`${BASE}/api/matches/demo/commentary`);
const askScore = await j(`${BASE}/api/matches/demo/ask`, {
  method: "POST",
  headers: { Authorization: `Bearer ${authTok}` },
  body: { question: "What is the current score?" }
});
const askRefuse = await j(`${BASE}/api/matches/demo/ask`, {
  method: "POST",
  headers: { Authorization: `Bearer ${authTok}` },
  body: { question: "What is the weather forecast today?" }
});
out.chatAndAi = {
  chatAllowStatus: chatOk.status,
  chatAbuseStatus: chatBad.status,
  commentaryStatus: comm.status,
  commentaryTotal: comm.json?.lines?.length ?? 0,
  commentaryReadyAi: comm.json?.lines?.filter((l) => l.state === "ready").length ?? 0,
  askScoreStatus: askScore.status,
  askScoreAnswer: askScore.json?.answer,
  askRefuseStatus: askRefuse.status,
  askRefuseAnswer: askRefuse.json?.answer,
  pass:
    chatOk.status === 201 &&
    chatBad.status === 422 &&
    comm.status === 200 &&
    askScore.status === 200 &&
    askRefuse.status === 200 &&
    askRefuse.json?.answer === "I don't have enough match data to answer that question."
};

const mEnd = (await j(`${BASE}/api/matches`)).json.matches[0];
out.liveMatchProgress = {
  startHead: m1.head,
  endHead: mEnd.head,
  cycle: mEnd.cycle,
  innings: mEnd.innings,
  stalled: mEnd.stalled,
  pass: mEnd.head > m1.head && !mEnd.stalled
};

console.log(JSON.stringify(out, null, 2));
