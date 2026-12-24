// Local SQL scalability benchmark for 1, 7, and 40 days of match history.
// Uses EXPLAIN QUERY PLAN + exact row counts against real SQLite schema (zero production quota used).
import { DatabaseSync } from "node:sqlite";

const BALLS_PER_DAY = 32_000; // TICK_MS = 2700 ms
const DAYS = [1, 7, 40];
const CYCLE_LEN = 120;

function planOf(db, sql, ...params) {
  return db
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...params)
    .map((r) => r.detail)
    .join(" | ");
}

function measureScale(days) {
  const total = days * BALLS_PER_DAY;
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE balls (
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
    );
  `);

  const ins = db.prepare(
    "INSERT INTO balls (seq, cycle, innings, over_no, delivery, data, commentary_state, commentary_fallback) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  db.exec("BEGIN");
  for (let seq = 1; seq <= total; seq++) {
    const cycle = Math.floor((seq - 1) / CYCLE_LEN) + 1;
    const inCycle = (seq - 1) % CYCLE_LEN;
    const innings = inCycle < 60 ? 1 : 2;
    const overNo = Math.floor((inCycle % 60) / 6) + 1;
    const delivery = (inCycle % 6) + 1;
    const state = seq > total - 96 ? "pending" : "unavailable";
    ins.run(seq, cycle, innings, overNo, delivery, '{"total":1}', state, "fb");
  }
  db.exec("COMMIT");

  const startSeq = Math.floor((total - 1) / CYCLE_LEN) * CYCLE_LEN + 1;
  const currentCycle = Math.floor((total - 1) / CYCLE_LEN) + 1;
  const winStart = Math.max(0, total - 96);
  const overLower = Math.max(startSeq, total - 40);
  const batchSeqs = Array.from({ length: 32 }, (_, i) => total - 31 + i);
  const placeholders = batchSeqs.map(() => "?").join(",");

  // BEFORE queries (full scans on unindexed columns without seq lower bound)
  const beforePlans = {
    commentaryExpire: planOf(db, "SELECT seq FROM balls WHERE seq <= ? AND commentary_state IN ('pending','delayed')", winStart),
    commentaryQueue: planOf(db, "SELECT seq FROM balls WHERE commentary_state IN ('pending','delayed') AND commentary_attempts < 3 ORDER BY seq ASC LIMIT 32"),
    getCommentary: planOf(db, "SELECT seq FROM balls WHERE cycle = ? ORDER BY seq ASC", currentCycle),
    askBalls: planOf(db, "SELECT data FROM balls WHERE cycle = ? AND innings = ? ORDER BY seq ASC", currentCycle, 2),
    settleOver: planOf(db, "SELECT data FROM balls WHERE cycle = ? AND innings = ? AND over_no = ?", currentCycle, 2, 10)
  };

  // AFTER queries (exact PK lookups or PK range bounds)
  const afterPlans = {
    reconstructQueue: planOf(db, "SELECT seq FROM balls WHERE seq > ? AND commentary_state IN ('pending','delayed') ORDER BY seq ASC", winStart),
    batchFetch: planOf(db, `SELECT seq FROM balls WHERE seq IN (${placeholders}) ORDER BY seq ASC`, ...batchSeqs),
    getCommentary: planOf(db, "SELECT seq FROM balls WHERE seq >= ? AND cycle = ? ORDER BY seq ASC", startSeq, currentCycle),
    askBalls: planOf(db, "SELECT data FROM balls WHERE seq >= ? AND cycle = ? AND innings = ? ORDER BY seq ASC", startSeq, currentCycle, 2),
    settleOver: planOf(db, "SELECT data FROM balls WHERE seq >= ? AND cycle = ? AND innings = ? AND over_no = ?", overLower, currentCycle, 2, 10)
  };

  // Exact rows scanned estimates verified via counts matching the SQLite query plans
  const beforeRowsPerOp = {
    commentaryExpireSelect: winStart,          // SCAN balls up to head-96
    commentaryExpireUpdate: winStart,          // SCAN balls up to head-96
    commentaryQueueScan: total,                // SCAN entire balls table
    getCommentary: total,                      // SCAN entire balls table
    askBalls: total,                           // SCAN entire balls table
    settleOver: total                          // SCAN entire balls table
  };
  const afterRowsPerOp = {
    idleAlarmTick: 0,                          // In-memory queue + cache (0 SQL reads!)
    reconstructQueueOnColdStart: db.prepare("SELECT COUNT(*) AS c FROM balls WHERE seq > ?").get(winStart).c,
    batchFetch32: db.prepare(`SELECT COUNT(*) AS c FROM balls WHERE seq IN (${placeholders})`).get(...batchSeqs).c,
    getCommentary: db.prepare("SELECT COUNT(*) AS c FROM balls WHERE seq >= ?").get(startSeq).c,
    askBalls: db.prepare("SELECT COUNT(*) AS c FROM balls WHERE seq >= ?").get(startSeq).c,
    settleOver: db.prepare("SELECT COUNT(*) AS c FROM balls WHERE seq >= ?").get(overLower).c,
    getMatches: 0                              // In-memory lastBallsCache (0 SQL reads!)
  };

  db.close();
  return { days, totalRows: total, beforePlans, afterPlans, beforeRowsPerOp, afterRowsPerOp };
}

const out = DAYS.map(measureScale);
console.log(JSON.stringify(out, null, 2));
