"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import styles from "../../page.module.css";

type Row = { movePct: number; price: number; liqUsd: number; liqCount: number; bookUsd: number; ratio: number | null; risk: string };
type Bin = { pct: number; price: number; longUsd: number; shortUsd: number };
type Near = { account: string; name?: string; side: string; size: number; entry: number; liq: number; notional: number; distPct: number };
type Data = {
  market: { symbol: string; mark: number; oi: number; funding: number; volume24h: number };
  rows: Row[]; bins: Bin[]; nearest: Near[]; phoenixListed: boolean;
  spot: { inUsd: number; outUsd: number } | null; accounts: number; at: number;
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${Math.round(n)}`);
const px = (n: number) => (n < 1 ? n.toPrecision(4) : n.toLocaleString("en-US", { maximumFractionDigits: 2 }));
const short = (a: string) => `${a.slice(0, 4)}...${a.slice(-4)}`;

export default function Market({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = use(params);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [move, setMove] = useState(-10);

  useEffect(() => {
    fetch(`/api/wall?symbol=${symbol}`).then(async (r) => { const j = await r.json(); if (r.ok) setD(j); else setErr(j.error); }).catch(() => setErr("Something broke"));
  }, [symbol]);

  if (err) return <main className={styles.main}><p className={styles.err}>{err}</p></main>;
  if (!d) return <main className={styles.main}><p className={styles.note}>Reading open positions and order books...</p></main>;

  const row = d.rows.find((r) => r.movePct === move) ?? d.rows[0];
  const max = Math.max(1, ...d.bins.map((b) => Math.max(b.longUsd, b.shortUsd)));
  const falling = move < 0;
  const verdict = row.liqUsd < 1000
    ? `If ${d.market.symbol} ${falling ? "falls" : "rises"} ${Math.abs(move)}%, almost nothing on Pacifica gets liquidated.`
    : `If ${d.market.symbol} ${falling ? "falls" : "rises"} ${Math.abs(move)}% to ${px(row.price)}, ${usd(row.liqUsd)} of ${falling ? "longs" : "shorts"} get force-${falling ? "sold" : "bought"} (${row.liqCount} positions). The books hold ${usd(row.bookUsd)} of ${falling ? "bids" : "asks"} in that range${row.ratio != null && row.ratio >= 1 ? ": not enough, so liquidations can push price further." : "."}`;

  return (
    <main className={styles.main}>
      <p><Link href="/" className={styles.note}>← All markets</Link></p>
      <header className={styles.head}>
        <h1>{d.market.symbol} liquidation wall</h1>
        <p>Price {px(d.market.mark)} · open interest {usd(d.market.oi)} · 24h volume {usd(d.market.volume24h)} · funding {(d.market.funding * 100).toFixed(4)}%/h</p>
      </header>

      <div className={styles.slider}>
        <label>Price move: <b className={falling ? styles.high : styles.real}>{move > 0 ? "+" : ""}{move}%</b></label>
        <input type="range" min={0} max={d.rows.length - 1} value={d.rows.findIndex((r) => r.movePct === move)} onChange={(e) => setMove(d.rows[Number(e.target.value)].movePct)} />
      </div>
      <p className={styles.verdict}>{verdict}</p>
      <section className={styles.totals}>
        <div><span>Liquidated in range</span><b className={styles[row.risk]}>{usd(row.liqUsd)}</b></div>
        <div><span>Book in range (Pacifica{d.phoenixListed ? " + Phoenix" : ""})</span><b>{usd(row.bookUsd)}</b></div>
        <div><span>Cascade risk</span><b className={styles[row.risk]}>{row.risk}</b></div>
      </section>
      {d.spot && (
        <p className={styles.note}>
          If those {usd(d.spot.inUsd)} of -10% liquidations were sold on Solana spot DEXs instead (Jupiter quote now), they would get {usd(d.spot.outUsd)}: {(((d.spot.inUsd - d.spot.outUsd) / d.spot.inUsd) * 100).toFixed(1)}% price impact.
        </p>
      )}

      <h2 className={styles.h2}>Where liquidations sit</h2>
      <p className={styles.note}>Each bar: position notional that liquidates in that 1% price band. Red = longs (below price), green = shorts (above).</p>
      <div className={styles.heat}>
        {d.bins.filter((b) => b.pct !== 0).map((b) => (
          <div key={b.pct} className={`${styles.bin} ${b.pct === move ? styles.binOn : ""}`} title={`${b.pct > 0 ? "+" : ""}${b.pct}% (${px(b.price)}): ${usd(b.longUsd + b.shortUsd)}`}>
            <span className={styles.binLabel}>{b.pct % 5 === 0 ? `${b.pct > 0 ? "+" : ""}${b.pct}%` : ""}</span>
            <i className={styles.long} style={{ height: `${(b.longUsd / max) * 100}%` }} />
            <i className={styles.short} style={{ height: `${(b.shortUsd / max) * 100}%` }} />
          </div>
        ))}
      </div>

      <h2 className={styles.h2}>Closest to liquidation</h2>
      <table className={styles.table}>
        <thead><tr><th>Account</th><th>Side</th><th>Size</th><th>Entry</th><th>Liquidation</th><th>Distance</th></tr></thead>
        <tbody>
          {d.nearest.map((p) => (
            <tr key={p.account + p.side}>
              <td>{p.name ?? short(p.account)}</td>
              <td className={p.side === "long" ? styles.real : styles.high}>{p.side}</td>
              <td>{usd(p.notional)}</td>
              <td>{px(p.entry)}</td>
              <td>{px(p.liq)}</td>
              <td className={Math.abs(p.distPct) < 5 ? styles.high : ""}>{p.distPct > 0 ? "+" : ""}{p.distPct.toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>

      <footer className={styles.foot}>Read-only. Positions from Pacifica ({d.accounts} largest accounts, updated {new Date(d.at).toLocaleTimeString()}), books from Pacifica and Phoenix, spot quotes from Jupiter. Not financial advice.</footer>
    </main>
  );
}
