import { describe, expect, it } from "vitest";

import { splitMarketId } from "../src/tools/answers.js";
import { connectHarness, json, textOf } from "./helpers.js";

const feeBasis = {
  known: true,
  rule: "shares × 0.01 × p × (1 − p)",
  source: "https://docs.polymarket.com/trading/fees",
  checked: "2026-12-15",
};

const leg = (venue: string, over: Record<string, unknown> = {}) => ({
  venue,
  market: venue === "polymarket" ? "0xabc123" : "fed-holds-jan",
  question: "Fed cuts rates in January?",
  side: "yes",
  inverse: false,
  confidence: "asked",
  shares: 200,
  costUsd: 77,
  avgPrice: 0.385,
  feeUsd: 0.47,
  feeBasis,
  totalUsd: 77.47,
  perShare: 0.3873,
  filled: true,
  bookAgeSeconds: 4,
  stale: false,
  ...over,
});

const routeBody = {
  question: "Fed cuts rates in January?",
  side: "yes",
  want: { shares: 200 },
  asOf: "2026-12-15T13:05:12.000Z",
  graphDate: "2026-12-15",
  best: leg("polymarket"),
  legs: [
    leg("polymarket"),
    leg("limitless", {
      side: "no",
      inverse: true,
      confidence: "high",
      feeUsd: null,
      feeBasis: {
        known: false,
        rule: "set per market",
        source: "https://limitless.exchange",
        checked: "2026-12-15",
        note: "Limitless does not publish a per-market taker rate in its API.",
      },
      totalUsd: 80,
      perShare: 0.4,
    }),
  ],
  split: {
    shares: 200,
    totalUsd: 73.02,
    perShare: 0.3651,
    venues: [
      { venue: "polymarket", market: "0xabc123", shares: 100, totalUsd: 32.22 },
      { venue: "predict", market: "p1", shares: 100, totalUsd: 40.8 },
    ],
  },
  notes: ["Taker fees from each venue’s published schedule."],
};

describe("splitMarketId", () => {
  it("splits a venue-prefixed id at the first colon only", () => {
    expect(splitMarketId("polymarket:0xabc")).toEqual({
      venue: "polymarket",
      market: "0xabc",
    });
    expect(splitMarketId("limitless:a:b")).toEqual({
      venue: "limitless",
      market: "a:b",
    });
    expect(splitMarketId("0xabc")).toBeNull();
    expect(splitMarketId(":x")).toBeNull();
    expect(splitMarketId("polymarket:")).toBeNull();
  });
});

describe("find_cheapest_route", () => {
  it("sends venue, market, side and size, and returns the legs with their fee basis", async () => {
    const { client, calls } = await connectHarness(() => json(200, routeBody));
    const result = await client.callTool("find_cheapest_route", {
      market_id: "polymarket:0xabc123",
      side: "yes",
      shares: 200,
    });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/route");
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      venue: "polymarket",
      market: "0xabc123",
      side: "yes",
      shares: "200",
    });
    const out = result.structuredContent as {
      best: { venue: string };
      legs: {
        venue: string;
        feeUsd: number | null;
        feeBasis: { known: boolean; note: string | null };
      }[];
      split: { venues: unknown[] };
    };
    expect(out.best.venue).toBe("polymarket");
    expect(out.legs[1]).toMatchObject({
      venue: "limitless",
      feeUsd: null,
      feeBasis: { known: false },
    });
    expect(out.legs[0]!.feeBasis.note).toBeNull();
    expect(out.split.venues).toHaveLength(2);
    expect(JSON.parse(textOf(result))).toEqual(result.structuredContent);
  });

  it("needs exactly one of shares and usd, and sends nothing otherwise", async () => {
    const { client, calls } = await connectHarness(() => json(200, routeBody));
    for (const args of [
      { market_id: "polymarket:0xabc123", side: "yes" },
      { market_id: "polymarket:0xabc123", side: "yes", shares: 10, usd: 10 },
    ]) {
      const result = await client.callTool("find_cheapest_route", args);
      expect(result.isError).toBe(true);
    }
    expect(calls).toHaveLength(0);
  });

  it("asks for the id from search_markets when the venue is missing", async () => {
    const { client, calls } = await connectHarness(() => json(200, routeBody));
    const result = await client.callTool("find_cheapest_route", {
      market_id: "0xabc123",
      side: "no",
      usd: 50,
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("search_markets");
    expect(calls).toHaveLength(0);
  });

  it("a plan without the Answers API gets the plan in plain words", async () => {
    const { client } = await connectHarness(() =>
      json(403, {
        code: "TIER_CAPABILITY_MISSING",
        required: "answers",
        currentTier: "free",
      }),
    );
    const text = textOf(
      await client.callTool("find_cheapest_route", {
        market_id: "polymarket:0xabc123",
        side: "yes",
        shares: 10,
      }),
    );
    expect(text).toContain("Developer plan or higher");
    expect(text).toContain("https://www.assymetrix.com/plans");
  });
});

