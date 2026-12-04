// Run: node src/lib/wall.check.ts  (Node 22.6+ strips types)
import assert from "node:assert";
import { absorb, bins, liquidated, risk, wall } from "./wall.ts";

const ps = [
  { symbol: "SOL", side: "long" as const, size: 100, liq: 60 },   // hit at -10% (mark 66.66 -> 59.99)
  { symbol: "SOL", side: "long" as const, size: 10, liq: 50 },    // only at -25%
  { symbol: "SOL", side: "long" as const, size: 5, liq: null },   // cannot be liquidated by price
  { symbol: "SOL", side: "short" as const, size: 20, liq: 70 },   // hit at +5%
  { symbol: "ETH", side: "long" as const, size: 1, liq: 2000 },   // other market
];
const mark = 66.66; // -10% = 59.994, just below the 60 liquidation

assert.deepEqual(liquidated(ps, "SOL", mark, 60), { usd: 6000, count: 1 });
assert.deepEqual(liquidated(ps, "SOL", mark, 50), { usd: 6500, count: 2 });
assert.deepEqual(liquidated(ps, "SOL", mark, 70.1), { usd: 1400, count: 1 });
assert.deepEqual(liquidated(ps, "SOL", mark, 66), { usd: 0, count: 0 });

const book = { bids: [{ price: 66, usd: 1000 }, { price: 61, usd: 2000 }, { price: 55, usd: 5000 }], asks: [{ price: 68, usd: 700 }, { price: 72, usd: 900 }] };
assert.equal(absorb(book, mark, 60), 3000);
assert.equal(absorb(book, mark, 70), 700);

const rows = wall(ps, "SOL", mark, book, [-10, 5]);
assert.equal(rows[0].liqUsd, 6000);
assert.equal(rows[0].ratio, 2);
assert.equal(risk(rows[0].ratio, rows[0].liqUsd), "high");
assert.equal(risk(0.1, 5000), "low");
assert.equal(risk(0.5, 5000), "medium");
assert.equal(risk(null, 10), "none");
const bs = bins(ps, "SOL", mark, 30);
assert.equal(bs.find((b) => b.pct === -10)!.longUsd, 6000);
assert.equal(bs.find((b) => b.pct === -25)!.longUsd, 500);
assert.equal(bs.find((b) => b.pct === 5)!.shortUsd, 1400);
assert.equal(bs.reduce((s, b) => s + b.longUsd + b.shortUsd, 0), 7900); // ETH and null-liq excluded
console.log("wall ok");
