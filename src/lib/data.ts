/* eslint-disable @typescript-eslint/no-explicit-any -- untyped third-party JSON */
// Server-only data: Pacifica perps (positions, books, prices), Phoenix perps (books), Jupiter spot quotes.

const PAC = "https://api.pacifica.fi/api/v1";
const PHX = "https://perp-api.phoenix.trade";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
// Spot mints for symbols that also trade as Solana tokens (for the Jupiter spot ladder).
export const SPOT: Record<string, { mint: string; decimals: number }> = {
  SOL: { mint: "So11111111111111111111111111111111111111112", decimals: 9 },
  BTC: { mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", decimals: 8 },
  ETH: { mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", decimals: 8 },
};

// In-flight promises are shared, so two cold requests never start the same crawl twice.
const cache = new Map<string, { at: number; v: Promise<unknown> }>();
function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as Promise<T>;
  const v = fn();
  cache.set(key, { at: Date.now(), v });
  v.catch(() => { if (cache.get(key)?.v === v) cache.delete(key); });
  return v;
}

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

// Pacifica rate limit: `ratelimit: "credits";r=<left>;t=<seconds to reset>`, 1000 credits per 60s, ~10 per call.
function resetMs(r: Response): number | null {
  const m = /r=(\d+);t=(\d+)/.exec(r.headers.get("ratelimit") ?? "");
  return m && Number(m[1]) < 150 ? (Number(m[2]) + 1) * 1000 : null;
}

// revalidate > 0 uses the shared Next.js data cache (survives across serverless instances on Vercel).
async function getJson(url: string, tries = 4, revalidate = 0): Promise<any> {
  for (let i = 0; ; i++) {
    const init: RequestInit & { next?: { revalidate: number } } = revalidate > 0 ? { next: { revalidate } } : { cache: "no-store" };
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
    const wait = resetMs(r);
    if ((r.status === 429 || r.status >= 500) && i < tries - 1) { await sleep(wait ?? 2000 * 2 ** i); continue; }
    if (wait) await sleep(wait); // budget nearly spent: pause before the next call instead of hitting 429
    if (r.status === 400) return r.json().catch(() => ({ error: "400" }));
    if (!r.ok) throw new Error(`${r.status} ${url.split("?")[0]}`);
    return r.json();
  }
}

/** Run `fn` over items with at most `n` in flight. */
export async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

export type Market = { symbol: string; mark: number; oi: number; funding: number; volume24h: number };

export async function markets(): Promise<Market[]> {
  return cached("markets", 30_000, async () => {
    const d = await getJson(`${PAC}/info/prices`);
    return (d.data ?? []).map((m: any) => ({
      symbol: m.symbol, mark: Number(m.mark), oi: Number(m.open_interest) * Number(m.mark),
      funding: Number(m.funding), volume24h: Number(m.volume_24h),
    })).sort((a: Market, b: Market) => b.oi - a.oi);
  });
}

export type Position = { account: string; name?: string; symbol: string; side: "long" | "short"; size: number; entry: number; liq: number | null };
export type Snapshot = { positions: Position[]; accounts: number; failed: number; at: number };

/**
 * Every open position of the top `topN` Pacifica leaderboard accounts by open interest, with its liquidation price.
 * Slow by design (~10 credits per account, 1000 credits/min), so it runs in a GitHub Action, not on a request.
 */
export async function crawl(topN = 400, concurrency = 2): Promise<Snapshot> {
  const lb = (await getJson(`${PAC}/leaderboard`)).data ?? [];
  const top = lb.filter((a: any) => Number(a.oi_current) > 0).sort((a: any, b: any) => Number(b.oi_current) - Number(a.oi_current)).slice(0, topN);
  const lists = await pool(top, concurrency, async (a: any) => {
    const d = await getJson(`${PAC}/positions?account=${a.address}`).catch(() => null);
    if (!Array.isArray(d?.data)) return null;
    return d.data.map((p: any): Position => {
      const liq = Number(p.liquidation_price);
      return {
        account: a.address, name: a.privacy_mode ? undefined : a.username || undefined,
        symbol: p.symbol, side: p.side === "bid" ? "long" : "short",
        size: Number(p.amount), entry: Number(p.entry_price),
        liq: Number.isFinite(liq) && liq > 0 ? liq : null, // <= 0: not liquidatable within today's range with other positions frozen
      };
    }) as Position[];
  });
  const ok = lists.filter((l) => l != null);
  return { positions: ok.flat(), accounts: ok.length, failed: lists.length - ok.length, at: Date.now() };
}

// Written every ~10 min by .github/workflows/snapshot.yml to the `data` branch.
const SNAPSHOT = "https://raw.githubusercontent.com/plainapitools/liquidation-wall/data/snapshot.json";

/** Latest position snapshot. Falls back to a small live crawl only if the snapshot cannot be read. */
export async function positions(): Promise<Snapshot> {
  return cached("pos", 60_000, async () => {
    const snap = await getJson(SNAPSHOT, 2, 60).catch(() => null);
    if (Array.isArray(snap?.positions)) return snap as Snapshot;
    return crawl(60, 2); // ponytail: emergency path, ~60 accounts fit the rate limit in one request
  });
}

export type Level = { price: number; usd: number };

/** Pacifica bids and asks, aggregated wide enough to cover a ~20% move. */
export async function pacBook(symbol: string, mark: number): Promise<{ bids: Level[]; asks: Level[] } | null> {
  return cached(`pb:${symbol}`, 15_000, async () => {
    // agg_level is a multiple of the tick; pick one so 10 levels span about 20% of price.
    const tickGuess = Math.pow(10, Math.floor(Math.log10(mark)) - 3);
    const agg = Math.max(1, Math.round((mark * 0.02) / tickGuess));
    const d = await getJson(`${PAC}/book?symbol=${symbol}&agg_level=${agg}`);
    const [b, a] = d.data?.l ?? [[], []];
    const lv = (x: any) => ({ price: Number(x.p), usd: Number(x.p) * Number(x.a) });
    return { bids: b.map(lv), asks: a.map(lv) };
  }).catch((e) => { console.error(e); return null; }); // null = unknown book, never "empty book"
}

/** Phoenix perp bids and asks (public L2). Empty if Phoenix does not list the symbol. */
export async function phxBook(symbol: string): Promise<{ bids: Level[]; asks: Level[] }> {
  return cached(`xb:${symbol}`, 15_000, async () => {
    const d = await getJson(`${PHX}/v1/view/orderbook/${symbol}`).catch(() => null);
    const lv = (x: [number, number]) => ({ price: Number(x[0]), usd: Number(x[0]) * Number(x[1]) });
    return { bids: (d?.bids ?? []).map(lv), asks: (d?.asks ?? []).map(lv) };
  });
}

/** Jupiter spot: USDC you get selling `usd` worth of the token now (all Solana DEXs). */
export async function spotSell(symbol: string, usd: number, mark: number): Promise<number | null> {
  const s = SPOT[symbol];
  if (!s) return null;
  const raw = BigInt(Math.floor((usd / mark) * 10 ** s.decimals)).toString();
  return cached(`sp:${symbol}:${Math.round(usd)}`, 60_000, async () => {
    const d = await getJson(`https://api.jup.ag/swap/v1/quote?inputMint=${s.mint}&outputMint=${USDC}&amount=${raw}&slippageBps=5000&restrictIntermediateTokens=true`).catch(() => null);
    return d?.outAmount ? Number(d.outAmount) / 1e6 : null;
  });
}
