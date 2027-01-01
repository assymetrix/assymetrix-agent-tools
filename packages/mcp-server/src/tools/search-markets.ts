import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

import {
  READ_ONLY_ANNOTATIONS,
  type ToolContext,
  badResponse,
  guarded,
  numOrNull,
  ok,
  record,
  strOrNull,
  usdOrNull,
} from "./shared.js";

export const PLATFORMS = [
  "polymarket",
  "kalshi",
  "polymarket-us",
  "limitless",
  "predict",
  "opinion",
  "hyperliquid",
  "novig",
  "og",
  "pascal",
] as const;
const STATUSES = [
  "pending",
  "active",
  "halted",
  "closed",
  "resolved",
  "disputed",
  "cancelled",
  "archived",
] as const;

export const searchMarketsInput = z.object({
  query: z
    .string()
    .trim()
    .min(3)
    .max(200)
    .describe(
      'Text to find in the market question, at least 3 characters, matched as one phrase (case-insensitive). Use one or two distinctive words, e.g. "bitcoin" or "rate cut".',
    ),
  platform: z.enum(PLATFORMS).optional().describe("Only this venue"),
  status: z
    .enum(STATUSES)
    .default("active")
    .describe("Market status (default active)"),
  category: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe("Category, e.g. crypto or politics"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(25)
    .default(10)
    .describe("Markets per page (default 10, max 25)"),
  page: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(1)
    .describe("Page number (default 1)"),
});

const marketSummary = z.object({
  id: z.string(),
  platform: z.string(),
  question: z.string(),
  status: z.string().nullable(),
  category: z.string().nullable(),
  marketType: z.string().nullable(),
  lastPrice: z.number().nullable(),
  bestBid: z.number().nullable(),
  bestAsk: z.number().nullable(),
  volume24hUsd: z.number().nullable(),
  endDate: z.string().nullable(),
  slug: z.string().nullable(),
});

export const searchMarketsOutput = z.object({
  markets: z.array(marketSummary),
  total: z.number(),
  totalIsEstimate: z.boolean(),
  page: z.number(),
  hasNextPage: z.boolean(),
  requestId: z.string(),
});

export type SearchMarketsInput = z.infer<typeof searchMarketsInput>;
export type SearchMarketsOutput = z.infer<typeof searchMarketsOutput>;

export const SEARCH_MARKETS_DESCRIPTION =
  "Find prediction markets on Polymarket, Kalshi, Polymarket US, Limitless, Predict.fun, Opinion, Hyperliquid, Novig, OG (Crypto.com) and Pascal by text in the market question. " +
  'The query (at least 3 characters) is matched as one phrase, so use one or two distinctive words ("bitcoin", "rate cut"), not a sentence. ' +
  "Results are sorted by 24-hour volume. Each market has its id (pass it to get_market_prices, get_market_history or the answer tools), " +
  "its last price as a 0-1 probability, best bid and ask, 24-hour volume in USD and end date. Defaults to active markets.";

export async function searchMarkets(
  ctx: ToolContext,
  input: SearchMarketsInput,
): Promise<CallToolResult> {
  return guarded(
    ctx,
    "search_markets",
    async () => {
      ctx.log.debug(`search_markets query=${JSON.stringify(input.query)}`);
      const res = await ctx.api.get<unknown>(
        "/sdk/markets",
        {},
        {
          search: input.query,
          status: input.status,
          platform: input.platform,
          category: input.category,
          limit: input.limit,
          page: input.page,
          // Always false: the API's default of true keeps only one market per
          // event, which hides sibling markets from a search.
          deduplicate: false,
        },
      );
      const body = record(res.body);
      if (!Array.isArray(body.data)) throw badResponse(res.requestId);
      // The API can return one row more than asked for; keep the page to the limit.
      const markets = body.data.slice(0, input.limit).map((raw) => {
        const m = record(raw);
        const pricing = record(m.pricing);
        const volume = record(m.volume);
        return {
          id: String(m.id ?? ""),
          platform: String(m.platform ?? ""),
          question: String(m.question ?? ""),
          status: strOrNull(m.status),
          category: strOrNull(m.category),
          marketType: strOrNull(m.marketType),
          lastPrice: numOrNull(pricing.lastPrice),
          bestBid: numOrNull(pricing.bestBid),
          bestAsk: numOrNull(pricing.bestAsk),
          volume24hUsd: usdOrNull(volume.volume24hUsd),
          endDate: strOrNull(m.endDate),
          slug: strOrNull(m.slug),
        };
      });
      const output: SearchMarketsOutput = {
        markets,
        total: numOrNull(body.total) ?? markets.length,
        totalIsEstimate: body.isEstimate === true,
        page: numOrNull(body.page) ?? input.page,
        hasNextPage:
          body.hasNextPage === true || body.data.length > input.limit,
        requestId: res.requestId,
      };
      return ok(output);
    },
    () => ({
      timeoutHint:
        input.status === "active"
          ? "Try a shorter, more distinctive query."
          : `Searches outside active markets can be slow. Try status "active", a platform, or a more distinctive query.`,
    }),
  );
}

export function registerSearchMarkets(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.registerTool(
    "search_markets",
    {
      title: "Search prediction markets",
      description: SEARCH_MARKETS_DESCRIPTION,
      inputSchema: searchMarketsInput,
      outputSchema: searchMarketsOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (input) => searchMarkets(ctx, input),
  );
}
