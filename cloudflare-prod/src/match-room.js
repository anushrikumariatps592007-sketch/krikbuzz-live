import { DurableObject } from "cloudflare:workers";
import { teams, newInnings, draw, score, result, scorecard, fallbackLine } from "./cricket.js";
import {
  hashPassword,
  verifyPassword,
  generateResetToken,
  sha256Hex,
  signJwt,
  verifyJwt,
  extractBearer,
  parseCookie,
  SESSION_COOKIE,
  sessionCookieHeader,
  clearSessionCookieHeader,
  publicUser
} from "./auth.js";
import {
  COMMENTARY_PROMPT,
  COMMENTARY_SCHEMA,
  commentaryAvailable,
  commentaryFact,
  isGroundedCommentary,
  generateGemini,
  moderateText
} from "./ai.js";
import { REFUSAL, detectLanguage, buildFacts, answerQuestion } from "./ask.js";

const BUCKETS = ["0-5", "6-10", "11+"];
const MAX_BODY_BYTES = 8192;
const MAX_WS_CLIENTS = 200;
const REPLAY_PAGE = 250;
const COMMENTARY_WINDOW = 96;
const COMMENTARY_BATCH_SIZE = 32;
const COMMENTARY_FILL_MS = 75_000;

const closesOver = (b) => b.endsInnings || (b.legal && b.delivery === 6);
const calcPoints = (bucket, runs) => {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  return [10, 3, 0][Math.abs(BUCKETS.indexOf(bucket) - actual)];
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function hasOnlyKeys(obj, allowed) {
  return Object.keys(obj).every((k) => allowed.includes(k));
}

function isValidEmail(email) {
  return typeof email === "string" && email.length >= 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPassword(pw) {
  return typeof pw === "string" && pw.length >= 6 && new TextEncoder().encode(pw).length <= 72;
}

function isValidName(name) {
  return typeof name === "string" && name.trim().length >= 1 && name.trim().length <= 60;
}

function parseNonNegInt(str) {
  if (typeof str !== "string" || !/^\d+$/.test(str)) return null;
  const n = Number(str);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function checkRollingLimit(map, key, limit, windowMs) {
  const now = Date.now();
  const prev = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (prev.length >= limit) {
    map.set(key, prev);
    return false;
  }
  prev.push(now);
  map.set(key, prev);
  return true;
}

function normalizeCycleRow(cycle) {
  return {
    matchId: "demo",
    cycle,
    oversLimit: 10,
    teams,
    firstBat: cycle % 2 === 1 ? teams[0].id : teams[1].id
  };
}

export class MatchRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.tickMs = Math.max(500, Math.min(10000, Number(env.TICK_MS) || 2500));
    this.oversLimit = Math.max(1, Math.min(20, Number(env.OVERS_LIMIT) || 10));
    this.commentaryLimit = /^\d+$/.test(env.COMMENTARY_BATCHES_PER_DAY || "")
      ? Number(env.COMMENTARY_BATCHES_PER_DAY)
      : 200;

    // In-memory rolling rate limiters (zero SQLite writes)
    this.chatLimits = new Map();
    this.pickLimits = new Map();
    this.askLimits = new Map();
    this.authLimits = new Map();
    this.resetLimits = new Map();
    this.commentaryBusy = false;
    this.commentaryLastCheck = 0;

    // In-memory live state reconstructed from SQLite on cold start
    this.running = true;
    this.cycle = 1;
    this.inningsNo = 1;
    this.head = 0;
    this.startSeq = 1;
    this.seed = "";
    this.firstBat = teams[0].id;
    this.status = "live";
    this.lastBallAt = null;
    this.dueAt = 0;
    this.previous = null;
    this.innings1 = null;
    this.innings2 = null;
    this.chatHead = 0;
    this.aiBudgetDay = "";
    this.aiBudgetUsed = 0;
    this.lbVersion = 0;
    // In-memory write-budget guard (zero extra SQLite writes; resets daily at 00:00 UTC)
    this.writeBudgetDay = new Date().toISOString().slice(0, 10);
    this.writeBudgetUsed = 0;
    this.writeBudgetCheckpointedAt = 0;
    this.commentaryWriteCap = 82_000;
    this.summaryDailyCap = 40;
    this.summaryBudgetDay = "";
    this.summaryBudgetUsed = 0;
    this.alarmNeedsRecovery = false;
    // O(1) in-memory caches (zero extra SQLite reads/writes, reconstructed on cold start)
    this.lastBallsCache = [];
    this.pendingCommentary = [];
    this.lbCache = null;

    this.ctx.blockConcurrencyWhile(async () => {
      this.initSchema();
      await this.seedAdminIfConfigured();
      this.reconstructState();
      if (this.running && !(await this.ctx.storage.getAlarm())) {
        await this.ctx.storage.setAlarm(Date.now() + this.tickMs);
      }
    });
  }

  initSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        start_seq INTEGER NOT NULL,
        overs_limit INTEGER NOT NULL,
        seed TEXT NOT NULL,
        first_bat TEXT NOT NULL,
        status TEXT NOT NULL,
        running INTEGER NOT NULL DEFAULT 1,
        previous_json TEXT,
        innings1_json TEXT,
        innings2_json TEXT,
        ai_budget_day TEXT NOT NULL DEFAULT '',
        ai_budget_used INTEGER NOT NULL DEFAULT 0
      )
    `);
    // Backward-compatible columns for durable write-budget checkpointing (no data loss on upgrade)
    try { this.sql.exec("ALTER TABLE meta ADD COLUMN write_budget_day TEXT NOT NULL DEFAULT ''"); } catch { /* already exists */ }
    try { this.sql.exec("ALTER TABLE meta ADD COLUMN write_budget_used INTEGER NOT NULL DEFAULT 0"); } catch { /* already exists */ }
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS balls (
        seq INTEGER PRIMARY KEY,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_no INTEGER NOT NULL,
        delivery INTEGER NOT NULL,
        data TEXT NOT NULL,
        commentary_state TEXT NOT NULL DEFAULT 'pending',
        commentary_text TEXT,
        commentary_fallback TEXT NOT NULL,
        commentary_ready_at TEXT,
        commentary_model TEXT,
        commentary_attempts INTEGER NOT NULL DEFAULT 0
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      )
    `);
    try { this.sql.exec("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1"); } catch { /* already exists */ }
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS password_resets (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS predictions (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_no INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        bucket TEXT NOT NULL,
        state TEXT NOT NULL,
        actual INTEGER,
        points INTEGER,
        settled_seq INTEGER,
        settled_at TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(cycle, innings, over_no, user_id)
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS chat (
        number INTEGER PRIMARY KEY,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        request_id TEXT NOT NULL,
        name TEXT NOT NULL,
        text TEXT NOT NULL,
        at TEXT NOT NULL,
        UNIQUE(match_id, user_id, request_id)
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS summaries (
        key TEXT PRIMARY KEY,
        lines_json TEXT NOT NULL,
        model TEXT,
        created_at TEXT NOT NULL
      )
    `);
  }

  async seedAdminIfConfigured() {
    const email = this.env.ADMIN_EMAIL?.trim().toLowerCase();
    const pw = this.env.ADMIN_PASSWORD;
    if (!email || !pw || !isValidEmail(email) || !isValidPassword(pw)) return;
    const existing = this.sql.exec("SELECT id FROM users WHERE email = ?", email).toArray();
    if (existing.length) return;
    const hash = await hashPassword(pw);
    this.sql.exec(
      "INSERT OR IGNORE INTO users (id, email, name, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
      crypto.randomUUID(),
      email,
      this.env.ADMIN_NAME?.trim() || "Admin",
      "admin",
      hash,
      new Date().toISOString()
    );
  }

  reconstructState() {
    let row = this.sql.exec("SELECT * FROM meta WHERE id = 1").toArray()[0];
    if (!row) {
      const seed = crypto.randomUUID();
      const firstBat = teams[0].id;
      const inn1 = newInnings({ matchId: "demo", cycle: 1, oversLimit: this.oversLimit, teams, firstBat }, 1, null);
      this.sql.exec(
        `INSERT INTO meta (id, cycle, innings, start_seq, overs_limit, seed, first_bat, status, running, previous_json, innings1_json, innings2_json, ai_budget_day, ai_budget_used)
         VALUES (1, 1, 1, 1, ?, ?, ?, 'live', 1, NULL, ?, NULL, '', 0)`,
        this.oversLimit,
        seed,
        firstBat,
        JSON.stringify(inn1)
      );
      row = this.sql.exec("SELECT * FROM meta WHERE id = 1").toArray()[0];
    }

    this.cycle = row.cycle;
    this.inningsNo = row.innings;
    this.startSeq = row.start_seq;
    this.oversLimit = row.overs_limit;
    this.seed = row.seed;
    this.firstBat = row.first_bat;
    this.status = row.status;
    this.running = row.running === 1;
    this.previous = row.previous_json ? JSON.parse(row.previous_json) : null;
    this.innings1 = row.innings1_json ? JSON.parse(row.innings1_json) : null;
    this.innings2 = row.innings2_json ? JSON.parse(row.innings2_json) : null;
    this.aiBudgetDay = row.ai_budget_day || "";
    this.aiBudgetUsed = row.ai_budget_used || 0;

    // Replay current cycle's persisted balls to reconstruct exact in-memory head & innings state
    const maxBall = this.sql.exec("SELECT MAX(seq) AS max_seq FROM balls").toArray()[0];
    this.head = Number(maxBall?.max_seq || 0);
    if (this.head >= this.startSeq) {
      const rows = this.sql
        .exec("SELECT seq, innings, data FROM balls WHERE seq >= ? AND cycle = ? ORDER BY seq ASC", this.startSeq, this.cycle)
        .toArray();
      const base = normalizeCycleRow(this.cycle);
      base.oversLimit = this.oversLimit;
      base.firstBat = this.firstBat;
      let s1 = newInnings(base, 1, null);
      let s2 = null;
      let lastAt = null;
      for (const r of rows) {
        const b = JSON.parse(r.data);
        const outcome = {
          bat: b.bat,
          wide: b.extraType === "wide",
          noBall: b.extraType === "noBall",
          dismissal: b.dismissal
        };
        if (b.innings === 1) {
          const next = score(s1, outcome, b.seq, b.at);
          s1 = next.state;
          if (s1.closed && !s2) {
            s2 = newInnings(base, 2, s1.runs + 1);
          }
        } else {
          if (!s2) s2 = newInnings(base, 2, s1.runs + 1);
          const next = score(s2, outcome, b.seq, b.at);
          s2 = next.state;
        }
        lastAt = b.at;
      }
      this.innings1 = s1;
      this.innings2 = s2;
      this.inningsNo = s2 ? 2 : 1;
      this.lastBallAt = lastAt;
      this.dueAt = (lastAt ? Date.parse(lastAt) : Date.now()) + this.tickMs;
      this.lastBallsCache = rows.slice(-6).map((r) => ({ type: "ball", ...JSON.parse(r.data) }));
    } else {
      this.lastBallAt = null;
      this.dueAt = Date.now() + this.tickMs;
      this.lastBallsCache = [];
    }

    // Reconstruct bounded commentary queue from at most the last COMMENTARY_WINDOW rows (O(1))
    const winStart = Math.max(0, this.head - COMMENTARY_WINDOW);
    this.pendingCommentary = this.sql
      .exec(
        `SELECT seq, cycle, commentary_attempts AS attempts, commentary_fallback AS fallback, data
           FROM balls
          WHERE seq > ? AND commentary_state IN ('pending','delayed') AND commentary_attempts < 3
          ORDER BY seq ASC`,
        winStart
      )
      .toArray()
      .map((r) => ({
        seq: r.seq,
        cycle: r.cycle,
        attempts: r.attempts,
        fallback: r.fallback,
        atMs: Date.parse(JSON.parse(r.data).at)
      }));

    const ch = this.sql.exec("SELECT MAX(number) AS n FROM chat").toArray()[0];
    this.chatHead = Number(ch?.n || 0);
    const lb = this.sql.exec("SELECT MAX(settled_seq) AS s FROM predictions WHERE cycle = ? AND state = 'settled'", this.cycle).toArray()[0];
    this.lbVersion = Number(lb?.s || 0);
    this.reconstructWriteBudgetFloor(row);
  }

  reconstructWriteBudgetFloor(metaRow) {
    const today = new Date().toISOString().slice(0, 10);
    if (metaRow?.write_budget_day === today) {
      // Exact persisted checkpoint (worst-case restart undercount bounded to < 200 writes)
      this.writeBudgetDay = today;
      this.writeBudgetUsed = Number(metaRow.write_budget_used || 0);
      this.writeBudgetCheckpointedAt = this.writeBudgetUsed;
      return;
    }
    this.writeBudgetDay = today;
    this.writeBudgetUsed = 0;
    this.writeBudgetCheckpointedAt = 0;
  }

  persistMeta() {
    this.sql.exec(
      `UPDATE meta SET cycle = ?, innings = ?, start_seq = ?, overs_limit = ?, seed = ?, first_bat = ?, status = ?, running = ?, previous_json = ?, innings1_json = ?, innings2_json = ?, ai_budget_day = ?, ai_budget_used = ?, write_budget_day = ?, write_budget_used = ? WHERE id = 1`,
      this.cycle,
      this.inningsNo,
      this.startSeq,
      this.oversLimit,
      this.seed,
      this.firstBat,
      this.status,
      this.running ? 1 : 0,
      this.previous ? JSON.stringify(this.previous) : null,
      this.innings1 ? JSON.stringify(this.innings1) : null,
      this.innings2 ? JSON.stringify(this.innings2) : null,
      this.aiBudgetDay,
      this.aiBudgetUsed,
      this.writeBudgetDay,
      this.writeBudgetUsed
    );
    this.writeBudgetCheckpointedAt = this.writeBudgetUsed;
    this.trackWrite(1, false);
  }

  windowFor(lastBall) {
    const started = lastBall?.cycle === this.cycle && lastBall?.innings === this.inningsNo;
    const over = started ? lastBall.over + 1 : 1;
    return over <= this.oversLimit ? { cycle: this.cycle, innings: this.inningsNo, over } : null;
  }

  getLastBall() {
    if (this.head < this.startSeq) return null;
    const row = this.sql.exec("SELECT data FROM balls WHERE seq = ?", this.head).toArray()[0];
    return row ? JSON.parse(row.data) : null;
  }

  getCurrentInnings() {
    return this.inningsNo === 2 && this.innings2 ? this.innings2 : this.innings1;
  }

  buildMatchView() {
    const lastBalls = this.lastBallsCache;
    const lastBall = lastBalls.length ? lastBalls[lastBalls.length - 1] : null;
    const cards = [this.innings1, this.innings2].filter(Boolean).map(scorecard);
    return {
      id: "demo",
      simulated: true,
      status: this.status,
      teams,
      cycle: this.cycle,
      innings: this.inningsNo,
      head: this.head,
      startSeq: this.startSeq,
      lastBallAt: this.lastBallAt,
      stalled: this.dueAt > 0 && Date.now() - this.dueAt > 3000,
      oversLimit: this.oversLimit,
      scorecard: cards,
      open: this.windowFor(lastBall),
      lastBalls,
      previous: this.previous
    };
  }

  computeRankings(cycle) {
    if (cycle === this.cycle && this.lbCache && this.lbCache.cycle === cycle && this.lbCache.version === this.lbVersion) {
      return this.lbCache;
    }
    const rows = this.sql
      .exec(
        `SELECT p.user_id AS userId, u.name AS name,
                SUM(p.points) AS points,
                SUM(CASE WHEN p.points = 10 THEN 1 ELSE 0 END) AS correct,
                COUNT(*) AS settledCount,
                MAX(p.settled_seq) AS version
           FROM predictions p
           JOIN users u ON u.id = p.user_id
          WHERE p.match_id = 'demo' AND p.cycle = ? AND p.state = 'settled'
          GROUP BY p.user_id
          ORDER BY points DESC, p.user_id ASC`,
        cycle
      )
      .toArray();
    let version = 0;
    const leaderboard = rows.map((r, i) => {
      const v = Number(r.version || 0);
      if (v > version) version = v;
      const settledCount = Number(r.settledCount || 0);
      const correct = Number(r.correct || 0);
      return {
        userId: r.userId,
        name: r.name,
        points: Number(r.points || 0),
        correct,
        settledCount,
        accuracy: settledCount ? Math.round((100 * correct) / settledCount) : 0,
        rank: i + 1
      };
    });
    const out = { cycle, version, leaderboard };
    if (cycle === this.cycle) this.lbCache = out;
    return out;
  }

  broadcast(obj) {
    const raw = JSON.stringify(obj);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(raw);
      } catch {
        // Closed socket cleaned up by runtime
      }
    }
  }

  async readJsonBody(request) {
    const len = Number(request.headers.get("Content-Length") || 0);
    if (len > MAX_BODY_BYTES) return { error: json({ error: "Payload too large." }, 413) };
    const ct = request.headers.get("Content-Type") || "";
    if (ct && !ct.toLowerCase().includes("application/json")) {
      return { error: json({ error: "Content-Type must be application/json." }, 415) };
    }
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
      return { error: json({ error: "Payload too large." }, 413) };
    }
    if (!text.trim()) return { data: {} };
    try {
      const data = JSON.parse(text);
      if (!isPlainObject(data)) return { error: json({ error: "Expected JSON object." }, 400) };
      return { data };
    } catch {
      return { error: json({ error: "Malformed JSON." }, 400) };
    }
  }

  async authenticate(request) {
    const tok = extractBearer(request);
    if (!tok) return null;
    const claims = await verifyJwt(tok, this.env);
    if (!claims) return null;
    const user = this.sql
      .exec("SELECT id, email, name, role, active, token_version FROM users WHERE id = ?", claims.sub)
      .toArray()[0];
    if (!user || user.active !== 1 || user.role !== claims.role) return null;
    if ((claims.tv ?? 1) !== Number(user.token_version || 1)) return null;
    return user;
  }

  isAllowedOrigin(request) {
    const origin = request.headers.get("Origin");
    if (!origin) return true;
    const reqOrigin = new URL(request.url).origin;
    if (origin === reqOrigin) return true;
    if (this.env.PUBLIC_ORIGIN && origin === this.env.PUBLIC_ORIGIN) return true;
    return origin === "http://localhost:5173" || origin === "http://127.0.0.1:5173";
  }

  async fetch(request) {
    const url = new URL(request.url);
    const p = url.pathname;
    const method = request.method;
    const isHttps = url.protocol === "https:";

    // Self-heal alarm on first traffic after a quota reset / transient setAlarm() failure
    if (this.running && this.alarmNeedsRecovery) {
      try {
        if (!(await this.ctx.storage.getAlarm())) {
          await this.ctx.storage.setAlarm(Date.now() + 250);
          this.trackWrite(1);
        }
        this.alarmNeedsRecovery = false;
      } catch {
        // Quota may still be exhausted; will retry on subsequent request
      }
    }

    // --- WebSocket upgrade ---
    if (p === "/ws") {
      if (method !== "GET") return json({ error: "Method not allowed." }, 405);
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return json({ error: "Expected WebSocket upgrade." }, 426);
      }
      if (!this.isAllowedOrigin(request)) return json({ error: "Forbidden origin." }, 403);
      if (this.ctx.getWebSockets().length >= MAX_WS_CLIENTS) {
        return json({ error: "Room at capacity." }, 429);
      }
      const matchIds = url.searchParams.getAll("matchId");
      const sinces = url.searchParams.getAll("since");
      if (matchIds.length !== 1 || sinces.length > 1) return json({ error: "Invalid query." }, 400);
      if (matchIds[0] !== "demo") return json({ error: "Match not found." }, 404);
      const since = sinces.length === 0 ? this.head : parseNonNegInt(sinces[0]);
      if (since === null) return json({ error: "Invalid sequence." }, 400);
      if (since > this.head) return json({ error: "Cursor ahead of match." }, 409);

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);

      // Replay contiguous committed history up to current head
      const targetHead = this.head;
      let cursor = since;
      while (cursor < targetHead) {
        const rows = this.sql
          .exec(
            "SELECT data FROM balls WHERE seq > ? AND seq <= ? ORDER BY seq ASC LIMIT ?",
            cursor,
            targetHead,
            REPLAY_PAGE
          )
          .toArray();
        if (!rows.length) break;
        for (const r of rows) {
          const b = JSON.parse(r.data);
          server.send(JSON.stringify({ type: "ball", ...b }));
          cursor = b.seq;
        }
      }
      server.send(JSON.stringify({ type: "sync", matchId: "demo", head: targetHead, phase: "live" }));
      return new Response(null, { status: 101, webSocket: client });
    }

    // --- Auth routes ---
    if (p === "/api/auth/signup" && method === "POST") {
      if (!checkRollingLimit(this.authLimits, `signup:${request.headers.get("CF-Connecting-IP") || "local"}`, 10, 600_000)) {
        return json({ error: "Too many attempts. Please try again later." }, 429);
      }
      const parsed = await this.readJsonBody(request);
      if (parsed.error) return parsed.error;
      const { name, email, password } = parsed.data;
      const normEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
      if (!hasOnlyKeys(parsed.data, ["name", "email", "password"]) || !isValidName(name) || !isValidEmail(normEmail) || !isValidPassword(password)) {
        return json({ error: "Check your name, email and password (6 characters minimum, 72 bytes maximum)." }, 400);
      }
      if (this.sql.exec("SELECT id FROM users WHERE email = ?", normEmail).toArray().length) {
        return json({ error: "An account with this email already exists." }, 409);
      }
      const user = {
        id: crypto.randomUUID(),
        email: normEmail,
        name: name.trim(),
        role: "fan"
      };
      const passwordHash = await hashPassword(password);
      this.sql.exec(
        "INSERT INTO users (id, email, name, role, password_hash, active, created_at) VALUES (?, ?, ?, 'fan', ?, 1, ?)",
        user.id,
        user.email,
        user.name,
        passwordHash,
        new Date().toISOString()
      );
      this.trackWrite(2); // row + unique email index
      const token = await signJwt({ ...user, token_version: 1 }, this.env);
      const manualSignup = request.headers.get("X-Krikbuzz-Flow") === "manual-signup";
      const headers =
        request.headers.get("X-Krikbuzz") === "browser" && !manualSignup
          ? { "Set-Cookie": sessionCookieHeader(token, isHttps) }
          : {};
      return json({ token, user: publicUser(user) }, 201, headers);
    }

    if (p === "/api/auth/login" && method === "POST") {
      const parsed = await this.readJsonBody(request);
      if (parsed.error) return parsed.error;
      const { email, password } = parsed.data;
      const normEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
      if (!hasOnlyKeys(parsed.data, ["email", "password"]) || !isValidEmail(normEmail) || !isValidPassword(password)) {
        return json({ error: "Check your email and password." }, 400);
      }
      if (!checkRollingLimit(this.authLimits, `login:${normEmail}`, 20, 600_000)) {
        return json({ error: "Too many attempts. Please try again later." }, 429);
      }
      const user = this.sql
        .exec("SELECT id, email, name, role, password_hash, active, token_version FROM users WHERE email = ?", normEmail)
        .toArray()[0];
      const valid = user ? await verifyPassword(password, user.password_hash) : false;
      if (!valid || !user || user.active !== 1) {
        return json({ error: "Incorrect email or password." }, 401);
      }
      const token = await signJwt(user, this.env);
      const headers = request.headers.get("X-Krikbuzz") === "browser" ? { "Set-Cookie": sessionCookieHeader(token, isHttps) } : {};
      return json({ token, user: publicUser(user) }, 200, headers);
    }

    if (p === "/api/auth/forgot-password" && method === "POST") {
      if (!this.env.RESEND_API_KEY) {
        return json(
          { error: "Password reset email service is not configured yet. Please contact the site administrator." },
          503
        );
      }
      const parsed = await this.readJsonBody(request);
      if (parsed.error) return parsed.error;
      const { email } = parsed.data;
      const normEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
      if (!hasOnlyKeys(parsed.data, ["email"]) || !isValidEmail(normEmail)) {
        return json({ error: "Enter a valid email address." }, 400);
      }
      const ip = request.headers.get("CF-Connecting-IP") || "local";
      if (
        !checkRollingLimit(this.resetLimits, `email:${normEmail}`, 5, 900_000) ||
        !checkRollingLimit(this.resetLimits, `ip:${ip}`, 10, 900_000)
      ) {
        return json({ error: "Too many reset requests. Please try again in 15 minutes." }, 429);
      }

      const genericMsg = { ok: true, message: "If an account exists for that email, a reset link has been sent." };
      const user = this.sql
        .exec("SELECT id, email, name, active FROM users WHERE email = ?", normEmail)
        .toArray()[0];
      if (!user || user.active !== 1) {
        return json(genericMsg, 200);
      }

      const rawToken = generateResetToken();
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = Date.now() + 15 * 60_000;
      const nowIso = new Date().toISOString();

      // Invalidate any prior unused reset tokens for this user
      this.sql.exec("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", user.id);
      this.sql.exec(
        "INSERT INTO password_resets (token_hash, user_id, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)",
        tokenHash,
        user.id,
        expiresAt,
        nowIso
      );
      this.trackWrite(2);

      const origin = this.env.PUBLIC_ORIGIN || url.origin;
      const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const apiKey = String(this.env.RESEND_API_KEY || "").trim();
      const from = this.env.RESET_EMAIL_FROM || "Krikbuzz Live <noreply@krikbuzz-live.me>";
      const safeName = String(user.name || "Fan").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
      const htmlBody = `<!doctype html><html><body style="margin:0;padding:24px;background:#050d09;font-family:Inter,Arial,sans-serif;color:#f5f5f5;"><div style="max-width:520px;margin:0 auto;background:#10271b;border:1px solid #22c55e44;border-radius:12px;padding:32px;"><div style="font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#d4af37;margin-bottom:8px;">Krikbuzz Live · Account Security</div><h1 style="margin:0 0 16px;font-size:24px;color:#ffffff;">Reset your password</h1><p style="color:#c2d0ca;line-height:1.6;">Hi ${safeName}, we received a request to reset your Krikbuzz Live password. Click the button below to choose a new password.</p><p style="margin:28px 0;"><a href="${resetUrl}" style="display:inline-block;background:#22c55e;color:#04180c;font-weight:700;text-decoration:none;padding:12px 24px;border-radius:8px;">Reset Password</a></p><p style="font-size:13px;color:#a4b8ae;line-height:1.6;">This single-use link expires in <strong>15 minutes</strong>. If the button does not work, copy and paste this URL into your browser:</p><p style="font-size:12px;color:#75ea99;word-break:break-all;">${resetUrl}</p><hr style="border:none;border-top:1px solid #ffffff21;margin:24px 0;"/><p style="font-size:12px;color:#a4b8ae;line-height:1.5;margin:0;">If you did not request a password reset, you can safely ignore this email — your account password will remain unchanged.</p></div></body></html>`;
      try {
        const emailRes = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "krikbuzz-live/1.0",
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            from,
            to: [user.email],
            subject: "Reset your Krikbuzz Live password",
            html: htmlBody,
            text: `Hi ${user.name},\n\nWe received a request to reset your Krikbuzz Live password.\n\nOpen this single-use link (valid for 15 minutes):\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`
          })
        });
        if (!emailRes.ok) {
          console.error("resend_email_failed", { status: emailRes.status });
          this.sql.exec("UPDATE password_resets SET used = 1 WHERE token_hash = ?", tokenHash);
          this.trackWrite(1);
          return json({ error: "Could not send reset email right now. Please try again later." }, 503);
        }
      } catch (err) {
        console.error("resend_email_exception", { name: err?.name || "Error" });
        this.sql.exec("UPDATE password_resets SET used = 1 WHERE token_hash = ?", tokenHash);
        this.trackWrite(1);
        return json({ error: "Could not send reset email right now. Please try again later." }, 503);
      }

      return json(genericMsg, 200);
    }

    if (p === "/api/auth/reset-password" && method === "POST") {
      const parsed = await this.readJsonBody(request);
      if (parsed.error) return parsed.error;
      const { token, password } = parsed.data;
      if (
        !hasOnlyKeys(parsed.data, ["token", "password"]) ||
        typeof token !== "string" ||
        token.length < 20 ||
        token.length > 200 ||
        !isValidPassword(password)
      ) {
        return json({ error: "Invalid reset link or password (6 characters minimum, 72 bytes maximum)." }, 400);
      }
      const tokenHash = await sha256Hex(token);
      const row = this.sql
        .exec("SELECT token_hash, user_id, expires_at, used FROM password_resets WHERE token_hash = ?", tokenHash)
        .toArray()[0];
      if (!row || row.used !== 0 || Number(row.expires_at) <= Date.now()) {
        return json({ error: "Reset link is invalid or has expired." }, 400);
      }
      const newHash = await hashPassword(password);
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", row.user_id);
        this.sql.exec(
          "UPDATE users SET password_hash = ?, token_version = COALESCE(token_version, 1) + 1 WHERE id = ?",
          newHash,
          row.user_id
        );
      });
      this.trackWrite(2);
      return json(
        { ok: true, message: "Password updated successfully. Please log in with your new password." },
        200,
        { "Set-Cookie": clearSessionCookieHeader(isHttps) }
      );
    }

    if (p === "/api/auth/restore" && method === "POST") {
      if (request.headers.get("X-Krikbuzz") !== "browser" || !this.isAllowedOrigin(request)) {
        return json({ error: "Forbidden." }, 403);
      }
      const token = parseCookie(request, SESSION_COOKIE);
      if (!token) return json({});
      const claims = await verifyJwt(token, this.env);
      if (!claims) {
        return json({}, 200, { "Set-Cookie": clearSessionCookieHeader(isHttps) });
      }
      const user = this.sql
        .exec("SELECT id, email, name, role, active, token_version FROM users WHERE id = ?", claims.sub)
        .toArray()[0];
      if (!user || user.active !== 1 || user.role !== claims.role || (claims.tv ?? 1) !== Number(user.token_version || 1)) {
        return json({}, 200, { "Set-Cookie": clearSessionCookieHeader(isHttps) });
      }
      return json({ token, user: publicUser(user) });
    }

    if (p === "/api/auth/logout" && method === "POST") {
      if (request.headers.get("X-Krikbuzz") !== "browser" || !this.isAllowedOrigin(request)) {
        return json({ error: "Forbidden." }, 403);
      }
      return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookieHeader(isHttps) });
    }

    if (p === "/api/auth/me" && method === "GET") {
      const user = await this.authenticate(request);
      if (!user) return json({ error: "Authentication required." }, 401);
      return json({ user: publicUser(user) });
    }

    // --- Match routes ---
    if (p === "/api/matches" && method === "GET") {
      return json({ matches: [this.buildMatchView()] });
    }

    const matchMatch = p.match(/^\/api\/matches\/([^/]+)\/(.+)$/);
    if (!matchMatch) return json({ error: "Not found." }, 404);
    const matchId = matchMatch[1];
    const sub = matchMatch[2];
    if (matchId !== "demo") return json({ error: "Match not found." }, 404);

    if (sub === "balls" && method === "GET") {
      const sinces = url.searchParams.getAll("since");
      if (sinces.length > 1) return json({ error: "Duplicate cursor." }, 400);
      const since = sinces.length === 0 ? 0 : parseNonNegInt(sinces[0]);
      if (since === null) return json({ error: "Invalid sequence." }, 400);
      if (since > this.head) return json({ error: "Cursor ahead of match." }, 409);
      const rows = this.sql
        .exec("SELECT data FROM balls WHERE seq > ? AND seq <= ? ORDER BY seq ASC", since, this.head)
        .toArray();
      return json({ balls: rows.map((r) => ({ type: "ball", ...JSON.parse(r.data) })) });
    }

    if (sub === "simulate" && method === "POST") {
      const user = await this.authenticate(request);
      if (!user) return json({ error: "Authentication required." }, 401);
      if (user.role !== "admin") return json({ error: "Admin access required." }, 403);
      if (!this.running) {
        this.running = true;
        this.persistMeta();
      }
      if (!(await this.ctx.storage.getAlarm())) {
        await this.ctx.storage.setAlarm(Date.now() + 250);
        this.trackWrite(1);
      }
      return json({ matchId: "demo", running: true, head: this.head });
    }

    if (sub === "leaderboard" && method === "GET") {
      return json(this.computeRankings(this.cycle));
    }

    if (sub === "leaderboard/previous" && method === "GET") {
      const prev = this.sql
        .exec(
          "SELECT cycle FROM predictions WHERE match_id = 'demo' AND state = 'settled' AND cycle < ? ORDER BY cycle DESC LIMIT 1",
          this.cycle
        )
        .toArray()[0];
      return json(prev ? this.computeRankings(prev.cycle) : { cycle: null, leaderboard: [] });
    }

    if (sub === "predictions" && method === "GET") {
      const user = await this.authenticate(request);
      if (!user) return json({ error: "Authentication required." }, 401);
      const rows = this.sql
        .exec(
          `SELECT id AS _id, cycle, innings, over_no AS over, bucket, state, actual, points, settled_seq AS settledSeq, settled_at AS settledAt, created_at AS createdAt
             FROM predictions WHERE match_id = 'demo' AND user_id = ? ORDER BY created_at DESC LIMIT 100`,
          user.id
        )
        .toArray();
      const settled = rows.filter((r) => r.state === "settled");
      const totalPts = settled.reduce((s, r) => s + Number(r.points || 0), 0);
      const correct = settled.filter((r) => Number(r.points) === 10).length;
      const settledCount = settled.length;
      return json({
        history: rows,
        stats: {
          points: totalPts,
          correct,
          settledCount,
          accuracy: settledCount ? Math.round((100 * correct) / settledCount) : 0
        }
      });
    }

    if (sub === "predictions" && method === "POST") {
      const user = await this.authenticate(request);
      if (!user) return json({ error: "Authentication required." }, 401);
      if (user.role !== "fan") return json({ error: "Fan account required." }, 403);
      if (!checkRollingLimit(this.pickLimits, user.id, 60, 60_000)) {
        return json({ error: "Too many submissions. Try again shortly." }, 429);
      }
      const parsed = await this.readJsonBody(request);
      if (parsed.error) return parsed.error;
      const { innings, over, bucket } = parsed.data;
      if (
        !hasOnlyKeys(parsed.data, ["innings", "over", "bucket"]) ||
        !Number.isInteger(innings) ||
        innings < 1 ||
        innings > 2 ||
        !Number.isInteger(over) ||
        over < 1 ||
        over > this.oversLimit ||
        !BUCKETS.includes(bucket)
      ) {
        return json({ error: "Invalid innings, over or run range." }, 400);
      }
      const ifMatch = request.headers.get("If-Match");
      if (ifMatch !== null && ifMatch !== `"${this.cycle}"`) {
        return json({ error: "Match changed. Choose again." }, 409);
      }
      const open = this.windowFor(this.getLastBall());
      if (!open || open.innings !== innings || open.over !== over) {
        return json({ error: "Prediction window closed. Choose the next over." }, 409);
      }
      const id = crypto.randomUUID();
      try {
        this.sql.exec(
          `INSERT INTO predictions (id, match_id, cycle, innings, over_no, user_id, bucket, state, created_at)
           VALUES (?, 'demo', ?, ?, ?, ?, ?, 'pending', ?)`,
          id,
          this.cycle,
          innings,
          over,
          user.id,
          bucket,
          new Date().toISOString()
        );
        this.trackWrite(2); // row + unique compound index
      } catch (err) {
        if (String(err?.message || err).includes("UNIQUE")) {
          return json({ error: "You already predicted this over." }, 409);
        }
        throw err;
      }
      return json({ prediction: { id, cycle: this.cycle, innings, over, bucket, state: "pending" } }, 201);
    }

    if (sub === "chat" && method === "GET") {
      const sinces = url.searchParams.getAll("since");
      if (sinces.length > 1) return json({ error: "Invalid chat cursor." }, 400);
      if (sinces.length === 0) {
        const rows = this.sql
          .exec("SELECT number, name, text, at FROM chat WHERE match_id = 'demo' ORDER BY number DESC LIMIT 100")
          .toArray()
          .reverse();
        return json({ messages: rows });
      }
      const since = parseNonNegInt(sinces[0]);
      if (since === null) return json({ error: "Invalid chat cursor." }, 400);
      const rows = this.sql
        .exec("SELECT number, name, text, at FROM chat WHERE match_id = 'demo' AND number > ? ORDER BY number ASC LIMIT 100", since)
        .toArray();
      return json({ messages: rows });
    }

    if (sub === "chat" && method === "POST") {
      const user = await this.authenticate(request);
      if (!user) return json({ error: "Authentication required." }, 401);
      const parsed = await this.readJsonBody(request);
      if (parsed.error) return parsed.error;
      const text = typeof parsed.data.text === "string" ? parsed.data.text.trim() : "";
      const requestId = request.headers.get("Idempotency-Key") ?? crypto.randomUUID();
      if (
        !hasOnlyKeys(parsed.data, ["text"]) ||
        !text ||
        Array.from(text).length > 300 ||
        !/^[-\w]{1,80}$/.test(requestId)
      ) {
        return json({ error: "Enter 1–300 characters." }, 400);
      }
      const dup = this.sql
        .exec("SELECT number FROM chat WHERE match_id = 'demo' AND user_id = ? AND request_id = ?", user.id, requestId)
        .toArray();
      if (dup.length) return json({ error: "Already sent. Check chat history." }, 409);

      if (!checkRollingLimit(this.chatLimits, user.id, 5, 10_000)) {
        return json({ error: "Please wait 10 seconds before trying again." }, 429, { "Retry-After": "10" });
      }

      let allowed;
      try {
        allowed = await moderateText(text, this.env);
      } catch {
        return json({ error: "Moderation unavailable. Nothing sent. Try again later." }, 503);
      }
      if (allowed !== true) {
        return json({ error: "Please keep the discussion respectful and rephrase." }, 422);
      }

      const message = {
        number: this.chatHead + 1,
        name: user.name,
        text,
        at: new Date().toISOString()
      };
      try {
        this.sql.exec(
          "INSERT INTO chat (number, match_id, user_id, request_id, name, text, at) VALUES (?, 'demo', ?, ?, ?, ?, ?)",
          message.number,
          user.id,
          requestId,
          message.name,
          message.text,
          message.at
        );
        this.chatHead = message.number;
        this.trackWrite(2); // row + unique idempotency index
      } catch (err) {
        if (String(err?.message || err).includes("UNIQUE")) {
          return json({ error: "Already sent. Check chat history." }, 409);
        }
        throw err;
      }
      this.broadcast({ type: "chat", matchId: "demo", message });
      return json({ message }, 201);
    }

    if (sub === "summary" && method === "GET") {
      const cycleNum = Number(url.searchParams.get("cycle"));
      const innNum = Number(url.searchParams.get("innings"));
      if (!Number.isSafeInteger(cycleNum) || cycleNum < 1 || ![1, 2].includes(innNum)) {
        return json({ error: "Invalid cycle or innings." }, 400);
      }
      const key = `${cycleNum}:${innNum}`;
      const cached = this.sql.exec("SELECT lines_json FROM summaries WHERE key = ?", key).toArray()[0];
      if (cached) {
        return json({ cycle: cycleNum, innings: innNum, lines: JSON.parse(cached.lines_json) });
      }
      // Only current cycle's closed innings is available directly in memory
      const innState = cycleNum === this.cycle ? (innNum === 1 ? this.innings1 : this.innings2) : null;
      if (!innState || !innState.closed) {
        return json({ error: "No completed innings." }, 404);
      }
      const day = new Date().toISOString().slice(0, 10);
      if (this.summaryBudgetDay !== day) {
        this.summaryBudgetDay = day;
        this.summaryBudgetUsed = 0;
      }
      if (this.summaryBudgetUsed >= this.summaryDailyCap || this.writeBudgetUsed >= this.commentaryWriteCap) {
        return json({ cycle: cycleNum, innings: innNum, lines: [] });
      }
      const bat = innState.batters.filter((b) => b.faced).sort((a, b) => b.runs - a.runs)[0];
      const bowl = innState.bowlers.filter((b) => b.attempts).sort((a, b) => b.wickets - a.wickets || a.conceded - b.conceded)[0];
      const ov = `${Math.floor(innState.legal / 6)}.${innState.legal % 6}`;
      const scoreTxt = `${innState.runs}/${innState.wickets} in ${ov} overs.`;
      const figTxt = bowl ? `${bowl.wickets} for ${bowl.conceded}` : "0 for 0";
      const options = [
        [`${innState.batting} finished on ${scoreTxt}`, `Final score for ${innState.batting}: ${scoreTxt}`],
        bat
          ? [`${bat.name} led with ${bat.runs} off ${bat.faced} balls.`, `${bat.name} scored ${bat.runs} runs, including ${bat.sixes} sixes.`]
          : ["No batter faced a ball."],
        bowl
          ? [`${bowl.name} took ${figTxt}.`, `${bowl.name} returned ${figTxt} in ${Math.floor(bowl.legal / 6)}.${bowl.legal % 6} overs.`]
          : ["No bowler delivered a ball."]
      ];
      try {
        this.summaryBudgetUsed += 1;
        const result = await generateGemini(
          "Write a three-line innings recap. Choose one exact sentence from each row, in order. Return only these three lines.",
          options,
          { type: "ARRAY", items: { type: "STRING" } },
          this.env,
          fetch,
          "ask"
        );
        if (!Array.isArray(result) || result.length !== 3 || options.some((row, i) => !row.includes(result[i]))) {
          return json({ cycle: cycleNum, innings: innNum, lines: [] });
        }
        this.sql.exec(
          "INSERT OR REPLACE INTO summaries (key, lines_json, model, created_at) VALUES (?, ?, ?, ?)",
          key,
          JSON.stringify(result),
          this.env.AI_MODEL || "gemini-3.5-flash-lite",
          new Date().toISOString()
        );
        this.trackWrite(1);
        return json({ cycle: cycleNum, innings: innNum, lines: result });
      } catch {
        return json({ cycle: cycleNum, innings: innNum, lines: [] });
      }
    }

    if (sub === "commentary" && method === "GET") {
      // PK-bounded current cycle scan (O(current cycle <= ~125 rows), never scans historical balls)
      const rows = this.sql
        .exec(
          `SELECT cycle, seq, commentary_state AS state, commentary_text AS text, commentary_ready_at AS readyAt, commentary_fallback AS fallback
             FROM balls WHERE seq >= ? AND cycle = ? ORDER BY seq ASC`,
          this.startSeq,
          this.cycle
        )
        .toArray();
      return json({
        cycle: this.cycle,
        lines: rows.map((r) => ({ matchId: "demo", ...r }))
      });
    }

    if (sub === "ask" && method === "POST") {
      const user = await this.authenticate(request);
      if (!user) return json({ error: "Authentication required." }, 401);
      if (!checkRollingLimit(this.askLimits, user.id, 10, 60_000)) {
        return json({ error: "Question limit reached. Try again in a minute." }, 429);
      }
      const parsed = await this.readJsonBody(request);
      if (parsed.error) return parsed.error;
      const question = typeof parsed.data.question === "string" ? parsed.data.question.trim() : "";
      if (!hasOnlyKeys(parsed.data, ["question"]) || !question || question.length > 400) {
        return json({ error: "Enter a question up to 400 characters." }, 400);
      }
      const ifMatch = request.headers.get("If-Match");
      if (ifMatch && ifMatch !== `"${this.cycle}"`) {
        return json({ error: "Match changed. Ask again." }, 409);
      }
      const lang = detectLanguage(question);
      const inn = this.getCurrentInnings();
      const balls = this.sql
        .exec(
          "SELECT data FROM balls WHERE seq >= ? AND cycle = ? AND innings = ? ORDER BY seq ASC",
          this.startSeq,
          this.cycle,
          this.inningsNo
        )
        .toArray()
        .map((r) => JSON.parse(r.data));
      const context = buildFacts(inn, balls, "en");
      const localized = lang === "en" ? null : buildFacts(inn, balls, lang);
      try {
        const line = await answerQuestion(
          question,
          context,
          (lane, sys, input, schema) => generateGemini(sys, input, schema, this.env, fetch, lane),
          localized
        );
        const unavailable = {
          en: REFUSAL,
          hi: "इस सवाल के लिए पर्याप्त मैच डेटा उपलब्ध नहीं है।",
          mix: "Is sawaal ke liye verified match data kaafi nahi hai."
        };
        const suffix =
          lang === "hi"
            ? ` (मैच ${this.cycle}, पारी ${this.inningsNo}, #${this.head})`
            : ` (Match ${this.cycle}, innings ${this.inningsNo}, #${this.head})`;
        const body = lang === "en" ? line : line.replace(/^In this innings: /, "");
        return json({ answer: line === REFUSAL ? unavailable[lang] : body + suffix });
      } catch {
        return json({ error: "Assistant unavailable. Try again shortly." }, 503);
      }
    }

    return json({ error: "Not found." }, 404);
  }

  trackWrite(count = 1, allowCheckpoint = true) {
    const day = new Date().toISOString().slice(0, 10);
    if (this.writeBudgetDay !== day) {
      this.writeBudgetDay = day;
      this.writeBudgetUsed = 0;
      this.writeBudgetCheckpointedAt = 0;
    }
    this.writeBudgetUsed += count;
    // Checkpoint durable count every 200 writes (~160 extra writes/day, 0.16% of 100k limit)
    if (allowCheckpoint && this.writeBudgetUsed - this.writeBudgetCheckpointedAt >= 200) {
      try {
        this.sql.exec(
          "UPDATE meta SET write_budget_day = ?, write_budget_used = ? WHERE id = 1",
          this.writeBudgetDay,
          this.writeBudgetUsed
        );
        this.writeBudgetCheckpointedAt = this.writeBudgetUsed;
        this.writeBudgetUsed += 1;
      } catch {
        // Never break live flow if checkpoint write fails
      }
    }
  }

  async alarm() {
    if (!this.running) return;
    const nowMs = Date.now();
    const at = new Date(nowMs).toISOString();

    let boardChanged = false;
    let committedBall = null;
    let committedCard = null;
    let openAfter = null;
    let lineToPublish = null;

    try {
      const currentInn = this.getCurrentInnings();
      const nextSeq = this.head + 1;
      const outcome = await draw(this.seed, nextSeq, currentInn.freeHit);

      this.ctx.storage.transactionSync(() => {
        const scored = score(currentInn, outcome, nextSeq, at);
        committedBall = scored.ball;
        committedCard = scorecard(scored.state);
        const fb = fallbackLine(committedBall);

        // Write #1 of 2 on normal ticks: single INSERT into balls (PK seq only, zero secondary indexes)
        this.sql.exec(
          `INSERT INTO balls (seq, cycle, innings, over_no, delivery, data, commentary_state, commentary_fallback)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
          committedBall.seq,
          committedBall.cycle,
          committedBall.innings,
          committedBall.over,
          committedBall.delivery,
          JSON.stringify(committedBall),
          fb
        );
        this.trackWrite(1);

      this.head = committedBall.seq;
      this.lastBallAt = at;
      this.dueAt = nowMs + this.tickMs;
      this.lastBallsCache.push({ type: "ball", ...committedBall });
      if (this.lastBallsCache.length > 6) this.lastBallsCache.shift();
      this.pendingCommentary.push({
        seq: committedBall.seq,
        cycle: committedBall.cycle,
        attempts: 0,
        fallback: fb,
        atMs: nowMs
      });
      lineToPublish = {
        matchId: "demo",
        cycle: committedBall.cycle,
        seq: committedBall.seq,
        state: "pending",
        text: null,
        readyAt: null,
        fallback: fb
      };

      // Update in-memory innings state
      if (this.inningsNo === 1) this.innings1 = scored.state;
      else this.innings2 = scored.state;

      // Atomic prediction settlement at over / innings end (only writes when predictions exist!)
      if (closesOver(committedBall)) {
        const pending = this.sql
          .exec(
            "SELECT id, bucket FROM predictions WHERE match_id = 'demo' AND cycle = ? AND innings = ? AND over_no = ? AND state = 'pending'",
            committedBall.cycle,
            committedBall.innings,
            committedBall.over
          )
          .toArray();
        if (pending.length) {
          // PK-bounded over scan (at most 40 recent rows even with 1M+ historical balls)
          const overLower = Math.max(this.startSeq, this.head - 40);
          const sumRow = this.sql
            .exec(
              "SELECT data FROM balls WHERE seq >= ? AND cycle = ? AND innings = ? AND over_no = ?",
              overLower,
              committedBall.cycle,
              committedBall.innings,
              committedBall.over
            )
            .toArray();
          const totalRuns = sumRow.reduce((acc, r) => acc + JSON.parse(r.data).total, 0);
          for (const pr of pending) {
            const pts = calcPoints(pr.bucket, totalRuns);
            this.sql.exec(
              "UPDATE predictions SET state = 'settled', actual = ?, points = ?, settled_seq = ?, settled_at = ? WHERE id = ?",
              totalRuns,
              pts,
              committedBall.seq,
              at,
              pr.id
            );
            this.trackWrite(1);
          }
          this.lbVersion = committedBall.seq;
          this.lbCache = null;
          boardChanged = true;
        }
        if (committedBall.endsInnings) {
          this.sql.exec(
            "UPDATE predictions SET state = 'void', settled_seq = ?, settled_at = ? WHERE match_id = 'demo' AND cycle = ? AND innings = ? AND over_no > ? AND state = 'pending'",
            committedBall.seq,
            at,
            committedBall.cycle,
            committedBall.innings,
            committedBall.over
          );
        }
      }

      // Handle innings/cycle transitions (meta written ONLY on transition — not on normal ticks!)
      if (committedBall.endsCycle) {
        this.previous = {
          cycle: this.cycle,
          result: result(scored.state),
          endSeq: committedBall.seq
        };
        this.cycle += 1;
        this.inningsNo = 1;
        this.startSeq = committedBall.seq + 1;
        this.seed = crypto.randomUUID();
        this.firstBat = this.cycle % 2 === 1 ? teams[0].id : teams[1].id;
        this.innings1 = newInnings(
          { matchId: "demo", cycle: this.cycle, oversLimit: this.oversLimit, teams, firstBat: this.firstBat },
          1,
          null
        );
        this.innings2 = null;
        this.lastBallsCache = [];
        this.lbCache = null;
        this.persistMeta();
      } else if (committedBall.endsInnings) {
        this.inningsNo = 2;
        this.innings2 = newInnings(
          { matchId: "demo", cycle: this.cycle, oversLimit: this.oversLimit, teams, firstBat: this.firstBat },
          2,
          scored.state.runs + 1
        );
        this.persistMeta();
      }

      openAfter = this.windowFor(committedBall.endsInnings ? null : committedBall);
      });
    } catch (err) {
      // Self-healing: reschedule after transient errors; if setAlarm() itself fails (e.g. quota exhaustion),
      // mark alarmNeedsRecovery so the first request after UTC reset re-arms the alarm cleanly.
      console.warn("Simulator tick failed; rescheduling", String(err?.message || err));
      if (this.running) {
        try {
          await this.ctx.storage.setAlarm(Date.now() + Math.max(this.tickMs, 5000));
          this.trackWrite(1);
          this.alarmNeedsRecovery = false;
        } catch {
          this.alarmNeedsRecovery = true;
        }
      }
      return;
    }

    // Write #2 of 2: schedule next alarm immediately after commit
    try {
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 100, nowMs + this.tickMs));
      this.trackWrite(1);
      this.alarmNeedsRecovery = false;
    } catch {
      this.alarmNeedsRecovery = true;
    }

    // Broadcast live delivery with consistent card & open window
    this.broadcast({ type: "ball", ...committedBall, card: committedCard, open: openAfter });
    this.broadcast({ type: "commentary", matchId: "demo", line: lineToPublish });
    if (boardChanged) {
      this.broadcast({ type: "leaderboard", matchId: "demo", ...this.computeRankings(committedBall.cycle) });
    }

    // Trigger bounded async Gemini commentary batch when ready
    if (this.env.GEMINI_API_KEY && !this.commentaryBusy && nowMs - this.commentaryLastCheck >= 3000) {
      this.commentaryLastCheck = nowMs;
      this.ctx.waitUntil(this.runCommentaryBatch());
    }
  }

  async runCommentaryBatch() {
    if (this.commentaryBusy || !commentaryAvailable()) return;
    this.commentaryBusy = true;
    try {
      // O(1) in-memory expiration: retire work older than latest 96 balls by exact PK
      const expireAt = this.head - COMMENTARY_WINDOW;
      const stale = [];
      const active = [];
      for (const item of this.pendingCommentary) {
        if (item.seq <= expireAt) stale.push(item);
        else active.push(item);
      }
      this.pendingCommentary = active;
      for (const r of stale) {
        this.sql.exec(
          "UPDATE balls SET commentary_state = 'unavailable' WHERE seq = ?",
          r.seq
        );
        this.trackWrite(1);
        if (r.cycle === this.cycle) {
          this.broadcast({
            type: "commentary",
            matchId: "demo",
            line: { matchId: "demo", cycle: r.cycle, seq: r.seq, state: "unavailable", text: null, readyAt: null, fallback: r.fallback }
          });
        }
      }

      // Zero SQLite reads on idle ticks until batch is full or fillMs elapsed
      const batch = this.pendingCommentary.filter((item) => item.attempts < 3).slice(0, COMMENTARY_BATCH_SIZE);
      if (!batch.length) return;
      if (batch.length < COMMENTARY_BATCH_SIZE && Date.now() - batch[0].atMs < COMMENTARY_FILL_MS) {
        return;
      }

      const day = new Date().toISOString().slice(0, 10);
      if (this.aiBudgetDay !== day) {
        this.aiBudgetDay = day;
        this.aiBudgetUsed = 0;
      }
      if (this.aiBudgetUsed >= this.commentaryLimit) {
        return;
      }
      // Safe quota guard: reserve remaining daily writes for live balls, alarms, predictions & chat
      if (this.writeBudgetUsed >= this.commentaryWriteCap) {
        return;
      }
      this.aiBudgetUsed += 1;
      this.persistMeta(); // already calls trackWrite(1)

      // Exact PK lookup of ONLY the batch seqs (<= 32 rows read, O(1) at any DB size!)
      const placeholders = batch.map(() => "?").join(",");
      const rows = this.sql
        .exec(
          `SELECT seq, cycle, data, commentary_attempts AS attempts, commentary_fallback AS fallback
             FROM balls WHERE seq IN (${placeholders}) ORDER BY seq ASC`,
          ...batch.map((b) => b.seq)
        )
        .toArray();
      if (!rows.length) return;

      const facts = rows.map((r) => commentaryFact(JSON.parse(r.data)));
      let result = [];
      try {
        result = await generateGemini(
          `Rows are [seq,Bowler,Striker,outcome]. ${COMMENTARY_PROMPT}`,
          facts,
          COMMENTARY_SCHEMA,
          this.env,
          fetch,
          "commentary"
        );
      } catch {
        result = [];
      }

      const readyAt = new Date().toISOString();
      const finishedSeqs = new Set();
      const attemptBump = new Map();
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const f = facts[i];
        const candidates = Array.isArray(result) ? result.filter((x) => x?.seq === r.seq) : [];
        const text = candidates[0]?.text;
        const ok = candidates.length === 1 && isGroundedCommentary(f, text);
        if (ok) {
          this.sql.exec(
            "UPDATE balls SET commentary_state = 'ready', commentary_text = ?, commentary_ready_at = ?, commentary_model = ?, commentary_attempts = commentary_attempts + 1 WHERE seq = ?",
            text,
            readyAt,
            this.env.AI_MODEL || "gemini-3.5-flash-lite",
            r.seq
          );
          this.trackWrite(1);
          finishedSeqs.add(r.seq);
          if (r.cycle === this.cycle) {
            this.broadcast({
              type: "commentary",
              matchId: "demo",
              line: { matchId: "demo", cycle: r.cycle, seq: r.seq, state: "ready", text, readyAt, fallback: r.fallback }
            });
          }
        } else {
          const nextAttempts = r.attempts + 1;
          const nextState = nextAttempts >= 3 ? "unavailable" : "delayed";
          this.sql.exec(
            "UPDATE balls SET commentary_state = ?, commentary_attempts = commentary_attempts + 1 WHERE seq = ?",
            nextState,
            r.seq
          );
          this.trackWrite(1);
          if (nextAttempts >= 3) finishedSeqs.add(r.seq);
          else attemptBump.set(r.seq, nextAttempts);
        }
      }
      this.pendingCommentary = this.pendingCommentary
        .filter((item) => !finishedSeqs.has(item.seq))
        .map((item) => (attemptBump.has(item.seq) ? { ...item, attempts: attemptBump.get(item.seq) } : item));
    } finally {
      this.commentaryBusy = false;
    }
  }

  async webSocketMessage(ws, message) {
    if (message === "ping") {
      ws.send(JSON.stringify({ type: "pong", serverTs: Date.now() }));
      return;
    }
    try {
      ws.close(1008, "Read-only socket");
    } catch {
      // Ignore
    }
  }

  async webSocketClose(ws, code, reason) {
    try {
      const safe = code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 ? code : 1000;
      ws.close(safe, reason || "");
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
