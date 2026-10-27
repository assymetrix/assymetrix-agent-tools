# @assymetrix/mcp-server

A read-only [MCP](https://modelcontextprotocol.io) server for prediction market data from **Polymarket, Kalshi and Limitless**, served by the [Assymetrix](https://assymetrix.com) Data API with your own API key. A free key works.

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

Create a free account at https://dashboard.assymetrix.com/signup?utm_source=npm&utm_campaign=assymetrix-mcp, open **API Keys** and create a key (it starts with `asy_`). The Free plan includes 10,000 requests per rolling 30 days, 1 request per second and 30 days of history.

## Tools

- **`search_markets`**: find markets by text in the question (one or two distinctive words work best).
- **`get_market_prices`**: one market's current odds, bid and ask, outcome prices, volume and liquidity.
- **`get_market_history`**: OHLCV candles for a time range, or the market's trades.

All three are read-only. Prices are probabilities from 0 to 1.

## Configuration

`ASSYMETRIX_API_KEY` (your key), `ASSYMETRIX_API_BASE_URL` (testing only; https, or http on localhost), `ASSYMETRIX_TIMEOUT_MS` (default 15000) and `ASSYMETRIX_LOG_LEVEL` (default `warn`; logs go to stderr).

## Privacy

The server talks only to the Assymetrix Data API. It sends your key in the `x-api-key` header, collects no telemetry, writes nothing to disk, and never logs or returns your key. Privacy policy: https://www.assymetrix.com/privacy-policy. Support: support@assymetrix.com.

## License

MIT
