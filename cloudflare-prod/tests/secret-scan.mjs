import fs from "node:fs";
import path from "node:path";

const pats = [
  /AIza[0-9A-Za-z_-]{30,}/,
  /sk-[0-9A-Za-z]{20,}/,
  /ghp_[0-9A-Za-z]{30,}/,
  /mongodb\+srv:\/\/[^@\s"'<>]+:[^@\s"'<>]+@/
];
const skip = new Set(["node_modules", ".wrangler", ".git", "dist", ".local"]);
const hits = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (/\.(js|mjs|jsx|ts|tsx|json|toml|md|yml|yaml|example)$/i.test(e.name)) {
      const t = fs.readFileSync(f, "utf8");
      for (const p of pats) {
        if (p.test(t)) hits.push(`${f} matches ${p}`);
      }
    }
  }
};
walk(".");
console.log(JSON.stringify({ secretHits: hits.length, hits }, null, 2));
