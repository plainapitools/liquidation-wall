// Pure liquidation-wall math (no network), shared by API, UI and checks.

export type Pos = { symbol: string; side: "long" | "short"; size: number; liq: number | null };
export type Lvl = { price: number; usd: number };
export type Book = { bids: Lvl[]; asks: Lvl[] };

/** A position can only be liquidated by price if a long's liquidation sits below mark or a short's above it. */
export const live = (p: Pos, mark: number) => p.liq != null && (p.side === "long" ? p.liq < mark : p.liq > mark);

/** USD force-sold (longs) or force-bought (shorts) if price moves from `mark` to `to`. */
export function liquidated(ps: Pos[], symbol: string, mark: number, to: number): { usd: number; count: number } {
  let usd = 0, count = 0;
  for (const p of ps) {
    if (p.symbol !== symbol || !live(p, mark)) continue;
    const hit = to < mark ? p.side === "long" && p.liq! >= to : p.side === "short" && p.liq! <= to;
    if (hit) { usd += p.size * p.liq!; count++; }
  }
  return { usd, count };
}

/**
 * Resting liquidity between `mark` and `to`: bids if price falls, asks if it rises.
 * Levels more than 1% on the wrong side of mark are ignored (crossed/stale quotes); within 1% they are real
 * touch liquidity, since mark (oracle-based) can sit a few ticks past the best bid/ask or an aggregated bucket.
 */
export function absorb(book: Book, mark: number, to: number): number {
  const side = to < mark ? book.bids.filter((l) => l.price >= to && l.price <= mark * 1.01) : book.asks.filter((l) => l.price <= to && l.price >= mark * 0.99);
  return side.reduce((s, l) => s + l.usd, 0);
}

export type Row = { movePct: number; price: number; liqUsd: number; liqCount: number; bookUsd: number | null; ratio: number | null };

export const STEPS = [...Array.from({ length: 20 }, (_, i) => i - 20), ...Array.from({ length: 20 }, (_, i) => i + 1)]; // -20..-1, 1..20

/** The wall: one row per move step, cumulative from the mark. `book` null = book could not be loaded. */
export function wall(ps: Pos[], symbol: string, mark: number, book: Book | null, steps = STEPS): Row[] {
  return steps.map((movePct) => {
    const price = mark * (1 + movePct / 100);
    const l = liquidated(ps, symbol, mark, price);
    const bookUsd = book ? absorb(book, mark, price) : null;
    return { movePct, price, liqUsd: l.usd, liqCount: l.count, bookUsd, ratio: bookUsd ? l.usd / bookUsd : null };
  });
}

/** Risk label from liquidations vs resting book in the same range. bookUsd null = unknown book. */
export function risk(liqUsd: number, bookUsd: number | null): "none" | "unknown" | "low" | "medium" | "high" {
  if (liqUsd < 1000) return "none";
  if (bookUsd == null) return "unknown";
  const ratio = bookUsd > 0 ? liqUsd / bookUsd : Infinity;
  if (ratio >= 1) return "high";
  if (ratio >= 0.3) return "medium";
  return "low";
}

export type Bin = { pct: number; price: number; longUsd: number; shortUsd: number };

/** Liquidation heatmap: notional that liquidates in each 1% price band, from -maxPct to +maxPct. */
export function bins(ps: Pos[], symbol: string, mark: number, maxPct = 40): Bin[] {
  const out: Bin[] = [];
  for (let pct = -maxPct; pct <= maxPct; pct++) out.push({ pct, price: mark * (1 + pct / 100), longUsd: 0, shortUsd: 0 });
  for (const p of ps) {
    if (p.symbol !== symbol || !live(p, mark)) continue;
    const b = out[Math.round(((p.liq! - mark) / mark) * 100) + maxPct];
    if (!b) continue;
    if (p.side === "long") b.longUsd += p.size * p.liq!; else b.shortUsd += p.size * p.liq!;
  }
  return out;
}

/**
 * Jupiter Perps liquidation price, per https://docs.jup.ag/user-docs/trade/perps/liquidation :
 * long  = price - ((collateral - close_fee - borrow_fee - size / max_lev) * price) / size, short = price + (same).
 * max_lev 500 (custody pricing.maxLeverage = 5,000,000 bps on SOL/ETH/BTC, read on-chain 2026-12-04), close fee 6 bps base.
 * Checked vs Jupiter's own API on 7 large positions (2026-12-04): within 0.25%. Its close fee was exactly 6 bps even on $3.5M,
 * so the linear price-impact part is left out. Borrow fee here accrues up to the custody's last rate update only.
 * Liquidation triggers on the oracle price, filled against the JLP pool, not an order book.
 */
export function jupLiq(side: "long" | "short", price: number, sizeUsd: number, collUsd: number, borrowUsd: number, maxLev = 500, closeBps = 6): number | null {
  const d = ((collUsd - sizeUsd * closeBps / 1e4 - borrowUsd - sizeUsd / maxLev) * price) / sizeUsd;
  const liq = side === "long" ? price - d : price + d;
  return liq > 0 ? liq : null;
}
