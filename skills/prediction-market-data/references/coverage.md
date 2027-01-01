# What the data covers

Assymetrix serves prediction market data from Polymarket, Kalshi, Polymarket US, Limitless, Predict.fun, Opinion, Hyperliquid, Novig, OG (Crypto.com) and Pascal.

## Data by plan

| Data                                      | Route                               | Plans      |
| ----------------------------------------- | ----------------------------------- | ---------- |
| Market search, details and current prices | `/sdk/markets`, `/sdk/markets/{id}` | All plans  |
| Price history (OHLCV candles)             | `/sdk/markets/{id}/pricing`         | All plans  |
| Trades                                    | `/sdk/markets/{id}/trades`          | All plans  |
| Live endpoints                            | `/sdk/live/…`                       | Paid plans |

## History by plan

How far back history goes depends on the plan. When a request asks for more than the plan allows, the API moves `from` forward and sets `meta.historyClamped: true` (and the `X-History-Clamped: true` header). It does not return an error. Tell the user that their plan cut the range.

## Freshness

`GET /sdk/freshness` reports how recent each venue's data is. Use it when the user asks how current the data is.
