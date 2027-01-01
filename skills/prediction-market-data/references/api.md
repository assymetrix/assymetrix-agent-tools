# Assymetrix API: routes used by this skill

- **Base URL:** `https://api.assymetrix.com/api/v1`
- **Auth header:** `x-api-key: $ASSYMETRIX_API_KEY`
- All routes are `GET`, and every call here counts as 1 request against the monthly allowance.

## Response envelope

- Single item: `{ "data": {...}, "meta": {...} }`.
- List: `{ "data": [...], "total": 250, "page": 1, "limit": 25, "hasNextPage": true, "isEstimate": true, "meta": {...} }`. `isEstimate` appears only when `total` is approximate.
- `meta` holds `requestId`, `timestamp`, `version`, `platform`, and `historyClamped` (only present when the plan's history window shortened the range).
- Send an `X-Correlation-ID` header to get the same value back as `meta.requestId`. It is useful when you contact support.

## Response headers worth reading

| Header                                       | Meaning                                                     |
| -------------------------------------------- | ----------------------------------------------------------- |
| `X-RateLimit-Limit`, `X-RateLimit-Remaining` | Per-second limit and what is left of it                     |
| `X-Quota-Limit`, `X-Quota-Reset`             | Monthly allowance and its reset time (Unix seconds)         |
| `X-History-Clamped: true`                    | The requested `from` was moved forward to the plan's window |
| `Retry-After`                                | Seconds to wait (on 429)                                    |

## Routes

### `GET /sdk/markets`: list or search markets

| Parameter     | Values                                                                                   | Default |
| ------------- | ---------------------------------------------------------------------------------------- | ------- |
| `search`      | text, at least 3 characters; matched as one phrase inside the market question            | none    |
| `status`      | `pending`, `active`, `halted`, `closed`, `resolved`, `disputed`, `cancelled`, `archived` | all     |
| `platform`    | `polymarket`, `kalshi`, `polymarket-us`, `limitless`, `predict`, `opinion`, `hyperliquid`, `novig`, `og`, `pascal` | all     |
| `marketType`  | `binary`, `multi_outcome`, `scalar`                                                      | all     |
| `category`    | text, e.g. `crypto`, `politics`                                                          | none    |
| `deduplicate` | `true` keeps one market per event; always send `false`                                   | `true`  |
| `limit`       | 1–100                                                                                    | 25      |
| `page`        | 1 or more                                                                                | 1       |

- Results are sorted by 24-hour volume, highest first.
- `outcomes` is `null` in lists.

### `GET /sdk/markets/{id}`: one market

- `{id}` can be the canonical id (`polymarket:0x…`), a Polymarket condition id, a Kalshi ticker, a numeric Polymarket id, or a slug.
- `data` fields:

| Field                                                              | Meaning                                   |
| ------------------------------------------------------------------ | ----------------------------------------- |
| `id`, `platform`, `platformId`, `platformMarketId`                 | Identity                                  |
| `question`, `description`, `slug`, `category`                      | Text                                      |
| `marketType`, `status`, `startDate`, `endDate`                     | Type, state and dates                     |
| `pricing.lastPrice`, `bestBid`, `bestAsk`, `spread`                | Current prices, 0–1                       |
| `outcomes[]`: `id`, `index`, `label`, `price`, `winner`, `tokenId` | Outcomes; `winner` is null until resolved |
| `volume.volume24hUsd`, `volume7dUsd`, `volumeTotalUsd`             | USD, decimal strings                      |
| `liquidityUsd`, `openInterestUsd`                                  | USD, decimal strings                      |
| `negRisk`, `negRiskMarketId`                                       | Polymarket negative-risk flags            |

### `GET /sdk/markets/{id}/pricing`: OHLCV candles

| Parameter         | Values                                     | Default  |
| ----------------- | ------------------------------------------ | -------- |
| `interval`        | `1m`, `5m`, `15m`, `30m`, `1h`, `4h`, `1d` | `1h`     |
| `from`, `to`      | ISO 8601 times. **Always send both.**      | see note |
| `includeOutcomes` | `true` or `false`                          | `true`   |

- At most 500 candles per request; more returns 400 with "max 500".
- Without `from`, the API starts 30 days back, which at `1h` is more than 500 candles. That is why both times are always sent.
- `data`: `marketId`, `interval`, `currentPrice`, `candles[]` (`time`, `open`, `high`, `low`, `close`, `volumeUsd`), `from`, `to`.

### `GET /sdk/markets/{id}/trades`: trades, newest first

| Parameter    | Values                                                                         | Default |
| ------------ | ------------------------------------------------------------------------------ | ------- |
| `from`, `to` | ISO 8601 times                                                                 | none    |
| `side`       | `buy`, `sell`                                                                  | both    |
| `role`       | `taker` (one row per match), `maker` (one row per resting order filled), `all` | `taker` |
| `limit`      | 1–200                                                                          | 50      |
| `page`       | 1 or more                                                                      | 1       |

- Row fields: `id`, `platform`, `marketId`, `outcomeIndex`, `outcomeLabel`, `timestamp`, `side`, `price` (0–1, decimal string), `size` (outcome tokens), `usdValue`, `maker`, `taker`, `transactionHash`, `role`, `matchId`.
- With `role=all`, volume sums come out roughly double.

### `GET /sdk/events`: list or search events

- Parameters: `search` (event title and description), `platform`, `category`, `includeMarkets` (default `false`), `limit` (1–100, default 25), `page`.
- `GET /sdk/events/{id}?includeMarkets=true` takes a canonical event id or slug.
- Event fields: `id`, `platform`, `platformId`, `title`, `description`, `slug`, `category`, `status`, `mutuallyExclusive`.

### `GET /sdk/freshness`: how fresh the data is, per platform

Use it when the user asks how current the data is.

## Not in the free plan (not used by this skill)

- `GET /sdk/live/markets/{id}/trades`, `GET /sdk/live/events`: paid plans (live dataset).
- Write or trading routes: none are offered to API keys, and this skill must never look for them.
