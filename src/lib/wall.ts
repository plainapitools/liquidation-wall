// Pure liquidation-wall math (no network), shared by API, UI and checks.

export type Pos = { symbol: string; side: "long" | "short"; size: number; liq: number | null };
export type Lvl = { price: number; usd: number };

/** USD force-sold (longs) or force-bought (shorts) if price moves from `mark` to `to`. */
export function liquidated(ps: Pos[], symbol: string, mark: number, to: number): { usd: number; count: number } {
  let usd = 0, count = 0;
  for (const p of ps) {
    if (p.symbol !== symbol || p.liq == null) continue;
    const hit = to < mark ? p.side === "long" && p.liq >= to && p.liq < mark : p.side === "short" && p.liq <= to && p.liq > mark;
    if (hit) { usd += p.size * p.liq; count++; }
  }
  return { usd, count };
}

/** Resting liquidity between `mark` and `to`: bids if price falls, asks if it rises. */
export function absorb(book: { bids: Lvl[]; asks: Lvl[] }, mark: number, to: number): number {
  const side = to < mark ? book.bids.filter((l) => l.price >= to) : book.asks.filter((l) => l.price <= to);
  return side.reduce((s, l) => s + l.usd, 0);
}

export type Row = { movePct: number; price: number; liqUsd: number; liqCount: number; bookUsd: number; ratio: number | null };

/** The wall: one row per move step, cumulative from the mark. */
export function wall(ps: Pos[], symbol: string, mark: number, book: { bids: Lvl[]; asks: Lvl[] }, steps = [-20, -15, -10, -7, -5, -3, -2, -1, 1, 2, 3, 5, 7, 10, 15, 20]): Row[] {
  return steps.map((movePct) => {
    const price = mark * (1 + movePct / 100);
    const l = liquidated(ps, symbol, mark, price);
    const bookUsd = absorb(book, mark, price);
    return { movePct, price, liqUsd: l.usd, liqCount: l.count, bookUsd, ratio: bookUsd > 0 ? l.usd / bookUsd : null };
  });
}

/** Risk label from liquidations vs resting book in the same range. */
export function risk(ratio: number | null, liqUsd: number): "none" | "low" | "medium" | "high" {
  if (liqUsd < 1000) return "none";
  if (ratio == null || ratio >= 1) return "high";
  if (ratio >= 0.3) return "medium";
  return "low";
}

export type Bin = { pct: number; price: number; longUsd: number; shortUsd: number };

/** Liquidation heatmap: notional that liquidates in each 1% price band, from -maxPct to +maxPct. */
export function bins(ps: Pos[], symbol: string, mark: number, maxPct = 40): Bin[] {
  const out: Bin[] = [];
  for (let pct = -maxPct; pct <= maxPct; pct++) out.push({ pct, price: mark * (1 + pct / 100), longUsd: 0, shortUsd: 0 });
  for (const p of ps) {
    if (p.symbol !== symbol || p.liq == null) continue;
    const pct = Math.round(((p.liq - mark) / mark) * 100);
    const b = out[pct + maxPct];
    if (!b) continue;
    if (p.side === "long" && p.liq < mark) b.longUsd += p.size * p.liq;
    if (p.side === "short" && p.liq > mark) b.shortUsd += p.size * p.liq;
  }
  return out;
}
