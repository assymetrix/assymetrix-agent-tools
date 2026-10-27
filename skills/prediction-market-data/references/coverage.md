# What the data covers

The Assymetrix Data API serves prediction market data from three venues: Polymarket, Kalshi and Limitless.

## Data by plan

| Data                                      | Route                               | Plans      |
| ----------------------------------------- | ----------------------------------- | ---------- |
| Market search, details and current prices | `/sdk/markets`, `/sdk/markets/{id}` | All plans  |
| Price history (OHLCV candles)             | `/sdk/markets/{id}/pricing`         | All plans  |
| Trades                                    | `/sdk/markets/{id}/trades`          | All plans  |
| Live endpoints                            | `/sdk/live/…`                       | Paid plans |

## History window by plan

| Plan                      | History window for `from` |
| ------------------------- | ------------------------- |
| Free                      | Last 30 days              |
| Developer, Academic       | Last 365 days             |
| Pro, Business, Enterprise | No limit                  |

When a request asks for more than the plan allows, the API moves `from` forward and sets `meta.historyClamped: true` (and the `X-History-Clamped: true` header). It does not return an error. Tell the user that their plan cut the range.

## Freshness

`GET /sdk/freshness` reports how recent each venue's data is. Use it when the user asks how current the data is.
