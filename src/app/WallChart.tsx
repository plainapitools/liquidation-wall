// The wall as two pictures. Top: Pacifica liquidations from the price outward (longs left, shorts right) vs the Pacifica book (line).
// Bottom: Jupiter Perps liquidations, on their own scale: they close against the JLP pool, never the book.
import { useWidth } from "./useWidth";

type Row = { movePct: number; price: number; liqUsd: number; bookUsd: number | null; jupUsd: number };

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${Math.round(n)}`);
const H = 300, H2 = 150, L = 52, R = 12, T = 16, B = 44, FS = 12; // FS: real px, the viewBox is as wide as the element

export default function WallChart({ rows, mark, poolUsd }: { rows: Row[]; mark: number; poolUsd: number | null }) {
  const [ref, W] = useWidth();
  const x = (m: number) => L + ((m + 20) / 40) * (W - L - R);
  // Log scale from $1K: liquidations are often 100x smaller than the book, and both must stay readable.
  const top = Math.max(4, Math.ceil(Math.log10(Math.max(1, ...rows.map((r) => Math.max(r.liqUsd, r.bookUsd ?? 0))))));
  const y = (v: number) => H - B - (Math.max(0, Math.log10(Math.max(v, 1)) - 3) / (top - 3)) * (H - T - B);
  const bw = ((W - L - R) / 40) * 0.7;
  // Book line drawn per side so it does not join across the price line.
  const line = (side: Row[]) => side.filter((r) => r.bookUsd != null).map((r, i) => `${i ? "L" : "M"}${x(r.movePct)},${y(r.bookUsd!)}`).join("");
  const down = rows.filter((r) => r.movePct < 0).sort((a, b) => b.movePct - a.movePct), up = rows.filter((r) => r.movePct > 0);
  // Jupiter panel: linear, as % of the JLP pool for this asset (or plain USD if the pool size is unknown).
  const val = (r: Row) => (poolUsd ? (r.jupUsd / poolUsd) * 100 : r.jupUsd);
  const max2 = Math.max(poolUsd ? 0.1 : 1000, ...rows.map(val));
  const y2 = (v: number) => H2 - B + 20 - (v / max2) * (H2 - T - B + 20);
  const fmt2 = (v: number) => (poolUsd ? `${v < 10 ? v.toFixed(1) : Math.round(v)}%` : usd(v));
  const labels = [-20, -10, 0, 10, 20];
  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="SOL liquidation wall: Pacifica liquidations vs Pacifica order book by price move" style={{ display: "block" }}>
        {Array.from({ length: top - 2 }, (_, i) => 10 ** (i + 3)).map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray={v === 1000 ? undefined : "2 4"} />
            <text x={L - 6} y={y(v) + 4} fill="var(--muted)" fontSize={FS} textAnchor="end">{usd(v)}</text>
          </g>
        ))}
        {rows.map((r) => (
          <g key={r.movePct}>
            <title>{`${r.movePct > 0 ? "+" : ""}${r.movePct}% (${r.price.toFixed(2)}): ${usd(r.liqUsd)} Pacifica liquidated, book ${r.bookUsd == null ? "unknown" : usd(r.bookUsd)}`}</title>
            <rect x={x(r.movePct) - bw / 2} width={bw} y={y(r.liqUsd)} height={H - B - y(r.liqUsd)} fill={r.movePct < 0 ? "var(--accent)" : "var(--bad)"} />
          </g>
        ))}
        <path d={line(down)} fill="none" stroke="var(--fg)" strokeWidth="2" />
        <path d={line(up)} fill="none" stroke="var(--fg)" strokeWidth="2" />
        <line x1={x(0)} x2={x(0)} y1={T} y2={H - B} stroke="var(--warn)" strokeDasharray="4 4" />
        {labels.map((m) => (
          <g key={m}>
            <text x={x(m)} y={H - B + 18} fill={m ? "var(--muted)" : "var(--warn)"} fontSize={FS} textAnchor={m === 20 ? "end" : m === -20 ? "start" : "middle"}>{m ? `${m > 0 ? "+" : ""}${m}%` : "price now"}</text>
            <text x={x(m)} y={H - B + 34} fill="var(--muted)" fontSize={FS} textAnchor={m === 20 ? "end" : m === -20 ? "start" : "middle"}>${(mark * (1 + m / 100)).toFixed(2)}</text>
          </g>
        ))}
      </svg>
      <svg viewBox={`0 0 ${W} ${H2}`} width="100%" role="img" aria-label="SOL liquidations on Jupiter Perps by price move, as a share of the JLP pool" style={{ display: "block", marginTop: 8 }}>
        <text x={L} y={12} fill="var(--fg)" fontSize={FS}>Jupiter Perps: {poolUsd ? `% of ${usd(poolUsd)} SOL pool` : "pool, not the book"}</text>
        {[max2 / 2, max2].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y2(v)} y2={y2(v)} stroke="var(--line)" strokeDasharray="2 4" />
            <text x={L - 6} y={y2(v) + 4} fill="var(--muted)" fontSize={FS} textAnchor="end">{fmt2(v)}</text>
          </g>
        ))}
        <line x1={L} x2={W - R} y1={y2(0)} y2={y2(0)} stroke="var(--line)" />
        {rows.map((r) => (
          <g key={r.movePct}>
            <title>{`${r.movePct > 0 ? "+" : ""}${r.movePct}%: ${usd(r.jupUsd)} Jupiter liquidated${poolUsd ? ` (${((r.jupUsd / poolUsd) * 100).toFixed(1)}% of the pool)` : ""}`}</title>
            <rect x={x(r.movePct) - bw / 2} width={bw} y={y2(val(r))} height={y2(0) - y2(val(r))} fill={r.movePct < 0 ? "var(--accent)" : "var(--bad)"} opacity="0.55" />
          </g>
        ))}
        <line x1={x(0)} x2={x(0)} y1={T} y2={y2(0)} stroke="var(--warn)" strokeDasharray="4 4" />
      </svg>
    </div>
  );
}
