// Run: node scripts/snapshot.ts > snapshot.json   (used by .github/workflows/snapshot.yml)
import { crawl, jupPositions, SNAPSHOT, type Position, type Snapshot } from "../src/lib/data.ts";

const t = Date.now();
const [s, jup] = await Promise.all([crawl(400, 2), jupPositions().catch((e) => { console.error("jupiter failed:", e); return null; })]);
if (jup) { s.positions.push(...jup); s.jup = { positions: jup.length, at: Date.now() }; } // Jupiter failing never blocks the Pacifica snapshot
else {
  // Keep the last good Jupiter positions (and their time, shown in the UI) instead of silently dropping them.
  const prev: Snapshot | null = await fetch(SNAPSHOT, { signal: AbortSignal.timeout(15000) }).then((r) => r.json()).catch(() => null);
  const old = (prev?.positions ?? []).filter((p: Position) => p.venue === "jupiter");
  if (old.length && prev?.jup?.at) { s.positions.push(...old); s.jup = { positions: old.length, at: prev.jup.at }; console.error(`jupiter failed: kept ${old.length} positions from ${new Date(prev.jup.at).toISOString()}`); }
}
console.error(`jupiter: ${jup?.length ?? "failed"} positions; ${s.accounts} accounts ok, ${s.failed} failed, ${s.positions.length} positions, ${Math.round((Date.now() - t) / 1000)}s`);
if (s.accounts < 100) { console.error("too few accounts loaded, not publishing"); process.exit(1); }
console.log(JSON.stringify(s));
