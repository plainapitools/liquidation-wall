import type { Metadata } from "next";
import Link from "next/link";
import styles from "../page.module.css";
import sample from "./sample.json";

// ponytail: placeholder, the owner must confirm or replace before the first email goes out.
const CONTACT_EMAIL = "nikasabbather@gmail.com";
const mail = (subject: string) => `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;

export const metadata: Metadata = {
  title: "Solana perps liquidation data feed",
  description: "Liquidation prices of every Jupiter Perps position over $100 and the top Pacifica accounts, in price bands per market, refreshed about every 10 minutes.",
};

// Collapse small leaf objects onto one line so the excerpt stays short.
const json = JSON.stringify(sample, null, 2).replace(/\{\s+([^{}]*?)\s+\}/g, (_, b: string) => `{ ${b.replace(/\s*\n\s*/g, " ")} }`);

const FIELDS: [string, string][] = [
  ["market", "Perp market symbol (SOL, ETH, BTC, and every Pacifica market)."],
  ["mark", "Mark price used to place the bands."],
  ["bands[].pct / price", "Price band, 1% wide, from -40% to +40% around mark."],
  ["bands[].long_liq_usd", "Notional of longs whose liquidation price sits in the band (size x liquidation price)."],
  ["bands[].short_liq_usd", "Same for shorts."],
  ["positions_nearest_liq[]", "venue, side, size, entry, liq_price per position."],
  ["coverage", "How many Jupiter positions and Pacifica accounts the snapshot holds."],
  ["generated_from_snapshot_at", "Time of the underlying snapshot."],
];

const p = { lineHeight: 1.55, maxWidth: 680 } as const;

export default function Page() {
  return (
    <main className={styles.main}>
      <p><Link href="/" className={styles.note}>← Liquidation Wall</Link></p>
      <header className={styles.head}>
        <h1>Liquidation data feed</h1>
        <p className={styles.verdict}>Where Solana perp positions get liquidated, by price band, for bots, alerts and front-ends. Open source, one snapshot about every 10 minutes.</p>
      </header>

      <h2>What it is</h2>
      <p style={p}>Every open Jupiter Perps position over $100 (SOL, ETH, BTC), read from Solana accounts, plus the positions of the top ~400 Pacifica accounts by open interest. Each position carries its liquidation price. We add them up by 1% price band per market, so you can see how much gets force-closed at each price.</p>
      <p style={p}><b>Limits, stated plainly.</b> It is a snapshot, not tick-level: about every 10 minutes, not real time. Jupiter coverage is complete for positions over $100. Pacifica is a crawl of the top accounts, so its numbers are a floor, not the full exchange (the site shows the share per market). Liquidation prices assume other positions stay still; in a correlated dump real liquidations come earlier.</p>

      <h2>Sample</h2>
      <p className={styles.note}>Real excerpt from the current snapshot (SOL, 3 bands, 2 positions). The positions are as in the public snapshot; the band layout is what the feed returns.</p>
      <pre style={{ overflowX: "auto", fontSize: 13, lineHeight: 1.45, padding: 14, border: "1px solid var(--line)", borderRadius: 6 }}>{json}</pre>

      <h2>Fields</h2>
      <table className={styles.table}>
        <tbody>{FIELDS.map(([k, v]) => <tr key={k}><td><code>{k}</code></td><td>{v}</td></tr>)}</tbody>
      </table>

      <h2>Use it for</h2>
      <ul style={p}>
        <li>Bot risk filters: skip or shrink a trade when a large liquidation band sits just beyond your stop.</li>
        <li>Cascade alerts: warn when the notional inside a few percent of price jumps.</li>
        <li>Perps front-ends and dashboards: draw the liquidation wall over your own chart.</li>
      </ul>

      <h2>Pricing</h2>
      <p style={p}><b>Free:</b> the public snapshot and this site stay free. Anyone can read the same file we use (<code>snapshot.json</code> on the <code>data</code> branch of the GitHub repo). You pay for support, a stable schema, and the extras below.</p>
      <table className={styles.table}>
        <thead><tr><th>Plan</th><th>Price</th><th>What you get</th></tr></thead>
        <tbody>
          <tr><td><b>Builder</b></td><td>$49 / month</td><td>Personal use. Bands and positions in the schema above, refreshed about every 10 minutes. API key and 7-day history: on request, built within 7 days of your order.</td></tr>
          <tr><td><b>Team</b></td><td>$199 / month</td><td>Commercial use. Everything in Builder. Webhook alert when a band crosses a threshold you set: on request, built within 7 days of your order.</td></tr>
          <tr><td><b>Custom</b></td><td>Talk to us</td><td>Data license, extra markets or venues, your own schema. Email us.</td></tr>
        </tbody>
      </table>
      <p className={styles.note}>Payment: USDC on Solana, by invoice, monthly. Cancel any month. No history is stored yet; it starts when the first customer asks for it.</p>
      <p><a href={mail("Liquidation feed")} className={styles.sym}>Email {CONTACT_EMAIL} →</a></p>

      <footer className={styles.foot}>Read-only data, not financial advice. <Link href="/">Back to the wall</Link></footer>
    </main>
  );
}
