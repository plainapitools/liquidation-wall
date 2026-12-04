import { NextResponse } from "next/server";
import { markets, pacBook, phxBook, pool, positions, spotSell, SPOT, type Position } from "@/lib/data";
import { absorb, bins, live, risk, wall } from "@/lib/wall";

export const maxDuration = 120;

/** Notional (at mark) of the crawled positions in one market vs the exchange's own open interest. */
function coverage(ps: Position[], symbol: string, mark: number, oi: number) {
  let long = 0, short = 0;
  for (const p of ps) if (p.symbol === symbol) { if (p.side === "long") long += p.size * mark; else short += p.size * mark; }
  // ponytail: assumes Pacifica open_interest counts one side; if it counts both, real coverage is double this.
  return { long, short, pct: oi > 0 ? Math.min(100, (((long + short) / 2) / oi) * 100) : null };
}

export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("symbol") ?? "").toUpperCase();
  try {
    const [ms, pos] = await Promise.all([markets(), positions()]);
    const meta = { accounts: pos.accounts, failed: pos.failed, at: pos.at };
    if (!q) {
      // Overview: every market's liquidations within 10% either way, vs its Pacifica book (the book Pacifica liquidations fill on).
      const rows = await pool(ms.filter((m) => m.oi > 50_000).slice(0, 25), 3, async (m) => {
        const book = await pacBook(m.symbol, m.mark);
        const [down, up] = wall(pos.positions, m.symbol, m.mark, book, [-10, 10]);
        return { ...m, down, up, downRisk: risk(down.liqUsd, down.bookUsd), upRisk: risk(up.liqUsd, up.bookUsd), seen: coverage(pos.positions, m.symbol, m.mark, m.oi) };
      });
      const seenUsd = rows.reduce((s, r) => s + (r.seen.long + r.seen.short) / 2, 0);
      const oiUsd = rows.reduce((s, r) => s + r.oi, 0);
      return NextResponse.json({ rows, seenUsd, oiUsd, ...meta });
    }
    // Case-insensitive match so kPEPE, kBONK, kSHIB work.
    const m = ms.find((x) => x.symbol.toUpperCase() === q);
    if (!m) return NextResponse.json({ error: "Unknown market" }, { status: 404 });
    const symbol = m.symbol;
    const [pb, xb] = await Promise.all([pacBook(symbol, m.mark), phxBook(symbol)]);
    const rows = wall(pos.positions, symbol, m.mark, pb).map((r) => ({ ...r, risk: risk(r.liqUsd, r.bookUsd), phxUsd: absorb(xb, m.mark, r.price) }));
    // Spot check: if the -10% longs were dumped on Solana spot DEXs instead, what would they get?
    const down10 = rows.find((r) => r.movePct === -10)!;
    const spotOut = SPOT[symbol] && down10.liqUsd > 0 ? await spotSell(symbol, down10.liqUsd, m.mark) : null;
    const nearest = pos.positions
      .filter((p) => p.symbol === symbol && live(p, m.mark))
      .map((p) => ({ ...p, notional: p.size * m.mark, distPct: ((p.liq! - m.mark) / m.mark) * 100 }))
      .filter((p) => p.notional > 5_000)
      .sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct))
      .slice(0, 10);
    return NextResponse.json({
      market: m, rows, nearest, bins: bins(pos.positions, symbol, m.mark), phoenixListed: xb.bids.length > 0, bookOk: pb != null,
      seen: coverage(pos.positions, symbol, m.mark, m.oi),
      spot: spotOut == null ? null : { inUsd: down10.liqUsd, outUsd: spotOut }, ...meta,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Could not load perp data right now. Try again in a minute." }, { status: 502 });
  }
}
