import { NextResponse } from "next/server";
import { jlp, markets, pacBook, positions } from "@/lib/data";
import { absorb, liquidated } from "@/lib/wall";

export const maxDuration = 120;

type Pac = { symbol: string; side: string; amount: string; entry_price: string; liquidation_price: string };

// "Where am I vs the wall": a trader's own positions (Pacifica live, Jupiter Perps from the snapshot) and the liquidations stacked between price and theirs.
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet")?.trim() ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return NextResponse.json({ error: "Not a Solana address" }, { status: 400 });
  try {
    const [ms, pos, pool] = await Promise.all([markets(), positions(), jlp()]);
    // A failed Pacifica call must never read as "no positions": remember it and say so.
    const mine = await fetch(`https://api.pacifica.fi/api/v1/positions?account=${wallet}`, { cache: "no-store", signal: AbortSignal.timeout(15000) })
      .then(async (r) => { if (!r.ok) throw new Error(`pacifica ${r.status}`); return ((await r.json()).data ?? []) as Pac[]; })
      .catch((e) => { console.error(e); return null; });
    const jupMine = pos.positions.filter((p) => p.venue === "jupiter" && p.account === wallet);
    if (!mine && jupMine.length === 0) return NextResponse.json({ error: "Could not load positions right now. Try again in a minute." }, { status: 502 });
    const pacRows = await Promise.all((mine ?? []).map(async (p) => {
      const m = ms.find((x) => x.symbol === p.symbol);
      const side = p.side === "bid" ? "long" : "short";
      const liqRaw = Number(p.liquidation_price);
      const liq = Number.isFinite(liqRaw) && liqRaw > 0 ? liqRaw : null;
      const base = { venue: "pacifica", symbol: p.symbol, side, size: Number(p.amount), entry: Number(p.entry_price), liq, mark: m?.mark ?? null };
      if (!m || liq == null) return { ...base, distPct: null, ahead: null, book: null };
      const pb = await pacBook(p.symbol, m.mark); // Pacifica book: where Pacifica liquidations fill
      // Others' liquidations that fire before price reaches yours (exclude your own position).
      const others = pos.positions.filter((o) => !o.venue && o.account !== wallet); // Pacifica only: measured against the Pacifica book
      const ahead = liquidated(others, p.symbol, m.mark, liq);
      const book = pb ? absorb(pb, m.mark, liq) : null;
      return { ...base, notional: Number(p.amount) * m.mark, distPct: ((liq - m.mark) / m.mark) * 100, ahead, book };
    }));
    // Jupiter: other Jupiter positions ahead of yours, no book ratio (it closes against the JLP pool).
    const jupRows = jupMine.map((p) => {
      const m = ms.find((x) => x.symbol === p.symbol);
      const base = { venue: "jupiter", symbol: p.symbol, side: p.side, size: p.size, entry: p.entry, liq: p.liq, mark: m?.mark ?? null, book: null, poolUsd: pool?.assets[p.symbol] ?? null };
      if (!m || p.liq == null) return { ...base, distPct: null, ahead: null };
      const others = pos.positions.filter((o) => o.venue === "jupiter" && o.account !== wallet);
      return { ...base, notional: p.size * m.mark, distPct: ((p.liq - m.mark) / m.mark) * 100, ahead: liquidated(others, p.symbol, m.mark, p.liq) };
    });
    return NextResponse.json({ wallet, rows: [...pacRows, ...jupRows], pacOk: mine != null, jupAt: pos.jup?.at ?? null });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Could not load positions right now. Try again in a minute." }, { status: 502 });
  }
}
