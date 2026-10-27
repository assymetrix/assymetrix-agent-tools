import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

import { DAY_MS, parseIsoDate, toIso } from "../dates.js";
import {
  API_MAX_BUCKETS,
  INTERVALS,
  type Interval,
  bucketCount,
  pickInterval,
} from "../intervals.js";
import {
  MarketIdSchema,
  READ_ONLY_ANNOTATIONS,
  type ToolContext,
  badResponse,
  fail,
  guarded,
  numOrNull,
  ok,
  record,
  strOrNull,
  usdOrNull,
} from "./shared.js";

const IsoDateSchema = z
  .string()
  .trim()
  .max(40)
  .refine(
    (v) => parseIsoDate(v) !== undefined,
    "must be an ISO 8601 date or date-time, e.g. 2026-10-01 or 2026-10-01T12:00:00Z",
  );

export const DEFAULT_CANDLE_RANGE_DAYS = 7;

export const getMarketHistoryInput = z.object({
  market_id: MarketIdSchema,
  kind: z
    .enum(["candles", "trades"])
    .default("candles")
    .describe(
      "candles: OHLCV price history (default). trades: individual trades, newest first.",
    ),
  from: IsoDateSchema.optional().describe(
    `Range start, ISO 8601 (UTC if no zone). Candles default to ${DEFAULT_CANDLE_RANGE_DAYS} days before "to"; trades default to no start.`,
  ),
  to: IsoDateSchema.optional().describe(
    "Range end, ISO 8601 (UTC if no zone). Default: now.",
  ),
  interval: z
    .enum([...INTERVALS, "auto"])
    .default("auto")
    .describe(
      "Candle interval. auto (default) picks the finest one that fits max_points.",
    ),
  max_points: z
    .number()
    .int()
    .min(10)
    .max(300)
    .default(120)
    .describe("Most candles to return (default 120, max 300)"),
  side: z
    .enum(["buy", "sell"])
    .optional()
    .describe("Trades only: just buys or just sells"),
  role: z
    .enum(["taker", "maker", "all"])
    .default("taker")
    .describe(
      "Trades only: taker (default) is one row per match; maker is one row per resting order filled; all is both",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(50)
    .describe("Trades only: trades per page (default 50, max 100)"),
  page: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(1)
    .describe("Trades only: page number (default 1)"),
});

const nullableNumber = z.number().nullable();

export const getMarketHistoryOutput = z.object({
  marketId: z.string(),
  kind: z.enum(["candles", "trades"]),
  from: z.string().nullable(),
  to: z.string().nullable(),
  interval: z.string().optional(),
  currentPrice: nullableNumber.optional(),
  candles: z
    .array(
      z.object({
        time: z.string(),
        open: nullableNumber,
        high: nullableNumber,
        low: nullableNumber,
        close: nullableNumber,
        volumeUsd: nullableNumber,
      }),
    )
    .optional(),
  trades: z
    .array(
      z.object({
        time: z.string().nullable(),
        side: z.string().nullable(),
        outcome: z.string().nullable(),
        price: nullableNumber,
        size: nullableNumber,
        usdValue: nullableNumber,
        role: z.string().nullable(),
      }),
    )
    .optional(),
  page: z.number().optional(),
  hasNextPage: z.boolean().optional(),
  historyClamped: z.boolean(),
  note: z.string().optional(),
  requestId: z.string(),
});

export type GetMarketHistoryInput = z.infer<typeof getMarketHistoryInput>;
export type GetMarketHistoryOutput = z.infer<typeof getMarketHistoryOutput>;

export const HISTORY_CLAMPED_NOTE =
  "The user's Assymetrix plan limits how far back history goes (Free plan: 30 days), so the API moved the start of this range later. " +
  "Nothing before that point is included; say so instead of treating it as no activity.";

export const GET_MARKET_HISTORY_DESCRIPTION =
  "Get a prediction market's price history as OHLCV candles (kind candles, the default) or its trades (kind trades, newest first). " +
  "Prices are 0-1 probabilities. For candles, give from and to (default: the last 7 days) and leave interval on auto: " +
  "the server picks the finest interval that keeps the answer within max_points candles. " +
  "How far back history goes depends on the user's Assymetrix plan (Free: 30 days); when the plan cut the range, historyClamped is true and note says so.";

export async function getMarketHistory(
  ctx: ToolContext,
  input: GetMarketHistoryInput,
): Promise<CallToolResult> {
  const now = ctx.clock.now();
  const fromMs =
    input.from === undefined ? undefined : parseIsoDate(input.from);
  const toInput = input.to === undefined ? undefined : parseIsoDate(input.to);
  // A future end adds empty buckets and can trip the API's bucket cap.
  const toMs = toInput === undefined ? undefined : Math.min(toInput, now);
  if (fromMs !== undefined && fromMs >= (toMs ?? now)) {
    return fail('"from" must be earlier than "to" (and earlier than now).');
  }
  return input.kind === "trades"
    ? trades(ctx, input, fromMs, toMs)
    : candles(ctx, input, fromMs, toMs ?? now);
}

async function candles(
  ctx: ToolContext,
  input: GetMarketHistoryInput,
  fromInput: number | undefined,
  toMs: number,
): Promise<CallToolResult> {
  const fromMs = fromInput ?? toMs - DEFAULT_CANDLE_RANGE_DAYS * DAY_MS;
  const cap = Math.min(input.max_points, API_MAX_BUCKETS);
  let interval: Interval;
  if (input.interval === "auto") {
    const picked = pickInterval(fromMs, toMs, input.max_points);
    if (!picked) {
      const days = Math.floor(cap);
      return fail(
        `That range is too long for one call: at most ${days} daily candles fit max_points ${input.max_points}. Ask for ${days} days or less at a time.`,
      );
    }
    interval = picked;
  } else {
    interval = input.interval;
    const count = bucketCount(fromMs, toMs, interval);
    if (count > cap) {
      const fits = pickInterval(fromMs, toMs, input.max_points);
      return fail(
        `That range gives ${count} candles at ${interval}, more than max_points ${input.max_points}. ` +
          (fits
            ? `Use interval "${fits}" (or auto), or a shorter range.`
            : "Use a shorter range."),
      );
    }
  }

  return guarded(ctx, "get_market_history", async () => {
    const res = await ctx.api.get<unknown>(
      "/sdk/markets/{id}/pricing",
      { id: input.market_id },
      // Always send both ends: without "from" the API defaults to 30 days, which is over its bucket cap at 1h.
      { interval, from: toIso(fromMs), to: toIso(toMs) },
    );
    const data = record(record(res.body).data);
    if (!Array.isArray(data.candles)) throw badResponse(res.requestId);
    const rows = data.candles.map((raw) => {
      const c = record(raw);
      return {
        time: String(c.time ?? ""),
        open: numOrNull(c.open),
        high: numOrNull(c.high),
        low: numOrNull(c.low),
        close: numOrNull(c.close),
        volumeUsd: usdOrNull(c.volumeUsd),
      };
    });
    const notes: string[] = [];
    if (res.historyClamped) notes.push(HISTORY_CLAMPED_NOTE);
    if (rows.length === 0)
      notes.push(
        'No candles came back for this range. Try kind "trades" or another range.',
      );
    const output: GetMarketHistoryOutput = {
      marketId: strOrNull(data.marketId) ?? input.market_id,
      kind: "candles",
      from: toIso(fromMs),
      to: toIso(toMs),
      interval,
      currentPrice: numOrNull(data.currentPrice),
      candles: rows,
      historyClamped: res.historyClamped,
      ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
      requestId: res.requestId,
    };
    return ok(output);
  });
}

async function trades(
  ctx: ToolContext,
  input: GetMarketHistoryInput,
  fromMs: number | undefined,
  toMs: number | undefined,
): Promise<CallToolResult> {
  return guarded(ctx, "get_market_history", async () => {
    const res = await ctx.api.get<unknown>(
      "/sdk/markets/{id}/trades",
      { id: input.market_id },
      {
        limit: input.limit,
        page: input.page,
        side: input.side,
        role: input.role,
        from: fromMs === undefined ? undefined : toIso(fromMs),
        to: toMs === undefined ? undefined : toIso(toMs),
      },
    );
    const body = record(res.body);
    if (!Array.isArray(body.data)) throw badResponse(res.requestId);
    const rows = body.data.map((raw) => {
      const t = record(raw);
      return {
        time: strOrNull(t.timestamp),
        side: strOrNull(t.side),
        outcome: strOrNull(t.outcomeLabel),
        price: numOrNull(t.price),
        size: numOrNull(t.size),
        usdValue: usdOrNull(t.usdValue),
        role: strOrNull(t.role),
      };
    });
    const notes: string[] = [];
    if (res.historyClamped) notes.push(HISTORY_CLAMPED_NOTE);
    if (rows.length === 0)
      notes.push("No trades came back for this range and filter.");
    const output: GetMarketHistoryOutput = {
      marketId: input.market_id,
      kind: "trades",
      from: fromMs === undefined ? null : toIso(fromMs),
      to: toMs === undefined ? null : toIso(toMs),
      trades: rows,
      page: numOrNull(body.page) ?? input.page,
      hasNextPage: body.hasNextPage === true,
      historyClamped: res.historyClamped,
      ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
      requestId: res.requestId,
    };
    return ok(output);
  });
}

export function registerGetMarketHistory(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.registerTool(
    "get_market_history",
    {
      title: "Get market price history",
      description: GET_MARKET_HISTORY_DESCRIPTION,
      inputSchema: getMarketHistoryInput,
      outputSchema: getMarketHistoryOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (input) => getMarketHistory(ctx, input),
  );
}
