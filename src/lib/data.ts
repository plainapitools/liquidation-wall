/* eslint-disable @typescript-eslint/no-explicit-any -- untyped third-party JSON */
// Server-only data: Pacifica perps (positions, books, prices), Jupiter Perps (on-chain positions), Phoenix perps (books), Jupiter spot quotes.
import { jupLiq } from "./wall.ts";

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
  // Shared Next.js data cache (not a per-instance Map): every serverless instance sees the same mark for 30s,
  // so the home page and /m/SOL compute liquidation totals from the same price.
  const d = await getJson(`${PAC}/info/prices`, 4, 30);
  return (d.data ?? []).map((m: any) => ({
    symbol: m.symbol, mark: Number(m.mark), oi: Number(m.open_interest) * Number(m.mark),
    funding: Number(m.funding), volume24h: Number(m.volume_24h),
  })).sort((a: Market, b: Market) => b.oi - a.oi);
}

/** venue absent = Pacifica (older snapshots have no venue field). */
export type Position = { account: string; name?: string; venue?: "jupiter"; symbol: string; side: "long" | "short"; size: number; entry: number; liq: number | null };
export type Snapshot = { positions: Position[]; accounts: number; failed: number; at: number; jup?: { positions: number; at: number } | null };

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

// Jupiter Perps (JLP pool markets). Layout: public IDL (github.com/julianfssen/jupiter-perps-anchor-idl-parsing),
// checked on-chain 2026-12-04: Position accounts are now 216 bytes (IDL says 210; the 6 new bytes are at the end).
const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const JUP = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
const JUP_CUSTODY: Record<string, string> = {
  SOL: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz", ETH: "AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn", BTC: "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm",
};
const STABLE_CUSTODY = ["G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa", "4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk"]; // USDC, USDT (short collateral)

async function rpc(method: string, params: unknown[]): Promise<any> {
  for (let i = 0; ; i++) {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(120_000) });
    const j = r.ok ? await r.json() : null;
    if (j?.result) return j.result;
    if (i >= 5) throw new Error(`rpc ${method} ${r.status} ${JSON.stringify(j?.error ?? "")}`);
    await sleep(5000 * (i + 1)); // public RPC: ~1 getProgramAccounts at a time, 429 otherwise
  }
}

const u64 = (b: Buffer, o: number) => Number(b.readBigUInt64LE(o)) / 1e6; // USD and prices have 6 decimals
const u128 = (b: Buffer, o: number) => b.readBigUInt64LE(o) + (b.readBigUInt64LE(o + 8) << BigInt(64));
function bs58(b: Buffer): string {
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = BigInt("0x" + b.toString("hex")), s = "";
  const B58 = BigInt(58);
  while (n > BigInt(0)) { s = A[Number(n % B58)] + s; n /= B58; }
  for (const x of b) { if (x) break; s = "1" + s; }
  return s;
}

/**
 * Every open Jupiter Perps position on SOL, ETH and BTC, read straight from chain (getProgramAccounts per custody).
 * `size` is in tokens (size_usd / entry), like Pacifica's; `account` is the owner wallet.
 */
