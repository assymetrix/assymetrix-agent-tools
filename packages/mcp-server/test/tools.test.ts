import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { SERVER_INSTRUCTIONS } from "../src/instructions.js";
import { VERSION } from "../src/version.js";
import { PLATFORMS } from "../src/tools/search-markets.js";
import {
  errors,
  marketDetailBody,
  marketListBody,
  pricingBody,
  tradesBody,
} from "./fixtures.js";
import { T0, TEST_KEY, connectHarness, json, textOf } from "./helpers.js";

const ok200 = () => json(200, marketListBody);

interface ListedTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: { required?: string[]; properties: Record<string, unknown> };
  outputSchema?: unknown;
  annotations?: Record<string, boolean>;
}

async function listTools(): Promise<ListedTool[]> {
  const { client } = await connectHarness(ok200);
  const res = await client.request("tools/list");
  return (res.result?.tools ?? []) as ListedTool[];
}

describe("server", () => {
  it("keeps VERSION equal to package.json", () => {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { version: string };
    expect(VERSION).toBe(pkg.version);
  });

  it("identifies itself and sends instructions that fit Claude Code (4,096 characters)", async () => {
    const { client } = await connectHarness(ok200);
    const info = client.initializeResult.serverInfo as Record<string, string>;
    expect(info.name).toBe("assymetrix");
    expect(info.version).toBe(VERSION);
    expect(client.initializeResult.instructions).toBe(SERVER_INSTRUCTIONS);
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(4_096);
  });

  it("lists exactly the thirteen tools, each titled and read-only", async () => {
    const tools = await listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "find_cheapest_route",
      "find_disagreements",
      "find_markets_for_story",
      "find_sweeps",
      "find_venues_listing",
      "get_market_history",
      "get_market_move",
      "get_market_prices",
      "list_scheduled_releases",
      "pre_news_drift",
      "search_markets",
      "thin_before_news",
      "who_moved_first",
    ]);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      });
      expect(tool.outputSchema).toBeTruthy();
    }
  });

  it("requires only the essential arguments", async () => {
    const byName = Object.fromEntries(
      (await listTools()).map((t) => [t.name, t]),
    );
    expect(byName.search_markets?.inputSchema.required).toEqual(["query"]);
    expect(byName.get_market_prices?.inputSchema.required).toEqual([
      "market_id",
    ]);
    expect(byName.get_market_history?.inputSchema.required).toEqual([
      "market_id",
    ]);
    expect(byName.find_cheapest_route?.inputSchema.required).toEqual([
      "market_id",
      "side",
    ]);
    expect(byName.find_disagreements?.inputSchema.required ?? []).toEqual([]);
    expect(byName.get_market_move?.inputSchema.required).toEqual(["market_id"]);
    expect(byName.find_markets_for_story?.inputSchema.required).toEqual([
      "headline",
    ]);
  });

  it("offers no write or trading tool", async () => {
    const names = (await listTools()).map((t) => t.name).join(" ");
    expect(names).not.toMatch(
      /order|trade_|buy|sell|wallet|alert|create|delete|update|place/i,
    );
  });
});

describe("no key", () => {
  it.each([
    ["search_markets", { query: "bitcoin" }],
    ["get_market_prices", { market_id: "polymarket:0xabc123" }],
    ["get_market_history", { market_id: "polymarket:0xabc123" }],
    [
      "find_cheapest_route",
      { market_id: "polymarket:0xabc123", side: "yes", shares: 100 },
    ],
    ["find_disagreements", {}],
    ["get_market_move", { market_id: "polymarket:0xabc123" }],
    ["find_markets_for_story", { headline: "Fed cuts rates in January" }],
  ])(
    "%s explains how to get a free key and sends nothing",
    async (name, args) => {
      const { client, calls } = await connectHarness(ok200, {
        apiKey: undefined,
      });
      const result = await client.callTool(name, args);
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("No Assymetrix API key is set");
      expect(textOf(result)).toContain("/api-key?utm_source=mcp-server");
      expect(textOf(result)).toContain("ASSYMETRIX_API_KEY");
      expect(calls).toHaveLength(0);
    },
  );
});

