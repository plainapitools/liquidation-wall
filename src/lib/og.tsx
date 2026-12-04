// Share card (Open Graph image) for one market: the -10%/+10% wall in one sentence plus the liquidation heatmap.
import { ImageResponse } from "next/og";
import { markets, positions } from "./data";
import { bins, liquidated } from "./wall";

export const size = { width: 1200, height: 630 };
const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${Math.round(n)}`);
const px = (n: number) => (n < 1 ? n.toPrecision(4) : n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 }));

export async function card(symbol: string) {
  let head = `${symbol} liquidation wall`, sub = "Where Solana perp traders get force-closed if price moves.", bars: { l: number; s: number }[] = [];
  try {
    const [ms, pos] = await Promise.all([markets(), positions()]);
    const m = ms.find((x) => x.symbol.toUpperCase() === symbol.toUpperCase());
    if (m) {
      const lo = m.mark * 0.9, hi = m.mark * 1.1;
      const d = liquidated(pos.positions, m.symbol, m.mark, lo), u = liquidated(pos.positions, m.symbol, m.mark, hi);
      head = `${m.symbol}: ${usd(d.usd)} of longs liquidate between $${px(m.mark)} and $${px(lo)}`;
      sub = `and ${usd(u.usd)} of shorts up to $${px(hi)} (±10%). Pacifica + Jupiter Perps positions.`;
      const b = bins(pos.positions, m.symbol, m.mark, 20);
      const max = Math.max(1, ...b.map((x) => Math.max(x.longUsd, x.shortUsd)));
      bars = b.map((x) => ({ l: x.longUsd / max, s: x.shortUsd / max }));
    }
  } catch (e) { console.error(e); } // still return a card: a broken share preview is worse than a generic one
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0b0b0c", color: "#ededee", padding: 60, fontSize: 28 }}>
        <div style={{ color: "#5df2a3", fontSize: 30, fontWeight: 700 }}>Liquidation Wall</div>
        <div style={{ fontSize: 56, fontWeight: 700, lineHeight: 1.15, marginTop: 24 }}>{head}</div>
        <div style={{ color: "#9a9aa2", marginTop: 16 }}>{sub}</div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 4, flex: 1, marginTop: 30, borderBottom: "2px solid #26262a" }}>
          {bars.map((b, i) => (
            <div key={i} style={{ flex: 1, height: "100%", display: "flex", alignItems: "flex-end", background: i === 20 ? "#1d1d20" : "transparent" }}>
              <div style={{ width: "100%", height: `${Math.max(b.l, b.s) * 100}%`, background: b.l >= b.s ? "#5df2a3" : "#ff6b6b" }} />
            </div>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", color: "#9a9aa2", fontSize: 22, marginTop: 10 }}>
          <span>-20%</span><span>price now</span><span>+20%</span>
        </div>
      </div>
    ),
    size,
  );
}