describe("find_disagreements", () => {
  it("passes the filters and returns compact pairs", async () => {
    const body = {
      asOf: "2026-12-15T13:05:12.000Z",
      graphDate: "2026-12-15",
      minGap: 0.03,
      total: 1,
      disagreements: [
        {
          gap: 0.08,
          confidence: "high",
          inverse: false,
          closeGapDays: 0,
          a: {
            venue: "polymarket",
            market: "0xabc123",
            question: "Fed cuts in January?",
            yes: 0.31,
          },
          b: {
            venue: "predict",
            market: "p1",
            question: "Will the Fed cut in January?",
            yes: 0.39,
          },
          edgeBeforeFees: 0.06,
        },
      ],
      notes: ["…"],
    };
    const { client, calls } = await connectHarness(() => json(200, body));
    const result = await client.callTool("find_disagreements", {
      topic: "fed january",
      min_gap: 0.05,
    });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/disagreements");
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      topic: "fed january",
      minGap: "0.05",
      limit: "10",
    });
    const out = result.structuredContent as {
      total: number;
      disagreements: { gap: number; edgeBeforeFees: number | null }[];
    };
    expect(out.total).toBe(1);
    expect(out.disagreements[0]).toMatchObject({
      gap: 0.08,
      edgeBeforeFees: 0.06,
    });
  });
});

describe("get_market_move", () => {
  it("returns the move, other venues and who moved first", async () => {
    const body = {
      venue: "polymarket",
      market: "0xabc123",
      question: "Fed cuts in January?",
      hours: 24,
      asOf: "2026-12-15T13:05:12.000Z",
      graphDate: "2026-12-15",
      now: 0.31,
      change: 0.11,
      history: true,
      volumeUsd: 1050,
      biggestHour: {
        start: "2026-12-15T05:00:00.000Z",
        from: 0.21,
        to: 0.3,
        change: 0.09,
      },
      otherVenues: [
        {
          venue: "limitless",
          market: "fed-holds-jan",
          question: "Fed holds rates in January?",
          inverse: true,
          confidence: "high",
          now: 0.39,
          change: null,
          history: false,
          volumeUsd: null,
          biggestHour: null,
        },
      ],
      movedFirst: null,
      notes: [
        "What moved and when, from trades and books. Assymetrix does not say why a market moved.",
      ],
    };
    const { client, calls } = await connectHarness(() => json(200, body));
    const result = await client.callTool("get_market_move", {
      market_id: "polymarket:0xabc123",
      hours: 24,
    });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/move");
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      venue: "polymarket",
      market: "0xabc123",
      hours: "24",
    });
    const out = result.structuredContent as {
      change: number;
      biggestHour: { change: number };
      otherVenues: { venue: string; history: boolean; inverse: boolean }[];
      movedFirst: unknown;
    };
    expect(out.change).toBe(0.11);
    expect(out.biggestHour.change).toBe(0.09);
    expect(out.otherVenues[0]).toMatchObject({
      venue: "limitless",
      history: false,
      inverse: true,
    });
    expect(out.movedFirst).toBeNull();
  });
});

