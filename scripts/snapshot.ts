// Run: node scripts/snapshot.ts > snapshot.json   (used by .github/workflows/snapshot.yml)
import { crawl } from "../src/lib/data.ts";

const t = Date.now();
const s = await crawl(400, 2);
console.error(`${s.accounts} accounts ok, ${s.failed} failed, ${s.positions.length} positions, ${Math.round((Date.now() - t) / 1000)}s`);
if (s.accounts < 100) { console.error("too few accounts loaded, not publishing"); process.exit(1); }
console.log(JSON.stringify(s));
