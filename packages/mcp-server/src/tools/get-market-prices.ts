import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

import {
  MarketIdSchema,
  READ_ONLY_ANNOTATIONS,
  type ToolContext,
  badResponse,
  boolOrNull,
  guarded,
  numOrNull,
  ok,
  record,
  strOrNull,
  truncate,
  usdOrNull,
} from "./shared.js";

export const getMarketPricesInput = z.object({
  market_id: MarketIdSchema,
});

const nullableNumber = z.number().nullable();

export const getMarketPricesOutput = z.object({
  id: z.string(),
  platform: z.string(),
  platformMarketId: z.string().nullable(),
  question: z.string(),
  description: z.string().nullable(),
  slug: z.string().nullable(),
  category: z.string().nullable(),
  marketType: z.string().nullable(),
  status: z.string().nullable(),
  pricing: z.object({
    lastPrice: nullableNumber,
    bestBid: nullableNumber,
    bestAsk: nullableNumber,
    spread: nullableNumber,
    priceChange1h: nullableNumber,
    priceChange24h: nullableNumber,
    priceChange7d: nullableNumber,
  }),
  outcomes: z
    .array(
      z.object({
        index: nullableNumber,
        label: z.string().nullable(),
        price: nullableNumber,
        winner: z.boolean().nullable(),
      }),
    )
    .nullable(),
  volume24hUsd: nullableNumber,
  volume7dUsd: nullableNumber,
  volumeTotalUsd: nullableNumber,
  liquidityUsd: nullableNumber,
  openInterestUsd: nullableNumber,
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  dataTimestamp: z.string().nullable(),
  requestId: z.string(),
});

export type GetMarketPricesInput = z.infer<typeof getMarketPricesInput>;
export type GetMarketPricesOutput = z.infer<typeof getMarketPricesOutput>;

/** Enough of the description to read the resolution rules, not the whole page. */
const DESCRIPTION_MAX_CHARS = 600;

export const GET_MARKET_PRICES_DESCRIPTION =
  "Get one prediction market's current odds and details: last price, best bid and ask, spread, " +
  "1-hour, 24-hour and 7-day price change, each outcome's price (all as 0-1 probabilities), volume, liquidity, " +
  "open interest, status, dates and the start of its description (resolution rules). " +
  'Accepts the id from search_markets (e.g. "polymarket:0x…"), a Polymarket condition id, a Kalshi ticker or a market slug.';

export async function getMarketPrices(
  ctx: ToolContext,
  input: GetMarketPricesInput,
): Promise<CallToolResult> {
  return guarded(ctx, "get_market_prices", async () => {
    const res = await ctx.api.get<unknown>(
      "/sdk/markets/{id}",
      { id: input.market_id },
      {},
    );
    const body = record(res.body);
    const m = record(body.data);
    if (typeof m.id !== "string") throw badResponse(res.requestId);
    const pricing = record(m.pricing);
    const volume = record(m.volume);
    const outcomes = Array.isArray(m.outcomes)
      ? m.outcomes.map((raw) => {
          const o = record(raw);
          return {
            index: numOrNull(o.index),
            label: strOrNull(o.label),
            price: numOrNull(o.price),
            winner: boolOrNull(o.winner),
          };
        })
      : null;
    const output: GetMarketPricesOutput = {
      id: m.id,
      platform: String(m.platform ?? ""),
      platformMarketId: strOrNull(m.platformMarketId),
      question: String(m.question ?? ""),
      description: truncate(strOrNull(m.description), DESCRIPTION_MAX_CHARS),
      slug: strOrNull(m.slug),
      category: strOrNull(m.category),
      marketType: strOrNull(m.marketType),
      status: strOrNull(m.status),
      pricing: {
        lastPrice: numOrNull(pricing.lastPrice),
        bestBid: numOrNull(pricing.bestBid),
        bestAsk: numOrNull(pricing.bestAsk),
        spread: numOrNull(pricing.spread),
        priceChange1h: numOrNull(pricing.priceChange1h),
        priceChange24h: numOrNull(pricing.priceChange24h),
        priceChange7d: numOrNull(pricing.priceChange7d),
      },
      outcomes,
      volume24hUsd: usdOrNull(volume.volume24hUsd),
      volume7dUsd: usdOrNull(volume.volume7dUsd),
      volumeTotalUsd: usdOrNull(volume.volumeTotalUsd),
      liquidityUsd: usdOrNull(m.liquidityUsd),
      openInterestUsd: usdOrNull(m.openInterestUsd),
      startDate: strOrNull(m.startDate),
      endDate: strOrNull(m.endDate),
      dataTimestamp: strOrNull(record(body.meta).timestamp),
      requestId: res.requestId,
    };
    return ok(output);
  });
}

export function registerGetMarketPrices(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.registerTool(
    "get_market_prices",
    {
      title: "Get market prices",
      description: GET_MARKET_PRICES_DESCRIPTION,
      inputSchema: getMarketPricesInput,
      outputSchema: getMarketPricesOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (input) => getMarketPrices(ctx, input),
  );
}
