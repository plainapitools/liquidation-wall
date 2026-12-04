// The wall as one picture: cumulative liquidations from the price outward (longs left, shorts right) vs the Pacifica book (line).
type Row = { movePct: number; price: number; liqUsd: number; bookUsd: number | null; jupUsd: number };

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${Math.round(n)}`);
const W = 640, H = 300, L = 52, R = 12, T = 16, B = 44;
const x = (m: number) => L + ((m + 20) / 40) * (W - L - R);

export default function WallChart({ rows, mark }: { rows: Row[]; mark: number }) {
  // Log scale from $1K: liquidations are often 100x smaller than the book, and both must stay readable.
  const top = Math.max(4, Math.ceil(Math.log10(Math.max(1, ...rows.map((r) => Math.max(r.liqUsd + r.jupUsd, r.bookUsd ?? 0))))));
  const y = (v: number) => H - B - (Math.max(0, Math.log10(Math.max(v, 1)) - 3) / (top - 3)) * (H - T - B);
  const bw = ((W - L - R) / 40) * 0.7;
  // Book line drawn per side so it does not join across the price line.
  const line = (side: Row[]) => side.filter((r) => r.bookUsd != null).map((r, i) => `${i ? "L" : "M"}${x(r.movePct)},${y(r.bookUsd!)}`).join("");
  const down = rows.filter((r) => r.movePct < 0).sort((a, b) => b.movePct - a.movePct), up = rows.filter((r) => r.movePct > 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="SOL liquidation wall: liquidations vs order book by price move" style={{ display: "block" }}>
      {Array.from({ length: top - 2 }, (_, i) => 10 ** (i + 3)).map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray={v === 1000 ? undefined : "2 4"} />
          <text x={L - 6} y={y(v) + 4} fill="var(--muted)" fontSize="14" textAnchor="end">{usd(v)}</text>
        </g>
      ))}
      {rows.map((r) => {
        const long = r.movePct < 0;
        return (
          <g key={r.movePct}>
            <title>{`${r.movePct > 0 ? "+" : ""}${r.movePct}% (${r.price.toFixed(2)}): ${usd(r.liqUsd)} Pacifica + ${usd(r.jupUsd)} Jupiter liquidated, book ${r.bookUsd == null ? "unknown" : usd(r.bookUsd)}`}</title>
            <rect x={x(r.movePct) - bw / 2} width={bw} y={y(r.liqUsd)} height={H - B - y(r.liqUsd)} fill={long ? "var(--accent)" : "var(--bad)"} />
            <rect x={x(r.movePct) - bw / 2} width={bw} y={y(r.liqUsd + r.jupUsd)} height={y(r.liqUsd) - y(r.liqUsd + r.jupUsd)} fill={long ? "var(--accent)" : "var(--bad)"} opacity="0.4" />
          </g>
        );
      })}
      <path d={line(down)} fill="none" stroke="var(--fg)" strokeWidth="2" />
      <path d={line(up)} fill="none" stroke="var(--fg)" strokeWidth="2" />
      <line x1={x(0)} x2={x(0)} y1={T} y2={H - B} stroke="var(--warn)" strokeDasharray="4 4" />
      {[-20, -10, 0, 10, 20].map((m) => (
        <text key={m} x={x(m)} y={H - B + 18} fill={m ? "var(--muted)" : "var(--warn)"} fontSize="14" textAnchor={m === 20 ? "end" : "middle"}>
          {m ? `${m > 0 ? "+" : ""}${m}%` : "price now"}
        </text>
      ))}
      {[-20, -10, 0, 10, 20].map((m) => (
        <text key={m} x={x(m)} y={H - B + 36} fill="var(--muted)" fontSize="14" textAnchor={m === 20 ? "end" : "middle"}>${(mark * (1 + m / 100)).toFixed(2)}</text>
      ))}
    </svg>
  );
}
