# Liquidation Wall

**Where Solana perp traders get force-closed if price moves, and whether the order books can take it.**

Centralized exchanges have liquidation heatmaps. Solana's perp DEXs publish every position on-chain or through public APIs, but nobody shows the picture: how much gets liquidated at each price, and whether there is enough resting liquidity to absorb it, or whether liquidations will feed on themselves.

Built during the Solana Foundation **Perps and Prediction Markets** hackathon (Dec 2026).

## What it shows

- **All markets**: for every Pacifica perp market, the notional that gets liquidated if price falls or rises 10%, against the resting bids or asks inside that same range, ranked by cascade risk.
- **Market view**, for example SOL or BTC:
  - **Move slider**: from -20% to +20% in 1% steps. For each move it shows how much gets force-sold (longs) or force-bought (shorts), how many positions are affected, how much Pacifica book sits in that range, and a cascade-risk label. Phoenix depth in the same range is shown separately as cross-venue depth.
  - **Heatmap**: liquidation notional in every 1% price band, from -40% to +40%.
  - **Closest to liquidation**: the biggest positions nearest their liquidation price.
  - **Coverage**: how much of the exchange's own open interest the crawled positions represent, per market.
  - **Spot check**: for SOL, BTC and ETH, what the -10% liquidation volume would fetch if it were dumped on Solana spot DEXs, quoted live through Jupiter.

Read-only. No wallet, no keys.

## How it works

| Data | Source |
|---|---|
| Open positions with liquidation prices | Pacifica `GET /api/v1/leaderboard`, then `GET /api/v1/positions?account=` for the 400 largest leaderboard accounts by open interest |
| Prices, open interest, funding, volume | Pacifica `GET /api/v1/info/prices` |
| Order books | Pacifica `GET /api/v1/book?symbol=&agg_level=` and Phoenix `GET https://perp-api.phoenix.trade/v1/view/orderbook/{symbol}` |
| Spot exit | Jupiter `GET https://api.jup.ag/swap/v1/quote` (SOL, cbBTC, ETH into USDC) |

Positions are crawled by a GitHub Action every 10 minutes (`.github/workflows/snapshot.yml`, `npm run snapshot`). The crawl paces itself on Pacifica's rate-limit headers (1000 credits per minute, about 10 per account, so ~4 minutes) and publishes one `snapshot.json` to the `data` branch. The app only reads that file (cached 60s), so no request ever waits for a crawl. Order books and prices are fetched live. If a book cannot be loaded the risk shows "unknown", never "high".

**Coverage**: the leaderboard holds the top accounts by equity, so it does not hold every position. The app shows, per market, crawled notional against Pacifica's own `open_interest x mark` (typically 10-40%, not all of it). This assumes `open_interest` counts one side; if it counts both, coverage is double the figure shown. Not verified.

**Liquidated notional** = position size x liquidation price, for positions whose liquidation price lies between the current mark and the moved price. Positions with no price-based liquidation (cross-margin accounts with enough collateral; Pacifica reports a negative liquidation price) are excluded.

**Cascade risk**: liquidated notional vs. resting Pacifica book in the same range. "High" means liquidations exceed the book, so forced selling would push price further and trigger more liquidations. Only the Pacifica book counts, because that is where Pacifica liquidations fill; Phoenix helps only through arbitrage. The book is a snapshot: market makers pulling quotes in a cascade would make it worse, so treat the ratio as an estimate.

**Do liquidations hit the book?** Yes, per [Pacifica's liquidation docs](https://pacifica.gitbook.io/docs/trading-on-pacifica/liquidations): positions are first closed with market (IOC) orders into the order book, in chunks, and only enough to restore maintenance margin (partial liquidation). If equity falls below 2/3 of maintenance margin, the account goes to a backstop liquidator; auto-deleveraging is the last resort. So the liquidated notional here is an upper bound on what is sold into the book at each price.

**Cross margin**: Pacifica's per-position liquidation price assumes every other position in the account stays still. In a correlated dump (SOL, ETH and alts falling together) cross accounts get liquidated earlier than their listed prices, so the real wall sits closer to price than shown. A negative liquidation price means "not reachable with other positions frozen", not "safe".

## Why Solana

Solana perp DEXs (Pacifica, Phoenix) settle on Solana and expose positions and books publicly, and Jupiter routes spot across every Solana DEX. That makes an exchange-wide, cross-venue risk view possible without privileged data.

## Run it

```bash
npm install
npm run dev      # http://localhost:3000
npm run check    # checks for the liquidation and book math
```

No API keys needed.

## Limits

- Pacifica positions come from its 400 largest leaderboard accounts, a part of exchange open interest (shown per market). Phoenix contributes order books but not positions yet (trader accounts need decoding).
- Liquidation prices come from the venue and change as collateral and prices move. The data is a snapshot, refreshed about every 10 minutes (GitHub schedules can run late).
- This is not financial advice.
