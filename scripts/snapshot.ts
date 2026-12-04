// Run: node scripts/snapshot.ts > snapshot.json   (used by .github/workflows/snapshot.yml)
import { crawl, jupPositions } from "../src/lib/data.ts";

const t = Date.now();
const [s, jup] = await Promise.all([crawl(400, 2), jupPositions().catch((e) => { console.error("jupiter failed:", e); return null; })]);
if (jup) { s.positions.push(...jup); s.jup = { positions: jup.length, at: Date.now() }; } // Jupiter failing never blocks the Pacifica snapshot
console.error(`jupiter: ${jup?.length ?? "failed"} positions; ${s.accounts} accounts ok, ${s.failed} failed, ${s.positions.length} positions, ${Math.round((Date.now() - t) / 1000)}s`);
if (s.accounts < 100) { console.error("too few accounts loaded, not publishing"); process.exit(1); }
console.log(JSON.stringify(s));
