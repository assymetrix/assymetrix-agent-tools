# Cross-venue odds

One question, priced on Polymarket, Kalshi and Limitless side by side. Node 18+, no dependencies.

```bash
export ASSYMETRIX_API_KEY=asy_...
node odds.mjs "bitcoin"               # the busiest matching market on each venue
node odds.mjs "Federal Reserve" 5     # the five busiest on each venue
```

Each line shows the venue, the Yes price as a probability, 24-hour volume and the question.
Where a venue has no active market for the search, it says so.

The functions are exported, so you can import `search()` and `yesPrice()` into your own bot.
Tests (no network): `node --test`
