// Run: node src/lib/wall.check.ts  (Node 22.6+ strips types)
import assert from "node:assert";
import { absorb, bins, jupLiq, liquidated, live, risk, wall } from "./wall.ts";

const ps = [
  { symbol: "SOL", side: "long" as const, size: 100, liq: 60 },   // hit at -10% (mark 66.66 -> 59.99)
  { symbol: "SOL", side: "long" as const, size: 10, liq: 50 },    // only at -25%
  { symbol: "SOL", side: "long" as const, size: 5, liq: null },   // cannot be liquidated by price
  { symbol: "SOL", side: "short" as const, size: 20, liq: 70 },   // hit at +5%
  { symbol: "ETH", side: "long" as const, size: 1, liq: 2000 },   // other market
  { symbol: "SOL", side: "short" as const, size: 50, liq: 61 },   // impossible: short with liq below mark (stale/cross data)
  { symbol: "SOL", side: "long" as const, size: 50, liq: 67 },    // impossible: long with liq above mark
  { symbol: "SOL", side: "long" as const, size: 1, liq: 66.5 },   // within 0.5% of mark: bin 0
];
const mark = 66.66; // -10% = 59.994, just below the 60 liquidation

assert.deepEqual(liquidated(ps, "SOL", mark, 60), { usd: 6066.5, count: 2 });
assert.deepEqual(liquidated(ps, "SOL", mark, 50), { usd: 6566.5, count: 3 });
assert.deepEqual(liquidated(ps, "SOL", mark, 70.1), { usd: 1400, count: 1 });
assert.deepEqual(liquidated(ps, "SOL", mark, 66), { usd: 66.5, count: 1 });
assert.deepEqual(liquidated(ps, "SOL", mark, 66.6), { usd: 0, count: 0 });

const book = { bids: [{ price: 66, usd: 1000 }, { price: 61, usd: 2000 }, { price: 55, usd: 5000 }], asks: [{ price: 68, usd: 700 }, { price: 72, usd: 900 }] };
assert.equal(absorb(book, mark, 60), 3000);
assert.equal(absorb(book, mark, 70), 700);
// Upper bound: bids above mark / asks below mark (e.g. another venue's crossed book) do not count.
const crossed = { bids: [{ price: 70, usd: 999 }, ...book.bids], asks: [{ price: 60, usd: 999 }, ...book.asks] };
assert.equal(absorb(crossed, mark, 60), 3000);
assert.equal(absorb(crossed, mark, 70), 700);
assert.equal(absorb({ bids: [{ price: 66.7, usd: 10 }], asks: [{ price: 66.6, usd: 20 }] }, mark, 60), 10); // touch level a tick past mark still counts
assert.equal(absorb({ bids: [], asks: [{ price: 66.6, usd: 20 }] }, mark, 70), 20);
// Side filter
assert.equal(live(ps[5], mark), false);
assert.equal(live(ps[6], mark), false);
assert.equal(live(ps[0], mark), true);

const rows = wall(ps, "SOL", mark, book, [-10, 5]);
assert.equal(rows[0].liqUsd, 6066.5);
assert.equal(risk(rows[0].liqUsd, rows[0].bookUsd), "high");
assert.equal(risk(5000, 50000), "low");
assert.equal(risk(5000, 10000), "medium");
assert.equal(risk(5000, 0), "high");
assert.equal(risk(5000, null), "unknown"); // failed book is not an alarm
assert.equal(risk(10, null), "none");
assert.equal(wall(ps, "SOL", mark, null, [-10])[0].bookUsd, null);
const bs = bins(ps, "SOL", mark, 30);
assert.equal(bs.find((b) => b.pct === -10)!.longUsd, 6000);
assert.equal(bs.find((b) => b.pct === -25)!.longUsd, 500);
assert.equal(bs.find((b) => b.pct === 5)!.shortUsd, 1400);
assert.equal(bs.find((b) => b.pct === 0)!.longUsd, 66.5);
assert.equal(bs.reduce((s, b) => s + b.longUsd + b.shortUsd, 0), 7966.5); // ETH, null-liq and impossible sides excluded
// Jupiter: real SOL long 11PjsYs6...ncN read on-chain 2026-12-04; Jupiter's own API showed liquidationPrice 29.94.
const jl = jupLiq("long", 143.486464, 16.755624, 15.224968, 1.919773);
assert.ok(Math.abs(jl! - 29.94) < 0.05, `jupLiq long ${jl}`);
assert.ok(Math.abs(jupLiq("short", 100, 1000, 100, 0)! - 109.74) < 1e-9); // 100 + (100 - 0.6 - 0 - 2) * 100 / 1000
assert.equal(jupLiq("long", 100, 1000, 1100, 0), null); // collateral above size: cannot be liquidated by price
console.log("wall ok");
