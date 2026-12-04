import { NextResponse } from "next/server";
import { markets, pacBook, phxBook, pool, positions, spotSell, SPOT } from "@/lib/data";
import { bins, risk, wall, type Lvl } from "@/lib/wall";

export const maxDuration = 120;

const merge = (a: Lvl[], b: Lvl[]) => [...a, ...b];

export async function GET(req: Request) {
  const symbol = (new URL(req.url).searchParams.get("symbol") ?? "").toUpperCase();
  try {
    const [ms, pos] = await Promise.all([markets(), positions()]);
    if (!symbol) {
      // Overview: every market's liquidations within 10% either way, vs its Pacifica book.
      const rows = await pool(ms.filter((m) => m.oi > 50_000).slice(0, 25), 3, async (m) => {
        const book = await pacBook(m.symbol, m.mark).catch(() => ({ bids: [], asks: [] }));
        const [down, up] = wall(pos.positions, m.symbol, m.mark, book, [-10, 10]);
        return { ...m, down, up, downRisk: risk(down.ratio, down.liqUsd), upRisk: risk(up.ratio, up.liqUsd) };
      });
      return NextResponse.json({ rows, accounts: pos.accounts, coveredOi: pos.coveredOi, totalOi: pos.totalOi, at: pos.at });
    }
    const m = ms.find((x) => x.symbol === symbol);
    if (!m) return NextResponse.json({ error: "Unknown market" }, { status: 404 });
    const [pb, xb] = await Promise.all([pacBook(symbol, m.mark), phxBook(symbol)]);
    const book = { bids: merge(pb.bids, xb.bids), asks: merge(pb.asks, xb.asks) };
    const rows = wall(pos.positions, symbol, m.mark, book).map((r) => ({ ...r, risk: risk(r.ratio, r.liqUsd) }));
    // Spot check: if the -10% longs were dumped on Solana spot DEXs instead, what would they get?
    const down10 = rows.find((r) => r.movePct === -10)!;
    const spotOut = SPOT[symbol] && down10.liqUsd > 0 ? await spotSell(symbol, down10.liqUsd, m.mark) : null;
    const mine = pos.positions.filter((p) => p.symbol === symbol && p.liq != null);
    const nearest = mine
      .map((p) => ({ ...p, notional: p.size * m.mark, distPct: ((p.liq! - m.mark) / m.mark) * 100 }))
      .filter((p) => p.notional > 5_000)
      .sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct))
      .slice(0, 10);
    return NextResponse.json({
      market: m, rows, nearest, bins: bins(pos.positions, symbol, m.mark), phoenixListed: xb.bids.length > 0,
      spot: spotOut == null ? null : { inUsd: down10.liqUsd, outUsd: spotOut },
      accounts: pos.accounts, coveredOi: pos.coveredOi, totalOi: pos.totalOi, at: pos.at,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Could not load perp data right now. Try again in a minute." }, { status: 502 });
  }
}
