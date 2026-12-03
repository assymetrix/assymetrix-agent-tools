#!/usr/bin/env python3
"""Fed decision alert bot: the market's odds for the next FOMC decision on Polymarket,
Kalshi and Limitless, with an alert when an outcome moves.

Read-only. Standard library only (Python 3.9+). Uses your own Assymetrix API key:

    export ASSYMETRIX_API_KEY=asy_...
    python3 fed_alert_bot.py --meeting "December 2026"            # print the board once
    python3 fed_alert_bot.py --meeting "December 2026" --watch 300 --move 5
    FED_ALERT_WEBHOOK=https://hooks.slack.com/... python3 fed_alert_bot.py --watch 300

Each poll makes three requests (one per venue), paced to one a second, so a Free key
(10,000 requests a month, 1 a second) can poll every five minutes all month.
Not financial advice.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = os.environ.get("ASSYMETRIX_API_BASE_URL", "https://api.assymetrix.com/api/v1")
VENUES = ("polymarket", "kalshi", "limitless")
OUTCOMES = ("Cut 50+", "Cut 25", "Hold", "Hike 25", "Hike 50+")


def search_terms(meeting: str) -> dict[str, str]:
    """Each venue words its Fed markets differently, so each gets its own search."""
    return {"polymarket": f"{meeting} meeting", "kalshi": "Federal Reserve", "limitless": "fed"}


def outcome_of(question: str, meeting: str) -> str | None:
    """Which decision a market's question is about, for the given meeting only."""
    q = re.sub(r"\s+", " ", question.replace("*", ""))
    month, _, year = meeting.partition(" ")
    if not re.search(r"\b(fed|federal reserve|fomc)\b", q, re.I):
        return None
    if not re.search(rf"\b({month}|{month[:3]})\.? {year}\b", q, re.I):
        return None
    if re.search(r"\b(no change|unchanged|hold|pause|0 ?bps)\b", q, re.I):
        return "Hold"
    big = re.search(r"(50\s?\+|50 ?bps|>\s?25 ?bps|more than 25|50 or more|75 ?bps|100 ?bps)", q, re.I)
    if re.search(r"\b(cut|lower|decrease|reduce)", q, re.I):
        return "Cut 50+" if big else "Cut 25"
    if re.search(r"\b(hike|raise|increase)", q, re.I):
        return "Hike 50+" if big else "Hike 25"
    return None


def yes_price(market: dict) -> float | None:
    """The market's last traded Yes price (0 to 1), or the Yes outcome's price."""
    last = (market.get("pricing") or {}).get("lastPrice")
    if isinstance(last, (int, float)):
        return float(last)
    for o in market.get("outcomes") or []:
        if str(o.get("label", "")).lower() == "yes" and isinstance(o.get("price"), (int, float)):
            return float(o["price"])
    return None


def get(path: str, params: dict[str, str], key: str) -> dict:
    url = f"{API}{path}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"x-api-key": key, "accept": "application/json", "user-agent": "assymetrix-fed-alert-bot/1"})
    with urllib.request.urlopen(req, timeout=20) as res:
        return json.load(res)


def board(meeting: str, key: str, fetch=get) -> dict[str, dict[str, float]]:
    """{outcome: {venue: price}} for the meeting. Where a venue lists several markets for
    one outcome, the one with the most 24-hour volume wins."""
    out: dict[str, dict[str, tuple[float, float]]] = {}
    for i, venue in enumerate(VENUES):
        if i:
            time.sleep(1.05)  # Free plan: one request a second
        params = {"platform": venue, "status": "active", "search": search_terms(meeting)[venue], "limit": "100", "deduplicate": "false"}
        try:
            rows = fetch("/sdk/markets", params, key).get("data") or []
        except (urllib.error.URLError, TimeoutError, ValueError) as err:
            print(f"  {venue}: request failed ({err})", file=sys.stderr)
            continue
        for m in rows:
            outcome, price = outcome_of(str(m.get("question", "")), meeting), yes_price(m)
            if outcome is None or price is None:
                continue
            vol = float((m.get("volume") or {}).get("volume24hUsd") or 0)
            best = out.setdefault(outcome, {}).get(venue)
            if best is None or vol > best[1]:
                out[outcome][venue] = (price, vol)
    return {o: {v: p for v, (p, _) in by.items()} for o, by in out.items()}


def render(b: dict[str, dict[str, float]], meeting: str) -> str:
    stamp = time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime())
    lines = [f"Fed decision, {meeting} meeting, as of {stamp}", f"{'Outcome':<10}" + "".join(f"{v.capitalize():>12}" for v in VENUES)]
    for o in OUTCOMES:
        if o in b:
            lines.append(f"{o:<10}" + "".join(f"{(f'{b[o][v] * 100:.0f}%' if v in b[o] else 'no market'):>12}" for v in VENUES))
    if not b:
        lines.append("No markets found for this meeting on any venue.")
    return "\n".join(lines)


def moves(old: dict[str, dict[str, float]], new: dict[str, dict[str, float]], points: float) -> list[str]:
    alerts = []
    for o, by in new.items():
        for v, p in by.items():
            before = old.get(o, {}).get(v)
            if before is not None and abs(p - before) * 100 >= points:
                alerts.append(f"{o} on {v.capitalize()}: {before * 100:.0f}% -> {p * 100:.0f}% ({(p - before) * 100:+.0f} pts)")
    return alerts


def notify(text: str) -> None:
    print(text, flush=True)
    hook = os.environ.get("FED_ALERT_WEBHOOK")
    if hook:  # Slack and Discord both accept a JSON body with text/content
        body = json.dumps({"text": text, "content": text}).encode()
        try:
            urllib.request.urlopen(urllib.request.Request(hook, data=body, headers={"content-type": "application/json"}), timeout=10)
        except urllib.error.URLError as err:
            print(f"webhook failed: {err}", file=sys.stderr)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--meeting", default="December 2026", help='Month and year of the FOMC meeting, e.g. "January 2027"')
    ap.add_argument("--watch", type=int, default=0, help="Poll every N seconds (minimum 60); 0 prints once")
    ap.add_argument("--move", type=float, default=5, help="Alert when an outcome moves this many points")
    args = ap.parse_args()
    key = os.environ.get("ASSYMETRIX_API_KEY")
    if not key:
        sys.exit("Set ASSYMETRIX_API_KEY. A free key: https://dashboard.assymetrix.com/signup?utm_source=github&utm_campaign=examples")
    last = board(args.meeting, key)
    print(render(last, args.meeting), flush=True)
    while args.watch:
        time.sleep(max(60, args.watch))
        now = board(args.meeting, key)
        for alert in moves(last, now, args.move):
            notify(f"Fed odds moved: {alert}")
        for o, by in now.items():  # keep the last known price where a request failed
            last.setdefault(o, {}).update(by)


if __name__ == "__main__":
    main()