describe("find_markets_for_story", () => {
  it("sends the headline and returns each venue's market for the question", async () => {
    const body = {
      asOf: "2026-12-27T01:40:00.000Z",
      graphDate: "2026-12-26",
      headline: "Fed set to cut rates in January",
      words: ["fed", "cut", "rate", "january"],
      groups: [
        {
          question: "Fed cuts rates in January?",
          match: 0.92,
          markets: [
            {
              venue: "polymarket",
              market: "0xabc123",
              question: "Fed cuts rates in January?",
              yes: 0.31,
              inverse: false,
              confidence: "found",
              close: null,
              updated: "2026-12-27T01:39:58.000Z",
              ageSeconds: 2,
              stale: false,
            },
            {
              venue: "limitless",
              market: "fed-holds-jan",
              question: "Fed holds rates in January?",
              yes: 0.39,
              inverse: true,
              confidence: "high",
              close: null,
              updated: "2026-12-27T01:39:55.000Z",
              ageSeconds: 5,
              stale: false,
            },
          ],
          noMatchOn: ["kalshi", "novig", "og"],
          spread: 0.08,
          disagree: true,
        },
      ],
      notes: ["…"],
    };
    const { client, calls } = await connectHarness(() => json(200, body));
    const result = await client.callTool("find_markets_for_story", {
      headline: "Fed set to cut rates in January",
    });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/story");
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      headline: "Fed set to cut rates in January",
      limit: "3",
    });
    const out = result.structuredContent as {
      groups: {
        markets: { venue: string; inverse: boolean }[];
        noMatchOn: string[];
        disagree: boolean | null;
      }[];
    };
    expect(out.groups[0]!.markets.map((m) => m.venue)).toEqual([
      "polymarket",
      "limitless",
    ]);
    expect(out.groups[0]!.markets[1]!.inverse).toBe(true);
    expect(out.groups[0]!.noMatchOn).toContain("og");
    expect(out.groups[0]!.disagree).toBe(true);
  });
});

