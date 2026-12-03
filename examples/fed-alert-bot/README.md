# Fed decision alert bot

The market's odds for the next FOMC decision on Polymarket, Kalshi and Limitless in one table,
and an alert when an outcome moves. Python 3.9+, standard library only.

```bash
export ASSYMETRIX_API_KEY=asy_...
python3 fed_alert_bot.py --meeting "December 2026"                  # print the board once
python3 fed_alert_bot.py --meeting "December 2026" --watch 300 --move 5
```

Output looks like this (the numbers are whatever the markets say when you run it):

```text
Fed decision, December 2026 meeting, as of 2026-12-03 13:00 UTC
Outcome     Polymarket      Kalshi   Limitless
Hold               ..%         ..%         ..%
Hike 25            ..%         ..%         ..%
```

A venue with no market for an outcome shows `no market`.

## Alerts to Slack or Discord

Set `FED_ALERT_WEBHOOK` to an incoming-webhook URL. The bot posts a line such as
`Fed odds moved: Hold on Kalshi: 5% -> 12% (+7 pts)` whenever an outcome moves by `--move`
points between polls.

## How it works

1. One `GET /sdk/markets` per venue, each with that venue's own search words
   (`"December 2026 meeting"` on Polymarket, `"Federal Reserve"` on Kalshi, `"fed"` on Limitless).
2. `outcome_of()` keeps questions about the chosen meeting and sorts them into cut, hold or hike.
3. Where a venue lists several markets for one outcome, the one with the most 24-hour volume wins.
4. With `--watch`, it polls and compares. Three requests a poll, paced to one a second: a Free key
   can poll every five minutes for a month.

Tests (no network): `python3 -m unittest`
