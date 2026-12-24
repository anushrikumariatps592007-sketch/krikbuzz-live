// Deterministic cricket engine ported verbatim from server/src/simulator/cricket.js
// Uses Web Crypto SHA-256 so it runs natively on Cloudflare Workers with zero Node deps.

export const teams = [
  {
    id: "DEL",
    name: "Delhi Falcons",
    players: [
      "Ishan Rao", "Arnav Shah", "Veer Nair", "Rohan Das", "Karan Jain", "Neil Bose",
      "Manav Gill", "Kabir Roy", "Aryan Kapoor", "Yash Kumar", "Aman Sen"
    ]
  },
  {
    id: "MUM",
    name: "Mumbai Tides",
    players: [
      "Dev Menon", "Abir Patel", "Rishi Iyer", "Nikhil Kale", "Dhruv Singh", "Jay Verma",
      "Rehan Ali", "Samar Joshi", "Arjun Sethi", "Adil Khan", "Varun Bhat"
    ]
  }
];

export const overs = (legal) => `${Math.floor(legal / 6)}.${legal % 6}`;
export const rate = (runs, balls, factor = 6) =>
  balls ? Number(((runs * factor) / balls).toFixed(2)) : null;

export function newInnings(cycle, innings, target = null) {
  const first = cycle.firstBat === cycle.teams[0].id ? 0 : 1;
  const side = innings === 1 ? first : 1 - first;
  const batting = cycle.teams[side];
  const bowling = cycle.teams[1 - side];
  return {
    matchId: cycle.matchId,
    cycle: cycle.cycle,
    innings,
    batting: batting.id,
    bowling: bowling.id,
    target,
    limit: cycle.oversLimit * 6,
    runs: 0,
    wickets: 0,
    legal: 0,
    extras: 0,
    wides: 0,
    noBalls: 0,
    striker: 0,
    partner: 1,
    next: 2,
    bowler: 0,
    freeHit: false,
    closed: false,
    batters: batting.players.map((name) => ({ name, runs: 0, faced: 0, fours: 0, sixes: 0, out: false })),
    bowlers: bowling.players.slice(-5).map((name) => ({ name, legal: 0, conceded: 0, wickets: 0, attempts: 0 }))
  };
}

// Retries draw exactly the same outcome for the same persisted seed and sequence.
export async function draw(seed, seq, freeHit) {
  const data = new TextEncoder().encode(`${seed}:${seq}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const n = view.getUint32(0, false) % 100;
  if (n < 3) return { wide: true };
  if (n < 5) return { noBall: true, bat: [0, 1, 2, 3, 4, 6][bytes[4] % 6] };
  if (n < 10 && !freeHit) return { dismissal: bytes[4] % 2 ? "caught" : "bowled" };
  return { bat: n < 38 ? 0 : n < 72 ? 1 : n < 82 ? 2 : n < 84 ? 3 : n < 95 ? 4 : 6 };
}

export function score(previous, outcome, seq, at) {
  if (previous.closed) throw Error("Innings already closed");
  const { bat = 0, wide = false, noBall = false, dismissal = null } = outcome;
  const legal = !wide && !noBall;
  if (
    ![0, 1, 2, 3, 4, 6].includes(bat) ||
    (wide && (noBall || bat)) ||
    (dismissal && (!legal || bat || previous.freeHit || !["bowled", "caught"].includes(dismissal)))
  ) {
    throw Error("Invalid delivery");
  }

  const s = structuredClone(previous);
  const batter = s.batters[s.striker];
  const bowler = s.bowlers[s.bowler];
  const extras = Number(!legal);
  const total = bat + extras;
  const ball = {
    matchId: s.matchId,
    cycle: s.cycle,
    innings: s.innings,
    seq,
    at,
    over: Math.floor(s.legal / 6) + 1,
    delivery: (s.legal % 6) + 1,
    striker: batter.name,
    nonStriker: s.batters[s.partner].name,
    bowler: bowler.name,
    bat,
    extras,
    total,
    legal,
    dismissal,
    extraType: wide ? "wide" : noBall ? "noBall" : "none",
    freeHit: s.freeHit
  };

  s.runs += total;
  s.extras += extras;
  s.wides += Number(wide);
  s.noBalls += Number(noBall);
  s.legal += Number(legal);
  s.freeHit = noBall || (wide && s.freeHit);
  batter.runs += bat;
  batter.faced += Number(!wide);
  batter.fours += Number(bat === 4);
  batter.sixes += Number(bat === 6);
  bowler.attempts++;
  bowler.legal += Number(legal);
  bowler.conceded += total;
  if (dismissal) {
    batter.out = true;
    bowler.wickets++;
    s.wickets++;
  }

  s.closed = s.legal === s.limit || s.wickets === 10 || (s.target !== null && s.runs >= s.target);
  if (!s.closed) {
    if (dismissal) s.striker = s.next++;
    if (bat % 2) [s.striker, s.partner] = [s.partner, s.striker];
    if (legal && s.legal % 6 === 0) {
      [s.striker, s.partner] = [s.partner, s.striker];
      s.bowler = (s.bowler + 1) % s.bowlers.length;
    }
  }
  ball.score = { runs: s.runs, wickets: s.wickets, legal: s.legal };
  ball.endsInnings = s.closed;
  ball.endsCycle = s.closed && s.innings === 2;
  return { state: s, ball };
}

export function result(s) {
  if (!s.closed || s.innings !== 2) throw Error("Match still live");
  if (s.runs >= s.target) return { winner: s.batting, margin: 10 - s.wickets, unit: "wickets" };
  if (s.runs === s.target - 1) return { winner: null, margin: 0, unit: "tie" };
  return { winner: s.bowling, margin: s.target - 1 - s.runs, unit: "runs" };
}

export function scorecard(s) {
  return {
    ...s,
    overs: overs(s.legal),
    runRate: rate(s.runs, s.legal),
    batters: s.batters.slice(0, s.next).map((b, i) => ({
      ...b,
      striker: !s.closed && i === s.striker,
      strikeRate: rate(b.runs, b.faced, 100)
    })),
    bowlers: s.bowlers
      .map((b, i) => ({
        ...b,
        current: !s.closed && i === s.bowler,
        overs: overs(b.legal),
        economy: rate(b.conceded, b.legal)
      }))
      .filter((b) => b.attempts || b.current)
  };
}

export function fallbackLine(ball) {
  const outcome = ball.dismissal
    ? `out ${ball.dismissal}`
    : ball.extraType === "wide"
      ? "a wide"
      : ball.extraType === "noBall"
        ? `a no-ball plus ${ball.bat} off the bat`
        : ["a dot ball", "a single", "two runs", "three runs", "four runs", null, "six runs"][ball.bat];
  return `${ball.bowler} to ${ball.striker}: ${outcome}.`;
}
