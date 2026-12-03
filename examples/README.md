# Examples

Small, runnable projects built on the Assymetrix Data API: prediction market data from
**Polymarket, Kalshi and Limitless** with one key and one schema. Each one only reads data.
Nothing here places orders, and nothing here is financial advice.

| Example | Language | What it does |
| --- | --- | --- |
| [`fed-alert-bot`](fed-alert-bot) | Python, standard library | The odds for the next Fed decision on all three venues, with an alert (terminal, Slack or Discord) when an outcome moves |
| [`cross-venue-odds`](cross-venue-odds) | Node 18+, no dependencies | Any question, priced side by side on Polymarket, Kalshi and Limitless |
| [`agent-recipes.md`](agent-recipes.md) | MCP | Prompts that get an AI agent (Claude, Cursor, Codex) to research markets with the [MCP server](../packages/mcp-server) |

## Before you start

1. Get a free API key: https://dashboard.assymetrix.com/signup?utm_source=github&utm_campaign=examples
2. Keep it in your environment, not in code: `export ASSYMETRIX_API_KEY=asy_...`

The Free plan covers every example here: 10,000 requests a month at one request a second.
The examples pace themselves to that limit. Developer ($49 a month) and Pro ($199 a month)
raise it; see https://dashboard.assymetrix.com/pricing.

## The calls they use

All three examples use one endpoint, `GET /sdk/markets`, with `platform`, `status=active`,
`search`, `limit` and `deduplicate=false`. Each market in `data` carries `id`, `question`,
`pricing.lastPrice` (the last traded Yes price, 0 to 1), `outcomes`, `volume.volume24hUsd`
and `endDate`. Prices for one market over time come from `GET /sdk/markets/{id}/pricing`.
Full reference: https://dashboard.assymetrix.com/docs

Each venue words the same question differently ("Fed", "Federal Reserve", "FOMC"), so search
each venue with its own words and match the questions yourself, as `fed-alert-bot` does.
