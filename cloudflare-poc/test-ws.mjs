// Usage: node test-ws.mjs https://krikbuzz-live-poc.<subdomain>.workers.dev
const base = (process.argv[2] || "http://127.0.0.1:8787").replace(/\/$/, "");
const wsBase = base.replace(/^http/, "ws");

function openAndCollect(since, waitMs) {
  return new Promise((resolve, reject) => {
    const received = [];
    const ws = new WebSocket(`${wsBase}/ws?since=${since}`);
    const timer = setTimeout(() => {
      ws.close(1000, "done");
    }, waitMs);

    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "delivery" || msg.type === "replay") {
        received.push(msg);
      }
      if (msg.type === "hello") {
        console.log(`[since=${since}] hello head=${msg.head} replayCount=${msg.replayCount}`);
      }
    });
    ws.addEventListener("close", () => {
      clearTimeout(timer);
      resolve(received);
    });
    ws.addEventListener("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

const first = await openAndCollect(0, 10000);
const seqs1 = first.map((e) => e.seq);
const lastSeq = seqs1.length ? Math.max(...seqs1) : 0;
console.log("Phase 1 received seqs:", seqs1);

console.log("Waiting 7s disconnected to verify unattended alarms...");
await new Promise((r) => setTimeout(r, 7000));

const second = await openAndCollect(lastSeq, 7000);
const seqs2 = second.map((e) => e.seq);
console.log("Phase 2 replayed+live seqs:", seqs2);

const contiguous = seqs2.every((s, i) => (i === 0 ? s === lastSeq + 1 : s === seqs2[i - 1] + 1));
console.log("Contiguous replay check:", contiguous ? "PASS" : "FAIL");
process.exit(contiguous && seqs2.length > 0 ? 0 : 1);
