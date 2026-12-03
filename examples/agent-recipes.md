# Agent recipes

Prompts for an AI agent with the Assymetrix MCP server installed (see the
[main README](../README.md#install)). The server has three read-only tools:
`search_markets`, `get_market_prices` and `get_market_history`.

## Compare one question across venues

> Use the Assymetrix tools to find the markets on the next Federal Reserve decision on
> Polymarket, Kalshi and Limitless. Make a table: outcome, price on each venue, 24-hour volume.
> Where a venue has no market for an outcome, say so.

## Explain a move

> Search Assymetrix for the five markets about "bitcoin" with the most 24-hour volume. For the
> one whose price moved most in the last day, get its hourly history for the last 48 hours and
> tell me when the move happened.

## Daily brief

> Every morning: search Assymetrix for active markets about "election", "Fed" and "bitcoin".
> List any whose price changed by more than 5 points in 24 hours, with the venue, the old and
> new price and the question.

## Check before you trade (research only)

> Before I look at this market, get its current price, bid, ask and spread from Assymetrix, and
> its trades over the last day. Is the spread wide or is the market thin?

The agent reads data only. It cannot place orders, and its answers are not financial advice.
