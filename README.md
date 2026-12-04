# Liquidation Wall

**Where Solana perp traders get force-closed if price moves, and whether the order books can take it.**

Centralized exchanges have liquidation heatmaps. Solana's perp DEXs publish every position on-chain or through public APIs, but nobody shows the picture: how much gets liquidated at each price, and whether there is enough resting liquidity to absorb it, or whether liquidations will feed on themselves.

Built during the Solana Foundation **Perps and Prediction Markets** hackathon (Dec 2026).

## What it shows

- **Hero chart (home)**: SOL liquidations from the current price outward. Top: Pacifica positions against the Pacifica order book. Bottom: Jupiter Perps positions on their own scale, as a share of the JLP pool for that asset (they close against the pool, not a book, so they are never compared with the book line).
- **All markets**: for every Pacifica perp market, the notional that gets liquidated if price falls or rises 10%, against the resting bids or asks inside that same range, ranked by cascade risk.
- **Market view**, for example SOL or BTC:
  - **Move slider**: from -20% to +20% in 1% steps. For each move it shows how much gets force-sold (longs) or force-bought (shorts), how many positions are affected, how much Pacifica book sits in that range, and a cascade-risk label. Phoenix depth in the same range is shown separately as cross-venue depth.
  - **Heatmap**: liquidation notional in every 1% price band, from -40% to +40%.
  - **Closest to liquidation**: the biggest positions nearest their liquidation price.
  - **Coverage**: how much of the exchange's own open interest the crawled positions represent, per market.
  - **Spot check**: for SOL, BTC and ETH, what the -10% liquidation volume would fetch if it were dumped on Solana spot DEXs, quoted live through Jupiter.

- **Jupiter Perps (on-chain)**: every open position over $100 on the three JLP markets (SOL, ETH, BTC), read straight from Solana `Position` accounts with the liquidation price rebuilt from [Jupiter's formula](https://docs.jup.ag/user-docs/trade/perps/liquidation). Pool size comes from Jupiter's public `jlp-info`. Liquidations there close at the oracle price against the JLP pool, so they are shown beside the book risk, not inside it.
- **`/replay`**: replays a real day (Dec 3, Pacifica 1-minute candles) over today's wall: "what if that fall happened again from here".
- **My positions** (`/api/me?wallet=`): paste a Pacifica or Jupiter Perps wallet. It shows your liquidation price, distance, and how much other liquidation volume fires before price reaches you (for Pacifica, against the Pacifica book; for Jupiter, without a book ratio). Pacifica is read live; Jupiter comes from the latest snapshot, whose time is shown. A Pacifica error shows "could not load", never "no positions".
- **Share cards**: each market page has a generated Open Graph image with its own numbers.

Read-only. No wallet connect, no keys.

## How it works

| Data | Source |
|---|---|
| Open positions with liquidation prices | Pacifica `GET /api/v1/leaderboard`, then `GET /api/v1/positions?account=` for the 400 largest leaderboard accounts by open interest |
| Jupiter Perps positions | Solana RPC `getProgramAccounts` on the Jupiter Perps program (`PERPHjGB...`), per custody; pool size from `https://perps-api.jup.ag/v1/jlp-info` |
| Prices, open interest, funding, volume | Pacifica `GET /api/v1/info/prices` |
| Order books | Pacifica `GET /api/v1/book?symbol=&agg_level=` and Phoenix `GET https://perp-api.phoenix.trade/v1/view/orderbook/{symbol}` |
| Spot exit | Jupiter `GET https://api.jup.ag/swap/v1/quote` (SOL, cbBTC, ETH into USDC) |

Positions are crawled (and Jupiter read from chain) by a GitHub Action every 10 minutes (`.github/workflows/snapshot.yml`, `npm run snapshot`). The crawl paces itself on Pacifica's rate-limit headers (1000 credits per minute, about 10 per account, so ~4 minutes) and publishes one `snapshot.json` to the `data` branch. If the Jupiter read fails, the Action keeps the last good Jupiter positions and their timestamp (`jup.at`), and the UI shows how old they are. The app only reads that file (cached 60s), so no request ever waits for a crawl. Order books and prices are fetched live. If a book cannot be loaded the risk shows "unknown", never "high".

**Coverage**: the leaderboard holds the top accounts by equity, so it does not hold every position. The app shows, per market, crawled notional against Pacifica's own `open_interest x mark` (typically 10-40%, not all of it). This assumes `open_interest` counts one side; if it counts both, coverage is double the figure shown. Not verified.

**Liquidated notional** = position size x liquidation price, for positions whose liquidation price lies between the current mark and the moved price. Positions with no price-based liquidation (cross-margin accounts with enough collateral; Pacifica reports a negative liquidation price) are excluded.

**Cascade risk**: liquidated notional vs. resting Pacifica book in the same range. "High" means liquidations exceed the book, so forced selling would push price further and trigger more liquidations. Only the Pacifica book counts, because that is where Pacifica liquidations fill; Phoenix helps only through arbitrage. The book is a snapshot: market makers pulling quotes in a cascade would make it worse, so treat the ratio as an estimate.

**Do liquidations hit the book?** Yes, per [Pacifica's liquidation docs](https://pacifica.gitbook.io/docs/trading-on-pacifica/liquidations): positions are first closed with market (IOC) orders into the order book, in chunks, and only enough to restore maintenance margin (partial liquidation). If equity falls below 2/3 of maintenance margin, the account goes to a backstop liquidator; auto-deleveraging is the last resort. So the liquidated notional here is an upper bound on what is sold into the book at each price.

**Cross margin**: Pacifica's per-position liquidation price assumes every other position in the account stays still. In a correlated dump (SOL, ETH and alts falling together) cross accounts get liquidated earlier than their listed prices, so the real wall sits closer to price than shown. A negative liquidation price means "not reachable with other positions frozen", not "safe".

## Why Solana

Jupiter Perps keeps every position in public Solana accounts, so its wall is read from chain with no trust in an API. Pacifica uses Solana wallets and Solana deposits and withdrawals ([Pacifica docs](https://pacifica.gitbook.io/docs)); its positions and books here come from its public REST API, not from chain. Jupiter routes spot across Solana DEXs. Together that allows a cross-venue risk view without privileged data.

## Run it

```bash
npm install
npm run dev      # http://localhost:3000
npm run check    # checks for the liquidation and book math
```

No API keys needed.

## Limits

- Pacifica positions come from its 400 largest leaderboard accounts, a part of exchange open interest (shown per market). Phoenix contributes order books but not positions yet (trader accounts need decoding). Jupiter Perps covers only SOL, ETH and BTC, and only positions over $100; its liquidation price leaves out price impact and borrow fees accrued after the last pool update.
- Liquidation prices come from the venue and change as collateral and prices move. The data is a snapshot, refreshed about every 10 minutes (GitHub schedules can run late).
- This is not financial advice.
