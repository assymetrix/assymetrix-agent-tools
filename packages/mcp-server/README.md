# @assymetrix/mcp-server

A read-only [MCP](https://modelcontextprotocol.io) server for prediction market data from **Polymarket, Kalshi, Limitless, Predict.fun and more**, served by the [Assymetrix](https://assymetrix.com) API with your own API key. A free key works.

## Install

Recommended: the Claude Code plugin. It installs this server and the `prediction-market-data` skill, and keeps your key in the system's secure store:

```text
/plugin marketplace add assymetrix/assymetrix-agent-tools
/plugin install assymetrix@assymetrix
```

### Other clients

These read the key from an environment variable; keep it in your shell profile (`export ASSYMETRIX_API_KEY=asy_...`).

```bash
# Claude Code without the plugin
claude mcp add --env ASSYMETRIX_API_KEY="$ASSYMETRIX_API_KEY" --transport stdio assymetrix -- npx -y @assymetrix/mcp-server
# Codex
codex mcp add assymetrix --env ASSYMETRIX_API_KEY="$ASSYMETRIX_API_KEY" -- npx -y @assymetrix/mcp-server
```

For Cursor, Claude Desktop and VS Code, see the [repository README](https://github.com/assymetrix/assymetrix-agent-tools#install).

## Get an API key

Request a key at https://www.assymetrix.com/api-key?utm_source=npm&utm_campaign=assymetrix-mcp (it starts with `asy_`; Open Access is free). Open Access includes 10,000 requests a month; plans: https://www.assymetrix.com/plans.

## Tools

- **`search_markets`**: find markets by text in the question (one or two distinctive words work best).
- **`get_market_prices`**: one market's current odds, bid and ask, outcome prices, volume and liquidity.
- **`get_market_history`**: OHLCV candles for a time range, or the market's trades.

On the Developer plan and up:

- **`find_cheapest_route`**: the cheapest way to get a YES or NO position of a given size on a market, across every venue that lists the same question, after order-book depth and each venue's published taker fee. Shows the fee rule, its source and date; a venue that doesn't publish its fee shows `null`. It places nothing.
- **`find_disagreements`**: where venues price the same question differently right now, largest gap first, with the edge from the best asks before fees.
- **`get_market_move`**: how a market moved over a window, its biggest hourly move, the same question on other venues, and which moved first. It reports what moved and when, never why.
- **`find_markets_for_story`**: the markets a news headline is about, on every venue that lists the same question, with each venue's YES price, how fresh it is, the spread and whether venues disagree. Fixed rules, so the same headline always gives the same markets.
- **`who_moved_first`**: after a jump, when each venue with the same question crossed the middle of its own move, to the millisecond on the recorder's clock, and which led, or why none is named. Polymarket and Kalshi so far.
- **`find_venues_listing`**: which venues list the same question, which have no match, and when that was checked, with whether each match is still open.

- **`list_scheduled_releases`**: the releases the news tools know by name (US CPI, jobs, PPI, the Fed's decision), with each publisher's calendar page and the date it was checked.
- **`pre_news_drift`**: for a release, how each venue with the same question moved and traded in the minutes before it, against its own baseline. Polymarket and Kalshi so far.
- **`thin_before_news`**: for a release, how many contracts rested near the price in each venue's order book before it, against its own earlier hours, and whose book emptied while the others' did not. Polymarket and Kalshi so far.
- **`find_sweeps`**: bursts of trades that ran through several prices within seconds, and whether the same question on other venues followed within a minute. Polymarket and Kalshi so far.

These report what the record shows and when, never why, and never that anyone knew a result. All thirteen are read-only. Prices are probabilities from 0 to 1.

## Configuration

`ASSYMETRIX_API_KEY` (your key), `ASSYMETRIX_API_BASE_URL` (testing only; https, or http on localhost), `ASSYMETRIX_TIMEOUT_MS` (default 15000) and `ASSYMETRIX_LOG_LEVEL` (default `warn`; logs go to stderr).

## Privacy

The server talks only to the Assymetrix API. It sends your key in the `x-api-key` header, collects no telemetry, writes nothing to disk, and never logs or returns your key. Privacy policy: https://www.assymetrix.com/privacy-policy. Support: support@assymetrix.com.

## License

MIT
