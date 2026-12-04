"use client";
import { useEffect, useState } from "react";
import styles from "../page.module.css";
import { useWidth } from "../useWidth";

type Step = { t: number; then: number; pct: number; lo: number; pac: number; jup: number; book: number | null };
type Band = { pct: number; usd: number };

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${Math.round(n)}`);
const px = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 });
const hhmm = (t: number) => new Date(t).toISOString().slice(11, 16);
const H = 340, L = 44, T = 12, B = 24, FS = 12; // viewBox as wide as the element: text stays FS px

export default function Replay({ symbol, mark, steps, wall }: { symbol: string; mark: number; steps: Step[]; wall: Band[] }) {
  const [wref, W] = useWidth();
  const MID = Math.round(W * 0.7), R = W - 10;
  const [i, setI] = useState(0);
  const [play, setPlay] = useState(false);
  useEffect(() => {
    if (!play) return;
    const id = setInterval(() => setI((n) => Math.min(n + 1, steps.length - 1)), 50);
    return () => clearInterval(id);
  }, [play, steps.length]);
  useEffect(() => { if (i >= steps.length - 1) setPlay(false); }, [i, steps.length]);

  const s = steps[i];
  const yMin = Math.min(...wall.map((b) => b.pct), ...steps.map((x) => x.lo)) - 0.5, yMax = Math.max(1, ...steps.map((x) => x.pct));
  const y = (p: number) => T + ((yMax - p) / (yMax - yMin)) * (H - T - B);
  const x = (k: number) => L + (k / Math.max(1, steps.length - 1)) * (MID - L - 10);
  const path = (n: number) => steps.slice(0, n + 1).map((p, k) => `${k ? "L" : "M"}${x(k)},${y(p.pct)}`).join("");
  const maxBand = Math.max(1, ...wall.map((b) => b.usd));
  const bh = Math.max(2, (y(0) - y(1)) * 0.8);

  return (
    <section>
      <div className={styles.slider}>
        <button className={styles.share} onClick={() => { if (i >= steps.length - 1) setI(0); setPlay(!play); }}>{play ? "Pause" : i >= steps.length - 1 ? "Replay" : "Play"}</button>
        <label>{hhmm(s.t)} UTC</label>
        <input type="range" min={0} max={steps.length - 1} value={i} onChange={(e) => { setPlay(false); setI(Number(e.target.value)); }} aria-label="Minute" />
      </div>
      <p className={styles.verdict}>
        {symbol} {s.pct >= 0 ? "+" : ""}{s.pct.toFixed(1)}% (then ${px(s.then)}, as if today ${px(mark * (1 + s.pct / 100))}).{" "}
        {s.pac + s.jup < 1000 ? "No liquidations yet." : <>Low so far {s.lo.toFixed(1)}%: <b className={styles.high}>{usd(s.pac + s.jup)}</b> of longs force-closed.</>}
      </p>
      <div ref={wref}><svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${symbol} Dec 3 price path over today's liquidation wall`} style={{ display: "block", marginTop: 16 }}>
        {wall.map((b) => {
          const hit = s.lo <= b.pct + 0.5;
          return (
            <g key={b.pct}>
              <line x1={L} x2={R} y1={y(b.pct)} y2={y(b.pct)} stroke="var(--line)" strokeDasharray={b.pct ? "2 4" : undefined} />
              <text x={L - 6} y={y(b.pct) + 4} fill="var(--muted)" fontSize={FS} textAnchor="end">{b.pct}%</text>
              <rect x={MID} y={y(b.pct) - bh / 2} height={bh} width={Math.max(b.usd ? 1 : 0, (b.usd / maxBand) * (R - MID))} fill={hit ? "var(--bad)" : "var(--accent)"} opacity={hit ? 1 : 0.5}>
                <title>{`${b.pct}% (${px(mark * (1 + b.pct / 100))} today): ${usd(b.usd)} of longs`}</title>
              </rect>
            </g>
          );
        })}
        <path d={path(steps.length - 1)} fill="none" stroke="var(--muted)" strokeOpacity="0.3" strokeWidth="1.5" />
        <path d={path(i)} fill="none" stroke="var(--fg)" strokeWidth="2" />
        <line x1={x(i)} x2={R} y1={y(s.lo)} y2={y(s.lo)} stroke="var(--bad)" strokeWidth="1.5" />
        <circle cx={x(i)} cy={y(s.pct)} r="4" fill="var(--warn)" />
        <text x={L} y={H - 6} fill="var(--muted)" fontSize={FS}>{hhmm(steps[0].t)} UTC</text>
        <text x={MID - 10} y={H - 6} fill="var(--muted)" fontSize={FS} textAnchor="end">{hhmm(steps[steps.length - 1].t)} UTC</text>
        <text x={R} y={H - 6} fill="var(--muted)" fontSize={FS} textAnchor="end">today&apos;s longs</text>
      </svg></div>
      <section className={styles.totals}>
        <div><span>Pacifica longs liquidated</span><b className={styles.real}>{usd(s.pac)}</b></div>
        <div><span>Pacifica bids in that range</span><b>{s.book == null ? "unknown" : usd(s.book)}</b></div>
        <div><span>Jupiter Perps longs liquidated</span><b className={styles.real}>{usd(s.jup)}</b></div>
      </section>
      <p className={styles.muted}>Line: Dec 3 price path. Red line: lowest point so far. Right: today&apos;s long positions (Pacifica + Jupiter Perps) in 1% bands of liquidation price; red = price reached the band.</p>
    </section>
  );
}
