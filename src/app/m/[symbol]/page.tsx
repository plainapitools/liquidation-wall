"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import styles from "../../page.module.css";

type Row = { movePct: number; price: number; liqUsd: number; liqCount: number; bookUsd: number | null; phxUsd: number; ratio: number | null; risk: string; jupUsd: number; jupCount: number };
type Bin = { pct: number; price: number; longUsd: number; shortUsd: number };
type Near = { account: string; name?: string; venue: string; side: string; size: number; entry: number; liq: number; notional: number; distPct: number };
type Data = {
  market: { symbol: string; mark: number; oi: number; funding: number; volume24h: number };
  rows: Row[]; bins: Bin[]; nearest: Near[]; phoenixListed: boolean;
  seen: { long: number; short: number; pct: number | null };
  jupSeen: { long: number; short: number; count: number } | null;
  spot: { inUsd: number; outUsd: number } | null; accounts: number; at: number; jupAt: number | null; jlp: { assetUsd: number } | null;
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
    : `If ${d.market.symbol} ${falling ? "falls" : "rises"} ${Math.abs(move)}% to ${px(row.price)}, ${usd(row.liqUsd)} of ${falling ? "longs" : "shorts"} get force-${falling ? "sold" : "bought"} (${row.liqCount} positions). ${row.bookUsd == null ? "The Pacifica book could not be loaded right now." : `The Pacifica book holds ${usd(row.bookUsd)} of ${falling ? "bids" : "asks"} in that range${row.risk === "high" ? ": not enough, so liquidations can push price further." : "."}`}`;

  return (
    <main className={styles.main}>
      <p><Link href="/" className={styles.note}>← All markets</Link></p>
      <header className={styles.head}>
        <h1>{d.market.symbol} liquidation wall</h1>
        <p>Price {px(d.market.mark)} · open interest {usd(d.market.oi)} · 24h volume {usd(d.market.volume24h)} · funding {(d.market.funding * 100).toFixed(4)}%/h</p>
      </header>

      <p className={styles.note}>
        Positions seen: {usd(d.seen.long)} long, {usd(d.seen.short)} short, about {d.seen.pct == null ? "?" : Math.round(d.seen.pct)}% of exchange open interest ({d.accounts} largest Pacifica leaderboard accounts).
        Liquidation prices assume other positions stay still; in a correlated dump real liquidations come earlier.
        {d.jupSeen && <> Jupiter Perps: all {d.jupSeen.count} open on-chain positions, {usd(d.jupSeen.long)} long, {usd(d.jupSeen.short)} short (all positions over $100 on SOL/ETH/BTC, read from chain{d.jupAt ? ` at ${new Date(d.jupAt).toLocaleTimeString()}${Date.now() - d.jupAt > 3_600_000 ? " (over 1h old)" : ""}` : ""}).</>}
      </p>
      <div className={styles.slider}>
        <label>Price move: <b className={falling ? styles.loss : styles.real}>{move > 0 ? "+" : ""}{move}%</b></label>
        <input type="range" min={-20} max={20} step={1} value={move} onChange={(e) => setMove(Number(e.target.value) || (move < 0 ? 1 : -1))} />
      </div>
      <p className={styles.verdict}>{verdict}</p>
      <section className={styles.totals}>
        <div><span>Pacifica liquidated in range</span><b className={styles[row.risk]}>{usd(row.liqUsd)}</b></div>
        <div><span>Pacifica book in range</span><b>{row.bookUsd == null ? "unknown" : usd(row.bookUsd)}</b></div>
        <div><span>Cascade risk</span><b className={styles[row.risk]}>{row.risk}</b></div>
        {d.jupSeen && <div><span>Jupiter Perps liquidated</span><b>{usd(row.jupUsd)}</b></div>}
      </section>
      {d.jupSeen && <p className={styles.note}>Jupiter Perps: {usd(row.jupUsd)} ({row.jupCount} positions) liquidates in the same range. Jupiter liquidations close at the oracle price against the JLP pool, not into an order book, so they are not in the book risk ratio (Pacifica only).{d.jlp ? ` The pool holds ${usd(d.jlp.assetUsd)} of ${d.market.symbol}: this range is ${((row.jupUsd / d.jlp.assetUsd) * 100).toFixed(1)}% of it.` : ""}</p>}
      {d.phoenixListed && <p className={styles.note}>Cross-venue: Phoenix holds another {usd(row.phxUsd)} of {falling ? "bids" : "asks"} in the same range. Pacifica liquidations fill on Pacifica, so Phoenix depth only helps through arbitrage and is not in the risk ratio.</p>}
      {d.spot && (
        <p className={styles.note}>
          If those {usd(d.spot.inUsd)} of -10% liquidations were sold on Solana spot DEXs instead (Jupiter quote now), they would get {usd(d.spot.outUsd)}: {(((d.spot.inUsd - d.spot.outUsd) / d.spot.inUsd) * 100).toFixed(1)}% price impact.
        </p>
      )}

      <h2 className={styles.h2}>Where liquidations sit</h2>
      <p className={styles.note}>Each bar: Pacifica + Jupiter Perps position notional that liquidates in that 1% price band. Green = longs (liquidate below price), red = shorts (above). Notional = size x liquidation price.</p>
      <div className={styles.heat}>
        {d.bins.map((b) => (
          <div key={b.pct} className={`${styles.bin} ${b.pct === move ? styles.binOn : ""}`} title={`${b.pct > 0 ? "+" : ""}${b.pct}% (${px(b.price)}): ${usd(b.longUsd + b.shortUsd)}`}>
            {b.pct % 10 === 0 && <span className={styles.binLabel}>{b.pct > 0 ? "+" : ""}{b.pct}%</span>}
            <i className={styles.long} style={{ height: `${(b.longUsd / max) * 100}%` }} />
            <i className={styles.short} style={{ height: `${(b.shortUsd / max) * 100}%` }} />
          </div>
        ))}
      </div>

      <h2 className={styles.h2}>Closest to liquidation</h2>
      <table className={`${styles.table} ${styles.near}`}>
        <thead><tr><th>Account</th><th>Venue</th><th>Side</th><th>Size at mark</th><th>Entry</th><th>Liquidation</th><th>Distance</th></tr></thead>
        <tbody>
          {d.nearest.map((p) => (
            <tr key={p.venue + p.account + p.side + p.entry}>
              <td>{p.name ?? short(p.account)}</td>
              <td>{p.venue}</td>
              <td className={p.side === "long" ? styles.real : styles.loss}>{p.side}</td>
              <td>{usd(p.notional)}</td>
              <td>{px(p.entry)}</td>
              <td>{px(p.liq)}</td>
              <td className={Math.abs(p.distPct) < 5 ? styles.warnTxt : ""}>{p.distPct > 0 ? "+" : ""}{p.distPct.toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>

      <footer className={styles.foot}>Read-only. Positions from Pacifica ({d.accounts} largest accounts, updated {new Date(d.at).toLocaleTimeString()}) and Jupiter Perps (on-chain Position accounts), books from Pacifica (Phoenix shown separately), spot quotes from Jupiter. Not financial advice.</footer>
    </main>
  );
}