describe("who_moved_first", () => {
  it("sends the jump and returns each venue's crossing, or why none is named", async () => {
    const body = {
      venue: "polymarket",
      market: "0xabc123",
      question: "US strike on Cuba by Dec 31?",
      at: "2026-12-28T07:08:00.000Z",
      venues: [
        {
          venue: "polymarket",
          market: "0xabc123",
          question: "US strike on Cuba?",
          inverse: false,
          before: 0.13,
          after: 0.79,
          change: 0.66,
          moved: true,
          crossedAt: "2026-12-28T07:08:07.120Z",
          crossedPrice: 0.5,
          crossingHeld: true,
          rank: 1,
          lagMs: 0,
          trades: 410,
          recordedWithoutGap: true,
          tradesCut: false,
        },
        {
          venue: "kalshi",
          market: "KXCUBA",
          question: "Strike on Cuba?",
          inverse: false,
          before: 0.15,
          after: 0.7,
          change: 0.55,
          moved: true,
          crossedAt: "2026-12-28T07:08:11.900Z",
          crossedPrice: 0.45,
          crossingHeld: true,
          rank: 2,
          lagMs: 4780,
          trades: 90,
          recordedWithoutGap: true,
          tradesCut: false,
        },
      ],
      movedFirst: { venue: "polymarket", market: "0xabc123", leadMs: 4780 },
      notCovered: [
        {
          venue: "limitless",
          market: "cuba",
          why: "no recorded trades for this venue yet",
        },
      ],
      notes: ["Assymetrix does not say why a market moved."],
    };
    const { client, calls } = await connectHarness(() => json(200, body));
    const result = await client.callTool("who_moved_first", {
      market_id: "polymarket:0xabc123",
      at: "2026-12-28T07:08:00Z",
      min_move: 0.05,
    });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/first-move");
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      venue: "polymarket",
      market: "0xabc123",
      at: "2026-12-28T07:08:00Z",
      minMove: "0.05",
    });
    const out = result.structuredContent as {
      venues: { venue: string; lagMs: number }[];
      movedFirst: { venue: string; leadMs: number };
      notCovered: { venue: string }[];
    };
    expect(out.venues.map((v) => [v.venue, v.lagMs])).toEqual([
      ["polymarket", 0],
      ["kalshi", 4780],
    ]);
    expect(out.movedFirst).toEqual({
      venue: "polymarket",
      market: "0xabc123",
      leadMs: 4780,
    });
    expect(out.notCovered[0]!.venue).toBe("limitless");
  });

  it("refuses a market id without its venue, and an `at` without a zone", async () => {
    const { client, calls } = await connectHarness(() => json(200, {}));
    const bare = await client.callTool("who_moved_first", {
      market_id: "0xabc123",
    });
    expect(bare.isError).toBe(true);
    const noZone = await client.callTool("who_moved_first", {
      market_id: "polymarket:0xabc123",
      at: "2026-12-28T07:08",
    });
    expect(noZone.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe("find_venues_listing", () => {
  it("returns each venue's status, with no market named for an unverified candidate", async () => {
    const body = {
      venue: "polymarket",
      market: "0xabc123",
      question: "US strike on Cuba by Dec 31?",
      checked: "2026-12-27",
      venues: [
        {
          venue: "kalshi",
          status: "listed",
          marketsInList: 160000,
          markets: [
            {
              market: "KXCUBA",
              text: "Strike on Cuba?",
              confidence: "high",
              inverse: false,
              openNow: true,
            },
          ],
        },
        {
          venue: "limitless",
          status: "unverified",
          marketsInList: 800,
          markets: [],
        },
        {
          venue: "opinion",
          status: "no-match",
          marketsInList: 300,
          markets: [],
        },
        {
          venue: "novig",
          status: "not-checked",
          marketsInList: null,
          markets: [],
        },
      ],
      notes: ["no-match: ... it is not proof that it doesn't."],
    };
    const { client, calls } = await connectHarness(() => json(200, body));
    const result = await client.callTool("find_venues_listing", {
      market_id: "polymarket:0xabc123",
    });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/listed");
    const out = result.structuredContent as {
      checked: string;
      venues: {
        venue: string;
        status: string;
        markets: { openNow: boolean | null }[];
      }[];
    };
    expect(out.checked).toBe("2026-12-27");
    expect(out.venues.map((v) => v.status)).toEqual([
      "listed",
      "unverified",
      "no-match",
      "not-checked",
    ]);
    expect(out.venues[0]!.markets[0]!.openNow).toBe(true);
    expect(out.venues[1]!.markets).toEqual([]);
  });
});

describe("find_venues_listing errors", () => {
  it("passes on the API's own words for a 404 (no Market Graph for that day), not 'no market'", async () => {
    const { client } = await connectHarness(() =>
      json(404, {
        statusCode: 404,
        message:
          "No Market Graph on or before 2026-11-01 among the newest 60 graph days.",
      }),
    );
    const result = await client.callTool("find_venues_listing", {
      market_id: "polymarket:0xabc123",
      date: "2026-11-01",
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/No Market Graph on or before 2026-11-01/);
    expect(textOf(result)).not.toMatch(/search_markets/);
  });
});

describe("news tools", () => {
  it("pre_news_drift sends the release and returns each venue", async () => {
    const body = { question: "CPI above 0.3%?", at: "2027-01-13T13:30:00.000Z", event: { id: "cpi-2026-12" }, venues: [{ venue: "polymarket", drift: 0.1 }], notCovered: [], notes: ["does not show that anyone knew the result"] };
    const { client, calls } = await connectHarness(() => json(200, body));
    const result = await client.callTool("pre_news_drift", { market_id: "polymarket:0xabc123", event: "cpi-2026-12", minutes: 30 });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/pre-news");
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ venue: "polymarket", market: "0xabc123", event: "cpi-2026-12", minutes: "30" });
    expect((result.structuredContent as { venues: { drift: number }[] }).venues[0]!.drift).toBe(0.1);
  });
  it("thin_before_news needs event or at, and returns who thinned alone", async () => {
    const body = { question: null, at: "2027-01-13T13:30:00.000Z", venues: [{ venue: "kalshi" }], thinnedAlone: [{ venue: "kalshi", market: "KX" }], notCovered: [], notes: [] };
    const { client, calls } = await connectHarness(() => json(200, body));
    const neither = await client.callTool("thin_before_news", { market_id: "polymarket:0xabc123" });
    expect(neither.isError).toBe(true);
    expect(calls).toHaveLength(0);
    const result = await client.callTool("thin_before_news", { market_id: "polymarket:0xabc123", at: "2027-01-13T13:30:00Z" });
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/thin-before-news");
    expect((result.structuredContent as { thinnedAlone: unknown[] }).thinnedAlone).toEqual([{ venue: "kalshi", market: "KX" }]);
  });
  it("find_sweeps sends the window and lists sweeps", async () => {
    const body = { question: "Fed hold?", from: "a", to: "b", found: 1, sweeps: [{ direction: "up", usd: 900 }], notCovered: [], notes: [] };
    const { client, calls } = await connectHarness(() => json(200, body));
    const result = await client.callTool("find_sweeps", { market_id: "kalshi:KXFED", min_usd: 1000 });
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/sweeps");
    expect(calls[0]!.url.searchParams.get("minUsd")).toBe("1000");
    expect((result.structuredContent as { found: number }).found).toBe(1);
  });
  it("list_scheduled_releases returns the calendar", async () => {
    const { client, calls } = await connectHarness(() => json(200, { events: [{ id: "cpi-2026-12" }], notes: [] }));
    const result = await client.callTool("list_scheduled_releases", {});
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/answers/scheduled");
    expect((result.structuredContent as { events: { id: string }[] }).events[0]!.id).toBe("cpi-2026-12");
  });
});
