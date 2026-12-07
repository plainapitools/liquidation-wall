"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "./page.module.css";
import WallChart from "./WallChart";

type Side = { liqUsd: number; liqCount: number; bookUsd: number | null; ratio: number | null };
type Row = { symbol: string; mark: number; oi: number; down: Side; up: Side; jupDown: number; jupUp: number; downRisk: string; upRisk: string; seen: { pct: number | null } };
type Data = { rows: Row[]; accounts: number; failed: number; seenUsd: number; oiUsd: number; jupUsd: number; jupCount: number; at: number; jupAt: number | null };
type Sol = { market: { mark: number }; jlp: { assetUsd: number } | null; rows: { movePct: number; price: number; liqUsd: number; bookUsd: number | null; jupUsd: number }[] };
type Mine = { venue: string; poolUsd?: number | null; symbol: string; side: string; size: number; entry: number; liq: number | null; mark: number | null; notional?: number; distPct: number | null; ahead: { usd: number; count: number } | null; book: number | null };

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${Math.round(n)}`);
const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const RANK: Record<string, number> = { high: 3, medium: 2, unknown: 1, low: 1, none: 0 };

function Cell({ s, r, jup }: { s: Side; r: string; jup: number }) {
  const j = jup >= 1000 ? <span className={styles.muted}> + {usd(jup)} Jupiter</span> : null;
  if (r === "none") return <td className={styles.muted}>none{j}</td>;
  return <td><b className={styles[r]}>{usd(s.liqUsd)}</b><span className={styles.muted}> vs {s.bookUsd == null ? "unknown" : usd(s.bookUsd)} book</span>{j}</td>;
}

export default function Home() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [wallet, setWallet] = useState("");
  const [mine, setMine] = useState<Mine[] | null>(null);
  const [mineNote, setMineNote] = useState("");
  const [mineErr, setMineErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [sol, setSol] = useState<Sol | null>(null);

  async function checkMine(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMine(null); setMineErr(""); setMineNote("");
    try {
      const r = await fetch(`/api/me?wallet=${encodeURIComponent(wallet.trim())}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMine(j.rows);
      if (!j.pacOk) setMineNote("Pacifica could not be reached, so only Jupiter positions are shown.");
      else if (j.jupAt) setMineNote(`Jupiter positions are from the ${hhmm(j.jupAt)} snapshot.`);
    } catch (e) { setMineErr((e as Error).message || "Something broke"); } finally { setBusy(false); }
  }

  useEffect(() => {
    fetch("/api/wall?symbol=SOL").then((r) => (r.ok ? r.json() : null)).then(setSol).catch(() => {});
    fetch("/api/wall").then(async (r) => { const j = await r.json(); if (r.ok) setD(j); else setErr(j.error); }).catch(() => setErr("Something broke"));
  }, []);

  const s10 = sol?.rows.find((r) => r.movePct === -10);
  const rows = [...(d?.rows ?? [])].sort((a, b) => Math.max(RANK[b.downRisk], RANK[b.upRisk]) - Math.max(RANK[a.downRisk], RANK[a.upRisk]) || b.oi - a.oi);

  return (
    <main className={styles.main}>
      <header className={styles.head}>
        <h1>Liquidation Wall</h1>
        <p className={styles.verdict}>
          {s10 ? <>If SOL falls 10% to ${s10.price.toFixed(2)}, <b className={styles.real}>{usd(s10.liqUsd)}</b> of Pacifica longs get force-sold into {s10.bookUsd == null ? "an unknown amount" : <b>{usd(s10.bookUsd)}</b>} of Pacifica bids{s10.jupUsd >= 1000 ? <>, and Jupiter Perps closes another <b className={styles.real}>{usd(s10.jupUsd)}</b> against its pool{sol?.jlp ? <> ({((s10.jupUsd / sol.jlp.assetUsd) * 100).toFixed(1)}% of the {usd(sol.jlp.assetUsd)} SOL pool, no order book involved)</> : ""}</> : ""}.</> : "Where Solana perp traders get force-closed if price moves."}
        </p>
      </header>
      <section className={styles.hero}>
        {sol ? <WallChart rows={sol.rows} mark={sol.market.mark} poolUsd={sol.jlp?.assetUsd ?? null} /> : <div className={styles.heroEmpty}>Loading the SOL wall...</div>}
        <p className={styles.muted}>
          <span className={styles.real}>■</span> longs and <span className={styles.loss}>■</span> shorts force-closed as SOL moves. Top: Pacifica positions vs <b>—</b> the Pacifica order book in the same range (log scale); bars above the line are more forced orders than the book can take. Bottom: Jupiter Perps positions on their own scale. They close against the JLP pool, not the book, so they are never compared with the line. <Link href="/m/SOL" className={styles.sym}>Open the SOL wall →</Link> <Link href="/replay" className={styles.sym}>Replay a real crash →</Link>
        </p>
      </section>
      <header className={styles.head}>
        <p>Where Solana perp traders get force-closed if price moves, and whether the order books can take it. Positions from Pacifica and Jupiter Perps (on-chain), order books from Pacifica, cross-venue books from Phoenix, spot from Jupiter.</p>
      </header>
      <form onSubmit={checkMine} className={styles.form}>
        <input value={wallet} onChange={(e) => setWallet(e.target.value)} placeholder="Pacifica or Jupiter Perps wallet: where are you vs the wall?" spellCheck={false} />
        <button disabled={busy || !wallet.trim()}>{busy ? "Checking..." : "Check my positions"}</button>
      </form>
      {mineErr && <p className={styles.err}>{mineErr}</p>}
      {mine && mineNote && <p className={styles.note}>{mineNote}</p>}
      {mine && mine.length === 0 && <p className={styles.note}>No open positions for this wallet on Pacifica or Jupiter Perps (SOL, ETH, BTC, over $100).</p>}
      {mine && mine.length > 0 && (
        <ul className={styles.facts}>
          {mine.map((p) => (
            <li key={p.venue + p.symbol + p.side + p.entry}>
              <b>{p.symbol} {p.side}</b> <span className={styles.muted}>on {p.venue === "jupiter" ? "Jupiter Perps" : "Pacifica"}</span> {p.notional ? usd(p.notional) : ""}:{" "}
              {p.liq == null || p.distPct == null
                ? (p.venue === "jupiter" ? "no liquidation price within reach." : "no price-based liquidation (your cross margin covers it).")
                : p.venue === "jupiter"
                  ? <>liquidates at {p.liq.toPrecision(5)}, <b className={Math.abs(p.distPct) < 5 ? styles.high : ""}>{Math.abs(p.distPct).toFixed(1)}% away</b>. Before price gets there, <b className={styles.high}>{usd(p.ahead!.usd)}</b> of other Jupiter Perps positions ({p.ahead!.count}) liquidate first. They close against the JLP pool{p.poolUsd ? ` (${usd(p.poolUsd)} of ${p.symbol})` : ""}, not an order book, so there is no book ratio.</>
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
            {d.jupCount > 0 && <> Jupiter Perps: all {d.jupCount} open on-chain positions over $100 on SOL, ETH, BTC ({usd(d.jupUsd)} at mark), read{d.jupAt ? ` at ${hhmm(d.jupAt)}${Date.now() - d.jupAt > 3_600_000 ? ` (${Math.round((Date.now() - d.jupAt) / 3_600_000)}h old)` : ""}` : ""}. They close at the oracle price against the JLP pool, not into a book, so they are shown as &quot;+ Jupiter&quot; and kept out of the risk color.</>}
          </p>
          <table className={`${styles.table} ${styles.overview}`}>
            <thead><tr><th>Market</th><th>Price</th><th>Open interest (seen)</th><th>If price falls 10%</th><th>If price rises 10%</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.symbol}>
                  <td><Link href={`/m/${r.symbol}`} className={styles.sym}>{r.symbol}</Link></td>
                  <td>{r.mark < 1 ? r.mark.toPrecision(3) : r.mark.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                  <td>{usd(r.oi)} <span className={styles.muted}>({r.seen.pct == null ? "?" : Math.round(r.seen.pct)}%)</span></td>
                  <Cell s={r.down} r={r.downRisk} jup={r.jupDown} />
                  <Cell s={r.up} r={r.upRisk} jup={r.jupUp} />
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <footer className={styles.foot}>Read-only. Data: Pacifica API, Jupiter Perps program accounts (Solana RPC), Phoenix perp API, Jupiter quotes. Not financial advice. <Link href="/data">Data feed</Link></footer>
    </main>
  );
}
