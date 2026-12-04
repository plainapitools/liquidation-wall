"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "./page.module.css";

type Side = { liqUsd: number; liqCount: number; bookUsd: number | null; ratio: number | null };
type Row = { symbol: string; mark: number; oi: number; down: Side; up: Side; downRisk: string; upRisk: string; seen: { pct: number | null } };
type Data = { rows: Row[]; accounts: number; failed: number; seenUsd: number; oiUsd: number; at: number };
type Mine = { symbol: string; side: string; size: number; entry: number; liq: number | null; mark: number | null; notional?: number; distPct: number | null; ahead: { usd: number; count: number } | null; book: number | null };

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${Math.round(n)}`);
const RANK: Record<string, number> = { high: 3, medium: 2, unknown: 1, low: 1, none: 0 };

function Cell({ s, r }: { s: Side; r: string }) {
  if (r === "none") return <td className={styles.muted}>none</td>;
  return <td><b className={styles[r]}>{usd(s.liqUsd)}</b><span className={styles.muted}> vs {s.bookUsd == null ? "unknown" : usd(s.bookUsd)} book</span></td>;
}

export default function Home() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [wallet, setWallet] = useState("");
  const [mine, setMine] = useState<Mine[] | null>(null);
  const [mineErr, setMineErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function checkMine(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMine(null); setMineErr("");
    try {
      const r = await fetch(`/api/me?wallet=${encodeURIComponent(wallet.trim())}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMine(j.rows);
    } catch (e) { setMineErr((e as Error).message || "Something broke"); } finally { setBusy(false); }
  }

  useEffect(() => {
    fetch("/api/wall").then(async (r) => { const j = await r.json(); if (r.ok) setD(j); else setErr(j.error); }).catch(() => setErr("Something broke"));
  }, []);

  const rows = [...(d?.rows ?? [])].sort((a, b) => Math.max(RANK[b.downRisk], RANK[b.upRisk]) - Math.max(RANK[a.downRisk], RANK[a.upRisk]) || b.oi - a.oi);

  return (
    <main className={styles.main}>
      <header className={styles.head}>
        <h1>Liquidation Wall</h1>
        <p>Where Solana perp traders get force-closed if price moves, and whether the order books can take it. Positions and order books from Pacifica, cross-venue books from Phoenix, spot from Jupiter.</p>
      </header>
      <form onSubmit={checkMine} className={styles.form}>
        <input value={wallet} onChange={(e) => setWallet(e.target.value)} placeholder="Your Pacifica wallet address: where are you vs the wall?" spellCheck={false} />
        <button disabled={busy || !wallet.trim()}>{busy ? "Checking..." : "Check my positions"}</button>
      </form>
      {mineErr && <p className={styles.err}>{mineErr}</p>}
      {mine && mine.length === 0 && <p className={styles.note}>No open Pacifica positions for this wallet.</p>}
      {mine && mine.length > 0 && (
        <ul className={styles.facts}>
          {mine.map((p) => (
            <li key={p.symbol + p.side}>
              <b>{p.symbol} {p.side}</b> {p.notional ? usd(p.notional) : ""}:{" "}
              {p.liq == null || p.distPct == null
                ? "no price-based liquidation (your cross margin covers it)."
                : <>liquidates at {p.liq.toPrecision(5)}, <b className={Math.abs(p.distPct) < 5 ? styles.high : ""}>{Math.abs(p.distPct).toFixed(1)}% away</b>. Before price gets there, <b className={styles.high}>{usd(p.ahead!.usd)}</b> of other traders&apos; positions ({p.ahead!.count}) liquidate first, against {p.book == null ? "an unknown amount" : usd(p.book)} of resting Pacifica book.{p.book != null && p.ahead!.usd > p.book ? " Their forced orders exceed the book, so a cascade could carry price to you." : ""}</>}
            </li>
          ))}
        </ul>
      )}
      {err && <p className={styles.err}>{err}</p>}
      {!d && !err && <p className={styles.note}>Loading the latest position snapshot...</p>}
      {d && (
        <>
          <p className={styles.note}>
            Positions of the {d.accounts} largest Pacifica leaderboard accounts{d.failed ? ` (${d.failed} could not be read)` : ""}: {usd(d.seenUsd)} of {usd(d.oiUsd)} exchange open interest in these markets ({Math.round((d.seenUsd / d.oiUsd) * 100)}%). Snapshot from {new Date(d.at).toLocaleTimeString()}.
            Liquidated = position size x liquidation price for positions whose liquidation price falls inside the move. Book = resting Pacifica bids (or asks) inside the same range, where Pacifica liquidations fill.
            Liquidation prices assume other positions stay still; in a correlated dump real liquidations come earlier.
          </p>
          <table className={`${styles.table} ${styles.overview}`}>
            <thead><tr><th>Market</th><th>Price</th><th>Open interest (seen)</th><th>If price falls 10%</th><th>If price rises 10%</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.symbol}>
                  <td><Link href={`/m/${r.symbol}`} className={styles.sym}>{r.symbol}</Link></td>
                  <td>{r.mark < 1 ? r.mark.toPrecision(3) : r.mark.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                  <td>{usd(r.oi)} <span className={styles.muted}>({r.seen.pct == null ? "?" : Math.round(r.seen.pct)}%)</span></td>
                  <Cell s={r.down} r={r.downRisk} />
                  <Cell s={r.up} r={r.upRisk} />
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <footer className={styles.foot}>Read-only. Data: Pacifica API, Phoenix perp API, Jupiter quotes. Not financial advice.</footer>
    </main>
  );
}
