import type { Metadata } from "next";
import Link from "next/link";
import { klines, markets, pacBook, positions } from "@/lib/data";
import { absorb, bins, liquidated } from "@/lib/wall";
import styles from "../page.module.css";
import Replay from "./Replay";

// A real sharp drop, found in Pacifica 1-minute candles: SOL -9.8%, BTC -12.3%, ETH -9.4% between 04:00 and 11:00 UTC.
const START = Date.UTC(2026, 11, 3, 4), END = Date.UTC(2026, 11, 3, 11);
const SYMS = ["SOL", "BTC", "ETH"];

export const metadata: Metadata = { title: "Crash replay: Dec 3, 2026", description: "A real crash, minute by minute, replayed over today's liquidation wall." };

export default async function Page({ searchParams }: { searchParams: Promise<{ symbol?: string }> }) {
  const q = ((await searchParams).symbol ?? "").toUpperCase();
  const symbol = SYMS.includes(q) ? q : "SOL";
  const tabs = <p className={styles.note}>{SYMS.map((s) => <Link key={s} href={`/replay?symbol=${s}`} className={s === symbol ? styles.sym : ""} style={{ marginRight: 16 }}>{s}</Link>)}</p>;
  try {
    const [ms, pos, ks] = await Promise.all([markets(), positions(), klines(symbol, START, END)]);
    const m = ms.find((x) => x.symbol === symbol);
    if (!m || !ks.length) throw new Error(`no data for ${symbol}`);
    const book = await pacBook(symbol, m.mark);
    const pac = pos.positions.filter((p) => !p.venue), jup = pos.positions.filter((p) => p.venue === "jupiter");
    const o = ks[0].o;
    let lo = 0;
    // Each minute: that day's % move from 04:00 applied to today's price; liquidations count the lowest point reached so far.
    const steps = ks.map((k) => {
      lo = Math.min(lo, k.l / o - 1);
      const to = m.mark * (1 + lo);
      return {
        t: k.t, then: k.c, pct: (k.c / o - 1) * 100, lo: lo * 100,
        pac: liquidated(pac, symbol, m.mark, to).usd, jup: liquidated(jup, symbol, m.mark, to).usd, book: book ? absorb(book, m.mark, to) : null,
      };
    });
    const wall = bins(pos.positions, symbol, m.mark, 20).filter((b) => b.pct <= 0 && b.pct >= Math.floor(lo * 100) - 3).map((b) => ({ pct: b.pct, usd: b.longUsd }));
    return (
      <main className={styles.main}>
        <p><Link href="/" className={styles.note}>← All markets</Link></p>
        <header className={styles.head}>
          <h1>Crash replay</h1>
          <p className={styles.verdict}>On Dec 3, 2026, {symbol} fell {Math.abs(lo * 100).toFixed(1)}% on Pacifica in under 6 hours. What if it happened again, from today&apos;s price, into today&apos;s positions?</p>
        </header>
        {tabs}
        <Replay symbol={symbol} mark={m.mark} steps={steps} wall={wall} />
        <p className={styles.note}>
          Honest label: this is <b>today&apos;s wall vs that day&apos;s price path</b>. Positions are from the latest snapshot ({new Date(pos.at).toUTCString()}), not from Dec 3; the Dec 3 wall is not stored anywhere public.
          Price is Dec 3&apos;s minute-by-minute % move from 04:00 UTC (Pacifica 1-minute candles) applied to today&apos;s {symbol} price. Liquidated counts every long whose liquidation price the path has reached so far.
          The book is today&apos;s resting Pacifica bids, which in a real cascade would thin out as market makers pull quotes. Liquidation prices assume other positions stay still.
        </p>
      </main>
    );
  } catch (e) {
    console.error(e);
    return <main className={styles.main}><h1>Crash replay</h1>{tabs}<p className={styles.err}>Could not load the replay data right now. Try again in a minute.</p></main>;
  }
}
