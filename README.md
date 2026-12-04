# Liquidation Wall

**Where Solana perp traders get force-closed if price moves, and whether the order books can take it.**

Centralized exchanges have liquidation heatmaps. Solana's perp DEXs publish every position on-chain or through public APIs, but nobody shows the picture: how much gets liquidated at each price, and whether there is enough resting liquidity to absorb it, or whether liquidations will feed on themselves.

Built during the Solana Foundation **Perps and Prediction Markets** hackathon (Dec 2026).

## What it shows

- **All markets**: for every Pacifica perp market, the notional that gets liquidated if price falls or rises 10%, against the resting bids or asks inside that same range, ranked by cascade risk.
- **Market view**, for example SOL or BTC:
  - **Move slider**: from -20% to +20%. For each move it shows how much gets force-sold (longs) or force-bought (shorts), how many positions are affected, how much book sits in that range on Pacifica plus Phoenix, and a cascade-risk label.
  - **Heatmap**: liquidation notional in every 1% price band, from -40% to +40%.
  - **Closest to liquidation**: the biggest positions nearest their liquidation price.
  - **Spot check**: for SOL, BTC and ETH, what the -10% liquidation volume would fetch if it were dumped on Solana spot DEXs, quoted live through Jupiter.

Read-only. No wallet, no keys.

## How it works

| Data | Source |
|---|---|
| Open positions with liquidation prices | Pacifica `GET /api/v1/leaderboard`, then `GET /api/v1/positions?account=` for the largest accounts by open interest (about 98% of leaderboard OI) |
| Prices, open interest, funding, volume | Pacifica `GET /api/v1/info/prices` |
| Order books | Pacifica `GET /api/v1/book?symbol=&agg_level=` and Phoenix `GET https://perp-api.phoenix.trade/v1/view/orderbook/{symbol}` |
| Spot exit | Jupiter `GET https://api.jup.ag/swap/v1/quote` (SOL, cbBTC, ETH into USDC) |

Positions are crawled on demand with a small concurrency limit and cached (Next.js data cache, 10 minutes per account), so the first load takes up to a minute and later loads are fast.

**Liquidated notional** = position size x liquidation price, for positions whose liquidation price lies between the current mark and the moved price. Positions with no price-based liquidation (cross-margin accounts with enough collateral; Pacifica reports a negative liquidation price) are excluded.

**Cascade risk**: liquidated notional vs. resting book in the same range. "High" means liquidations exceed the book, so forced selling would push price further and trigger more liquidations.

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

- Pacifica is fully covered for its largest accounts. Phoenix contributes order books but not positions yet (trader accounts need decoding).
- Liquidation prices come from the venue and change as collateral and prices move. The data is a snapshot, refreshed every 10 minutes.
- This is not financial advice.
