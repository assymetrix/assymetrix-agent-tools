import unittest
from unittest import mock

import fed_alert_bot as bot

POLY = [
    {"question": "Will the Fed increase interest rates by 25 bps after the December 2026 meeting?", "pricing": {"lastPrice": 0.95}, "volume": {"volume24hUsd": 900000}},
    {"question": "Will the Fed increase interest rates by 50+ bps after the December 2026 meeting?", "pricing": {"lastPrice": 0.04}, "volume": {"volume24hUsd": 500000}},
    {"question": "No change in Fed interest rates after December 2026 meeting?", "outcomes": [{"label": "No", "price": 0.99}, {"label": "Yes", "price": 0.01}]},
    {"question": "Will the Fed increase interest rates by 25 bps after the January 2027 meeting?", "pricing": {"lastPrice": 0.3}},
]
KALSHI = [
    {"question": "Will the Federal Reserve Hike rates by 25bps at their December 2026 meeting?", "pricing": {"lastPrice": 0.93}},
    {"question": "Will the Federal Reserve Hike rates by 0bps at their December 2026 meeting?", "pricing": {"lastPrice": 0.05}},
]


def fake(path, params, key):
    assert path == "/sdk/markets" and params["deduplicate"] == "false"
    return {"data": {"polymarket": POLY, "kalshi": KALSHI, "limitless": []}[params["platform"]]}


class FedBot(unittest.TestCase):
    def test_outcomes(self):
        self.assertEqual([bot.outcome_of(m["question"], "December 2026") for m in POLY], ["Hike 25", "Hike 50+", "Hold", None])
        self.assertEqual([bot.outcome_of(m["question"], "December 2026") for m in KALSHI], ["Hike 25", "Hold"])

    def test_board_and_render(self):
        with mock.patch.object(bot.time, "sleep"):
            b = bot.board("December 2026", "k", fetch=fake)
        self.assertEqual(b["Hike 25"], {"polymarket": 0.95, "kalshi": 0.93})
        self.assertEqual(b["Hold"], {"polymarket": 0.01, "kalshi": 0.05})
        text = bot.render(b, "December 2026")
        self.assertIn("no market", text)  # Limitless has none in this fixture
        self.assertIn("95%", text)

    def test_moves(self):
        self.assertEqual(bot.moves({"Hold": {"kalshi": 0.05}}, {"Hold": {"kalshi": 0.12}}, 5), ["Hold on Kalshi: 5% -> 12% (+7 pts)"])
        self.assertEqual(bot.moves({"Hold": {"kalshi": 0.05}}, {"Hold": {"kalshi": 0.08}}, 5), [])


if __name__ == "__main__":
    unittest.main()
