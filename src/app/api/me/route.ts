import { NextResponse } from "next/server";
import { markets, pacBook, phxBook, positions } from "@/lib/data";
import { absorb, liquidated } from "@/lib/wall";

export const maxDuration = 120;

// "Where am I vs the wall": a trader's own Pacifica positions, and the liquidations stacked between price and theirs.
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet")?.trim() ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return NextResponse.json({ error: "Not a Solana address" }, { status: 400 });
  try {
    const mineRes = await fetch(`https://api.pacifica.fi/api/v1/positions?account=${wallet}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    const mine = ((await mineRes.json()).data ?? []) as { symbol: string; side: string; amount: string; entry_price: string; liquidation_price: string }[];
    if (mine.length === 0) return NextResponse.json({ wallet, rows: [] });
    const [ms, pos] = await Promise.all([markets(), positions()]);
    const rows = await Promise.all(mine.map(async (p) => {
      const m = ms.find((x) => x.symbol === p.symbol);
      const side = p.side === "bid" ? "long" : "short";
      const liqRaw = Number(p.liquidation_price);
      const liq = Number.isFinite(liqRaw) && liqRaw > 0 ? liqRaw : null;
      const base = { symbol: p.symbol, side, size: Number(p.amount), entry: Number(p.entry_price), liq, mark: m?.mark ?? null };
      if (!m || liq == null) return { ...base, distPct: null, ahead: null, book: null };
      const [pb, xb] = await Promise.all([pacBook(p.symbol, m.mark), phxBook(p.symbol)]);
      // Others' liquidations that fire before price reaches yours (exclude your own position).
      const others = pos.positions.filter((o) => o.account !== wallet);
      const ahead = liquidated(others, p.symbol, m.mark, liq);
      const book = absorb({ bids: [...pb.bids, ...xb.bids], asks: [...pb.asks, ...xb.asks] }, m.mark, liq);
      return { ...base, notional: Number(p.amount) * m.mark, distPct: ((liq - m.mark) / m.mark) * 100, ahead, book };
    }));
    return NextResponse.json({ wallet, rows });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Could not load positions right now. Try again in a minute." }, { status: 502 });
  }
}