describe("input validation (no request is sent)", () => {
  it.each([
    ["search_markets", { query: "a" }],
    ["search_markets", { query: "ab" }],
    ["search_markets", { query: "  ab  " }],
    ["search_markets", { query: "bitcoin", limit: 500 }],
    ["search_markets", { query: "bitcoin", platform: "betfair" }],
    ["get_market_prices", { market_id: "two words" }],
    ["get_market_prices", { market_id: ".." }],
    ["get_market_prices", { market_id: "a/../../admin" }],
    [
      "get_market_history",
      { market_id: "polymarket:0xabc123", interval: "2h" },
    ],
    [
      "get_market_history",
      { market_id: "polymarket:0xabc123", from: "last week" },
    ],
    [
      "get_market_history",
      { market_id: "polymarket:0xabc123", max_points: 5000 },
    ],
  ])("%s %j is rejected", async (name, args) => {
    const { client, calls } = await connectHarness(ok200);
    const result = await client.callTool(name, args);
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("a from after to is rejected before any request", async () => {
    const { client, calls } = await connectHarness(ok200);
    const result = await client.callTool("get_market_history", {
      market_id: "polymarket:0xabc123",
      from: "2026-10-20",
      to: "2026-10-10",
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("earlier than");
    expect(calls).toHaveLength(0);
  });

  it("an explicit interval that gives too many candles is refused with a suggestion", async () => {
    const { client, calls } = await connectHarness(ok200);
    const result = await client.callTool("get_market_history", {
      market_id: "polymarket:0xabc123",
      interval: "1m",
      from: "2026-10-01",
      to: "2026-10-08",
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/Use interval "4h"/);
    expect(calls).toHaveLength(0);
  });
});

describe("search_markets", () => {
  it("keeps the page to the requested limit when the API returns one row more", async () => {
    const { client } = await connectHarness(ok200); // the fixture holds two markets
    const result = await client.callTool("search_markets", {
      query: "bitcoin",
      limit: 1,
    });
    const out = result.structuredContent as {
      markets: unknown[];
      hasNextPage: boolean;
    };
    expect(out.markets).toHaveLength(1);
    expect(out.hasNextPage).toBe(true);
  });

  it("accepts Kalshi as a venue filter", async () => {
    const { client, calls } = await connectHarness(ok200);
    const result = await client.callTool("search_markets", {
      query: "fed",
      platform: "kalshi",
    });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.url.searchParams.get("platform")).toBe("kalshi");
  });

  const TEN = ["polymarket", "kalshi", "polymarket-us", "limitless", "predict", "opinion", "hyperliquid", "novig", "og", "pascal"];
  it("lists exactly the API's ten live venues", () => {
    expect([...PLATFORMS]).toEqual(TEN);
  });
  it.each(TEN)(
    "accepts %s as a venue filter, like the API's ten live venues",
    async (venue) => {
      const { client, calls } = await connectHarness(ok200);
      const result = await client.callTool("search_markets", { query: "fed", platform: venue });
      expect(result.isError).toBeFalsy();
      expect(calls[0]!.url.searchParams.get("platform")).toBe(venue);
    },
  );

  it("sends the search with deduplicate=false and returns compact markets", async () => {
    const { client, calls } = await connectHarness(ok200);
    const result = await client.callTool("search_markets", {
      query: "  bitcoin ",
      platform: "limitless",
    });
    expect(result.isError).toBeFalsy();
    const q = calls[0]!.url.searchParams;
    expect(calls[0]!.url.pathname).toBe("/api/v1/sdk/markets");
    expect(Object.fromEntries(q)).toEqual({
      search: "bitcoin",
      status: "active",
      platform: "limitless",
      limit: "10",
      page: "1",
      deduplicate: "false",
    });
    const out = result.structuredContent as {
      markets: Record<string, unknown>[];
      total: number;
    };
    expect(out.total).toBe(2);
    expect(out.markets[0]).toEqual({
      id: "polymarket:0xabc123",
      platform: "polymarket",
      question: "Will Bitcoin reach $150k by the end of 2026?",
      status: "active",
      category: "crypto",
      marketType: "binary",
      lastPrice: 0.23,
      bestBid: 0.22,
      bestAsk: 0.24,
      volume24hUsd: 125000.12,
      endDate: "2026-12-31T23:59:59.000Z",
      slug: "bitcoin-150k-2026",
    });
    expect(JSON.parse(textOf(result))).toEqual(result.structuredContent);
  });

  it("the API's search timeout is shown in its own words, with no retry", async () => {
    const { client, calls } = await connectHarness(() =>
      json(503, errors.searchTimeout),
    );
    const result = await client.callTool("search_markets", { query: "will" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(
      "The Assymetrix API stopped this search: Market search timed out after 10 s. Try a more specific search term.",
    );
    expect(calls).toHaveLength(1);
  });

  it("a timeout outside active markets suggests narrowing the search", async () => {
    const { client } = await connectHarness(
      () => new DOMException("timeout", "TimeoutError"),
    );
    const result = await client.callTool("search_markets", {
      query: "election",
      status: "resolved",
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Try status "active"');
  });
});

describe("get_market_prices", () => {
  it("encodes the id into the path and returns prices, outcomes and the data time", async () => {
    const { client, calls } = await connectHarness(() =>
      json(200, marketDetailBody),
    );
    const result = await client.callTool("get_market_prices", {
      market_id: "btc-150k-dec-2026",
    });
    expect(result.isError).toBeFalsy();
    expect(calls[0]!.url.pathname).toBe(
      "/api/v1/sdk/markets/btc-150k-dec-2026",
    );
    const out = result.structuredContent as Record<string, unknown>;
    expect(out.pricing).toMatchObject({
      lastPrice: 0.23,
      bestBid: 0.22,
      bestAsk: 0.24,
      spread: 0.02,
    });
    expect(out.outcomes).toEqual([
      { index: 0, label: "Yes", price: 0.23, winner: null },
      { index: 1, label: "No", price: 0.77, winner: null },
    ]);
    expect(out.volumeTotalUsd).toBe(4_200_000);
    expect(out.openInterestUsd).toBeNull();
    expect(out.dataTimestamp).toBe("2026-10-22T11:59:58.000Z");
  });

  it("404 points the model at search_markets", async () => {
    const { client } = await connectHarness(() => json(404, errors.notFound));
    const result = await client.callTool("get_market_prices", {
      market_id: "nope",
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("search_markets");
    expect(textOf(result)).toContain("request id req-1");
  });
});

describe("get_market_history", () => {
  it("candles: always sends from and to, and picks an interval within max_points", async () => {
    const { client, calls } = await connectHarness(() =>
      json(
        200,
        pricingBody(["2026-10-15T12:00:00.000Z", "2026-10-15T16:00:00.000Z"]),
      ),
    );
    const result = await client.callTool("get_market_history", {
      market_id: "polymarket:0xabc123",
    });
    expect(result.isError).toBeFalsy();
    const q = Object.fromEntries(calls[0]!.url.searchParams);
    expect(calls[0]!.url.pathname).toBe(
      "/api/v1/sdk/markets/polymarket%3A0xabc123/pricing",
    );
    expect(q).toEqual({
      interval: "4h",
      from: new Date(T0 - 7 * 86_400_000).toISOString(),
      to: new Date(T0).toISOString(),
    });
    const out = result.structuredContent as Record<string, unknown>;
    expect(out.interval).toBe("4h");
    expect(out.historyClamped).toBe(false);
    expect(out.note).toBeUndefined();
    expect((out.candles as unknown[])[0]).toEqual({
      time: "2026-10-15T12:00:00.000Z",
      open: 0.2,
      high: 0.25,
      low: 0.19,
      close: 0.21,
      volumeUsd: 1250.5,
    });
  });

  it('a future "to" is cut to now', async () => {
    const { client, calls } = await connectHarness(() =>
      json(200, pricingBody([])),
    );
    await client.callTool("get_market_history", {
      market_id: "m",
      from: "2026-10-22T00:00:00Z",
      to: "2027-01-01",
    });
    expect(calls[0]!.url.searchParams.get("to")).toBe(
      new Date(T0).toISOString(),
    );
  });

  it("a clamped range says so in plain words", async () => {
    const { client } = await connectHarness(() =>
      json(200, pricingBody([]), { "x-history-clamped": "true" }),
    );
    const result = await client.callTool("get_market_history", {
      market_id: "m",
      from: "2026-01-01",
      to: "2026-10-22",
      max_points: 300,
    });
    const out = result.structuredContent as Record<string, unknown>;
    expect(out.historyClamped).toBe(true);
    expect(out.note).toContain("plan limits how far back");
  });

  it("trades: passes the filters and returns compact rows, newest first", async () => {
    const { client, calls } = await connectHarness(() => json(200, tradesBody));
    const result = await client.callTool("get_market_history", {
      market_id: "polymarket:0xabc123",
      kind: "trades",
      side: "buy",
      limit: 20,
    });
    expect(result.isError).toBeFalsy();
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      limit: "20",
      page: "1",
      side: "buy",
      role: "taker",
    });
    const out = result.structuredContent as Record<string, unknown>;
    expect(out.trades).toEqual([
      {
        time: "2026-10-22T11:58:00.000Z",
        side: "buy",
        outcome: "Yes",
        price: 0.23,
        size: 100,
        usdValue: 23,
        role: "taker",
      },
    ]);
    expect(out.hasNextPage).toBe(true);
    expect(JSON.stringify(out)).not.toContain("0xmaker");
  });
});

describe("plan and limit errors reach the model in plain words", () => {
  const call = async (
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
  ) => {
    const { client } = await connectHarness(() => json(status, body, headers));
    return client.callTool("get_market_history", {
      market_id: "polymarket:0xabc123",
      kind: "trades",
    });
  };

  it("401: the key was rejected, with the sign-up steps", async () => {
    const result = await call(401, errors.unauthorized);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("rejected the API key");
    expect(textOf(result)).toContain("/api-key");
  });

  it("403 TIER_SCOPE_MISSING: names the scope and the full billing link", async () => {
    const text = textOf(await call(403, errors.scopeMissing));
    expect(text).toContain("read:trades");
    expect(text).toContain("https://dashboard.assymetrix.com/billing");
  });

  it("403 without a code: the key lacks a scope", async () => {
    expect(textOf(await call(403, errors.keyScope))).toContain("API Keys page");
  });

  it("429 TIER_QUOTA_EXCEEDED: usage, the reset time and do-not-retry", async () => {
    const text = textOf(
      await call(429, errors.quotaExceeded, { "retry-after": "86400" }),
    );
    expect(text).toContain("10000 of 10000");
    expect(text).toContain(
      new Date(errors.quotaExceeded.resetAt * 1000).toISOString(),
    );
    expect(text).toContain("Do not retry");
  });

  it("422: lists the field errors", async () => {
    expect(textOf(await call(422, errors.validation))).toContain(
      "interval: interval must be one of",
    );
  });

  it("no error text ever contains the key", async () => {
    for (const [status, body] of [
      [401, { message: `Invalid key ${TEST_KEY}` }],
      [403, { message: `scope for ${TEST_KEY}` }],
      [400, { message: `bad ${TEST_KEY}` }],
    ] as const) {
      expect(textOf(await call(status, body))).not.toContain(TEST_KEY);
    }
  });
});