export async function jupPositions(minUsd = 100): Promise<Position[]> {
  // Custody.fundingRateState.cumulativeInterestRate (u128 at byte 262). Borrow fee = (rate - position snapshot) x size / 1e9,
  // using the rate of the position's collateral custody (longs: the market token, shorts: USDC or USDT).
  const all = [...Object.values(JUP_CUSTODY), ...STABLE_CUSTODY];
  const cust = await rpc("getMultipleAccounts", [all, { encoding: "base64", dataSlice: { offset: 262, length: 16 } }]);
  const rate = new Map(all.map((k, i) => [k, u128(Buffer.from(cust.value[i].data[0], "base64"), 0)]));
  const open: { pk: string; symbol: string; b: Buffer }[] = [];
  for (const symbol of Object.keys(JUP_CUSTODY)) { // sequential on purpose: public RPC refuses parallel getProgramAccounts
    // ~600K Position accounts per custody, most closed (size 0) and kept for reuse; memcmp cannot test "> 0", so slice small.
    // Slice from byte 152: side u8, price, size_usd, collateral_usd, realised_pnl, cumulative_interest_snapshot u128.
    const accts = await rpc("getProgramAccounts", [JUP, { encoding: "base64", dataSlice: { offset: 152, length: 49 }, filters: [{ dataSize: 216 }, { memcmp: { offset: 72, bytes: JUP_CUSTODY[symbol] } }] }]);
    for (const a of accts) {
      const b = Buffer.from(a.account.data[0], "base64");
      if (u64(b, 9) >= minUsd && u64(b, 1) > 0) open.push({ pk: a.pubkey, symbol, b }); // ponytail: dust under $100 dropped to keep the snapshot small
    }
  }
  // Second pass, open positions only: owner wallet (bytes 8..40) and collateral custody (104..136).
  const out: Position[] = [];
  for (let i = 0; i < open.length; i += 100) {
    const r = await rpc("getMultipleAccounts", [open.slice(i, i + 100).map((o) => o.pk), { encoding: "base64", dataSlice: { offset: 8, length: 128 } }]);
    r.value.forEach((v: any, k: number) => {
      if (!v) return;
      const { symbol, b } = open[i + k], h = Buffer.from(v.data[0], "base64");
      const r0 = rate.get(bs58(h.subarray(96, 128)));
      const sizeUsd = u64(b, 9), entry = u64(b, 1), side = b[0] === 1 ? "long" : "short";
      const borrow = r0 == null ? 0 : Number(((r0 - u128(b, 33)) * b.readBigUInt64LE(9)) / BigInt(1e9)) / 1e6;
      out.push({ account: bs58(h.subarray(0, 32)), venue: "jupiter", symbol, side, size: sizeUsd / entry, entry, liq: jupLiq(side, entry, sizeUsd, u64(b, 17), borrow) });
    });
  }
  return out;
}

// Written every ~10 min by .github/workflows/snapshot.yml to the `data` branch.
export const SNAPSHOT = "https://raw.githubusercontent.com/plainapitools/liquidation-wall/data/snapshot.json";

/** Latest position snapshot. Falls back to a small live crawl only if the snapshot cannot be read. */
export async function positions(): Promise<Snapshot> {
  return cached("pos", 60_000, async () => {
    const snap = await getJson(SNAPSHOT, 2, 60).catch(() => null);
    if (Array.isArray(snap?.positions)) return snap as Snapshot;
    return crawl(60, 2); // ponytail: emergency path, ~60 accounts fit the rate limit in one request
  });
}

/** JLP pool size (Jupiter's public jlp-info): total and per-asset pool value in USD. null if unreachable. */
export async function jlp(): Promise<{ totalUsd: number; assets: Record<string, number> } | null> {
  return cached("jlp", 300_000, async () => {
    const d = await getJson("https://perps-api.jup.ag/v1/jlp-info", 2);
    const assets: Record<string, number> = {};
    for (const c of d.custodies ?? []) assets[c.symbol] = Number(c.aumUsd) / 1e6;
    return { totalUsd: Number(d.aumUsd) / 1e6, assets };
  }).catch((e) => { console.error(e); return null; });
}

export type Candle = { t: number; o: number; h: number; l: number; c: number };

/** Pacifica 1-minute candles (past data never changes, so cached for a day). */
export async function klines(symbol: string, start: number, end: number): Promise<Candle[]> {
  const d = await getJson(`${PAC}/kline?symbol=${symbol}&interval=1m&start_time=${start}&end_time=${end}`, 4, 86400);
  return (d.data ?? []).map((k: any) => ({ t: k.t, o: Number(k.o), h: Number(k.h), l: Number(k.l), c: Number(k.c) }));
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
