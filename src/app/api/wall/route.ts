import { NextResponse } from "next/server";
import { jlp, markets, pacBook, phxBook, pool, positions, spotSell, SPOT, type Position } from "@/lib/data";
import { absorb, bins, liquidated, live, risk, wall } from "@/lib/wall";

export const maxDuration = 120;

/** Notional (at mark) of the crawled positions in one market vs the exchange's own open interest. */
/** Jupiter: every open on-chain position (full coverage by construction), notional at mark. */
function jupSeen(ps: Position[], symbol: string, mark: number) {
  const x = ps.filter((p) => p.symbol === symbol);
  const n = (side: string) => x.filter((p) => p.side === side).reduce((s, p) => s + p.size * mark, 0);
  return x.length ? { long: n("long"), short: n("short"), count: x.length } : null;
}

function coverage(ps: Position[], symbol: string, mark: number, oi: number) {
  let long = 0, short = 0;
  for (const p of ps) if (p.symbol === symbol) { if (p.side === "long") long += p.size * mark; else short += p.size * mark; }
  // ponytail: assumes Pacifica open_interest counts one side; if it counts both, real coverage is double this.
  return { long, short, pct: oi > 0 ? Math.min(100, (((long + short) / 2) / oi) * 100) : null };
}

export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("symbol") ?? "").toUpperCase();
  try {
    const [ms, pos, jlpInfo] = await Promise.all([markets(), positions(), jlp()]);
    const meta = { accounts: pos.accounts, failed: pos.failed, at: pos.at, jupAt: pos.jup?.at ?? null };
    // Risk ratio is Pacifica-only: Pacifica liquidations fill on the Pacifica book. Jupiter liquidations close at the oracle price
    // against the JLP pool (no book), so they are shown next to it, never added to it.
    const pac = pos.positions.filter((p) => !p.venue), jup = pos.positions.filter((p) => p.venue === "jupiter");
    if (!q) {
      // Overview: every market's liquidations within 10% either way, vs its Pacifica book (the book Pacifica liquidations fill on).
      const rows = await pool(ms.filter((m) => m.oi > 50_000).slice(0, 25), 3, async (m) => {
        const book = await pacBook(m.symbol, m.mark);
        const [down, up] = wall(pac, m.symbol, m.mark, book, [-10, 10]);
        const jupDown = liquidated(jup, m.symbol, m.mark, m.mark * 0.9).usd, jupUp = liquidated(jup, m.symbol, m.mark, m.mark * 1.1).usd;
        return { ...m, down, up, jupDown, jupUp, downRisk: risk(down.liqUsd, down.bookUsd), upRisk: risk(up.liqUsd, up.bookUsd), seen: coverage(pac, m.symbol, m.mark, m.oi), jupSeen: jupSeen(jup, m.symbol, m.mark) };
      });
      const seenUsd = rows.reduce((s, r) => s + (r.seen.long + r.seen.short) / 2, 0);
      const oiUsd = rows.reduce((s, r) => s + r.oi, 0);
      const jupUsd = rows.reduce((s, r) => s + (r.jupSeen ? r.jupSeen.long + r.jupSeen.short : 0), 0);
      return NextResponse.json({ rows, seenUsd, oiUsd, jupUsd, jupCount: jup.length, ...meta });
    }
    // Case-insensitive match so kPEPE, kBONK, kSHIB work.
    const m = ms.find((x) => x.symbol.toUpperCase() === q);
    if (!m) return NextResponse.json({ error: "Unknown market" }, { status: 404 });
    const symbol = m.symbol;
    const [pb, xb] = await Promise.all([pacBook(symbol, m.mark), phxBook(symbol)]);
    const rows = wall(pac, symbol, m.mark, pb).map((r) => {
      const j = liquidated(jup, symbol, m.mark, r.price);
      return { ...r, risk: risk(r.liqUsd, r.bookUsd), phxUsd: absorb(xb, m.mark, r.price), jupUsd: j.usd, jupCount: j.count };
    });
    // Spot check: if the -10% longs were dumped on Solana spot DEXs instead, what would they get?
    const down10 = rows.find((r) => r.movePct === -10)!;
    const spotOut = SPOT[symbol] && down10.liqUsd > 0 ? await spotSell(symbol, down10.liqUsd, m.mark) : null;
    const nearest = pos.positions
      .filter((p) => p.symbol === symbol && live(p, m.mark))
      .map((p) => ({ ...p, venue: p.venue ?? "pacifica", notional: p.size * m.mark, distPct: ((p.liq! - m.mark) / m.mark) * 100 }))
      .filter((p) => p.notional > 5_000)
      .sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct))
      .slice(0, 10);
    return NextResponse.json({
      market: m, rows, nearest, bins: bins(pos.positions, symbol, m.mark), phoenixListed: xb.bids.length > 0, bookOk: pb != null, jlp: jlpInfo && jlpInfo.assets[symbol] ? { assetUsd: jlpInfo.assets[symbol], totalUsd: jlpInfo.totalUsd } : null,
      seen: coverage(pac, symbol, m.mark, m.oi), jupSeen: jupSeen(jup, symbol, m.mark),
      spot: spotOut == null ? null : { inUsd: down10.liqUsd, outUsd: spotOut }, ...meta,
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Could not load perp data right now. Try again in a minute." }, { status: 502 });
  }
}
