import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

import { answersErrors, splitMarketId } from "./answers.js";
import {
  MarketIdSchema,
  READ_ONLY_ANNOTATIONS,
  type ToolContext,
  badResponse,
  fail,
  guarded,
  ok as okResult,
  record,
  strOrNull,
} from "./shared.js";

/**
 * Three answers around scheduled news and fast trading (Developer plan and up): how each venue drifted
 * before a release, whose order book emptied before it, and sweeps through several price levels.
 * They report what the record shows and when, never why, and never that anyone knew a result.
 */

const NEEDS_FULL_ID =
  'This tool needs the market id from search_markets, with its venue in front (e.g. "polymarket:0x…"). Call search_markets first.';
const ISO_ZONED =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const notesOf = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const rows = (v: unknown) =>
  (Array.isArray(v) ? v : []).map((x) => record(x) as Record<string, unknown>);
const Rows = z.array(z.record(z.string(), z.unknown()));
const NotCovered = z.array(
  z.object({ venue: z.string(), market: z.string(), why: z.string() }),
);
const notCovered = (v: unknown) =>
  rows(v).map((n) => ({
    venue: String(n.venue ?? ""),
    market: String(n.market ?? ""),
    why: String(n.why ?? ""),
  }));

const releaseFields = {
  event: z
    .string()
    .regex(/^[a-z0-9-]{3,40}$/)
    .optional()
    .describe(
      "A scheduled release by id, from list_scheduled_releases (e.g. cpi-2026-12). Give this or `at`.",
    ),
  at: z
    .string()
    .regex(ISO_ZONED)
    .optional()
    .describe(
      "The release time, as an ISO time with a zone (e.g. 2027-01-13T13:30:00Z). Give this or `event`.",
    ),
};

// ─── list_scheduled_releases ──────────────────────────────────────────────

export const listScheduledInput = z.object({});

export const listScheduledOutput = z.object({
  events: Rows,
  notes: z.array(z.string()),
  requestId: z.string(),
});

export const LIST_SCHEDULED_DESCRIPTION =
  "List the scheduled releases the news tools know by name (US CPI, jobs, PPI and the Fed's decision), with each release's time, the publisher's calendar page and the date it was checked. " +
  "Use an id from here as `event` in pre_news_drift or thin_before_news. A publisher can move a release, so check its page in the week of it. Developer plan and up.";

export async function listScheduled(ctx: ToolContext): Promise<CallToolResult> {
  return guarded(ctx, "list_scheduled_releases", async () => {
    const res = await ctx.api.get<unknown>("/sdk/answers/scheduled", {}, {});
    const b = record(res.body);
    if (!Array.isArray(b.events)) throw badResponse(res.requestId);
    return okResult({
      events: rows(b.events),
      notes: notesOf(b.notes),
      requestId: res.requestId,
    });
  });
}

// ─── pre_news_drift ───────────────────────────────────────────────────────

export const preNewsInput = z.object({
  market_id: MarketIdSchema,
  ...releaseFields,
  minutes: z
    .number()
    .int()
    .min(5)
    .max(240)
    .optional()
    .describe("Minutes before the release to look at (default 60)"),
  baseline_minutes: z
    .number()
    .int()
    .min(60)
    .max(1440)
    .optional()
    .describe("Minutes of baseline before that, to compare with (default 360)"),
});

export const preNewsOutput = z.object({
  question: z.string().nullable(),
  at: z.string(),
  event: z.record(z.string(), z.unknown()).nullable(),
  graphDate: z.string().nullable(),
  venues: Rows,
  notCovered: NotCovered,
  notes: z.array(z.string()),
  requestId: z.string(),
});

export const PRE_NEWS_DESCRIPTION =
  "For a market and a scheduled release, show how each venue listing the same question moved and traded in the minutes before it: the YES price at the start of the window and just before the release, " +
  "dollars traded, and how that compares with the venue's own baseline before (volumeRatio 3 = three times the usual). Polymarket and Kalshi so far. " +
  "It reports what moved, never why: a move before a release does not show that anyone knew the result. Developer plan and up.";

export async function preNews(
  ctx: ToolContext,
  input: z.infer<typeof preNewsInput>,
): Promise<CallToolResult> {
  const ref = splitMarketId(input.market_id);
  if (!ref) return fail(NEEDS_FULL_ID);
  if (!input.event === !input.at)
    return fail("Give either `event` (from list_scheduled_releases) or `at`, not both and not neither.");
  return guarded(
    ctx,
    "pre_news_drift",
    async () => {
      const res = await ctx.api.get<unknown>(
        "/sdk/answers/pre-news",
        {},
        {
          venue: ref.venue,
          market: ref.market,
          event: input.event,
          at: input.at,
          minutes: input.minutes,
          baselineMinutes: input.baseline_minutes,
        },
      );
      const b = record(res.body);
      if (!Array.isArray(b.venues)) throw badResponse(res.requestId);
      return okResult({
        question: strOrNull(b.question),
        at: String(b.at ?? ""),
        event: b.event ? (record(b.event) as Record<string, unknown>) : null,
        graphDate: strOrNull(b.graphDate),
        venues: rows(b.venues),
        notCovered: notCovered(b.notCovered),
        notes: notesOf(b.notes),
        requestId: res.requestId,
      });
    },
    (err) => ({ ...answersErrors(err), notFoundFromApi: true }),
  );
}

// ─── thin_before_news ─────────────────────────────────────────────────────

export const thinInput = z.object({ market_id: MarketIdSchema, ...releaseFields });

export const thinOutput = z.object({
  question: z.string().nullable(),
  at: z.string(),
  graphDate: z.string().nullable(),
  venues: Rows,
  thinnedAlone: z.array(z.object({ venue: z.string(), market: z.string() })),
  notCovered: NotCovered,
  notes: z.array(z.string()),
  requestId: z.string(),
});

export const THIN_DESCRIPTION =
  "For a market and a scheduled release, show how many contracts rested within 5 points of the price in each venue's order book, rebuilt from the recorded books 6 to 1 hours before the release (the baseline) " +
  "and 30, 15, 5 and 1 minute before it, and which venue's book thinned to under half its baseline while the others' did not (thinnedAlone). Polymarket and Kalshi so far. " +
  "It reports what was resting, never why it left: books often thin before news on every venue, and a thin book does not show that anyone knew the result. Developer plan and up.";

export async function thinBeforeNews(
  ctx: ToolContext,
  input: z.infer<typeof thinInput>,
): Promise<CallToolResult> {
  const ref = splitMarketId(input.market_id);
  if (!ref) return fail(NEEDS_FULL_ID);
  if (!input.event === !input.at)
    return fail("Give either `event` (from list_scheduled_releases) or `at`, not both and not neither.");
  return guarded(
    ctx,
    "thin_before_news",
    async () => {
      const res = await ctx.api.get<unknown>(
        "/sdk/answers/thin-before-news",
        {},
        { venue: ref.venue, market: ref.market, event: input.event, at: input.at },
      );
      const b = record(res.body);
      if (!Array.isArray(b.venues)) throw badResponse(res.requestId);
      return okResult({
        question: strOrNull(b.question),
        at: String(b.at ?? ""),
        graphDate: strOrNull(b.graphDate),
        venues: rows(b.venues),
        thinnedAlone: rows(b.thinnedAlone).map((x) => ({
          venue: String(x.venue ?? ""),
          market: String(x.market ?? ""),
        })),
        notCovered: notCovered(b.notCovered),
        notes: notesOf(b.notes),
        requestId: res.requestId,
      });
    },
    (err) => ({ ...answersErrors(err), notFoundFromApi: true }),
  );
}

// ─── find_sweeps ──────────────────────────────────────────────────────────

export const sweepsInput = z.object({
  market_id: MarketIdSchema,
  from: z
    .string()
    .regex(ISO_ZONED)
    .optional()
    .describe("Start of the window (ISO with a zone). Default: 24 hours before `to`."),
  to: z
    .string()
    .regex(ISO_ZONED)
    .optional()
    .describe(
      "End of the window (ISO with a zone), at least two hours ago and at most 24 hours after `from`. Default: two hours ago.",
    ),
  min_usd: z
    .number()
    .min(100)
    .max(1_000_000)
    .optional()
    .describe("Smallest sweep to list, in dollars (default 500)"),
});

export const sweepsOutput = z.object({
  question: z.string().nullable(),
  from: z.string(),
  to: z.string(),
  graphDate: z.string().nullable(),
  found: z.number(),
  tradesCut: z.boolean(),
  sweeps: Rows,
  notCovered: NotCovered,
  notes: z.array(z.string()),
  requestId: z.string(),
});

export const SWEEPS_DESCRIPTION =
  "List sweeps in a market over up to 24 hours: bursts of trades under 1.5 s apart that moved the price one way through at least 3 prices and 2 points, as one large order taking the book does, " +
  "and for each, whether the same question on other venues moved at least half as far the same way within 60 s, and after how many seconds. Polymarket and Kalshi so far. " +
  "It reports what traded, never who or why. Developer plan and up.";

export async function findSweeps(
  ctx: ToolContext,
  input: z.infer<typeof sweepsInput>,
): Promise<CallToolResult> {
  const ref = splitMarketId(input.market_id);
  if (!ref) return fail(NEEDS_FULL_ID);
  return guarded(
    ctx,
    "find_sweeps",
    async () => {
      const res = await ctx.api.get<unknown>(
        "/sdk/answers/sweeps",
        {},
        { venue: ref.venue, market: ref.market, from: input.from, to: input.to, minUsd: input.min_usd },
      );
      const b = record(res.body);
      if (!Array.isArray(b.sweeps)) throw badResponse(res.requestId);
      return okResult({
        question: strOrNull(b.question),
        from: String(b.from ?? ""),
        to: String(b.to ?? ""),
        graphDate: strOrNull(b.graphDate),
        found: typeof b.found === "number" ? b.found : 0,
        tradesCut: b.tradesCut === true,
        sweeps: rows(b.sweeps),
        notCovered: notCovered(b.notCovered),
        notes: notesOf(b.notes),
        requestId: res.requestId,
      });
    },
    (err) => ({ ...answersErrors(err), notFoundFromApi: true }),
  );
}


export function registerNewsTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "list_scheduled_releases",
    { title: "Scheduled releases the news tools know", description: LIST_SCHEDULED_DESCRIPTION, inputSchema: listScheduledInput, outputSchema: listScheduledOutput, annotations: READ_ONLY_ANNOTATIONS },
    () => listScheduled(ctx),
  );
  server.registerTool(
    "pre_news_drift",
    { title: "How venues moved before a release", description: PRE_NEWS_DESCRIPTION, inputSchema: preNewsInput, outputSchema: preNewsOutput, annotations: READ_ONLY_ANNOTATIONS },
    (input) => preNews(ctx, input),
  );
  server.registerTool(
    "thin_before_news",
    { title: "Whose order book emptied before a release", description: THIN_DESCRIPTION, inputSchema: thinInput, outputSchema: thinOutput, annotations: READ_ONLY_ANNOTATIONS },
    (input) => thinBeforeNews(ctx, input),
  );
  server.registerTool(
    "find_sweeps",
    { title: "Sweeps through several price levels", description: SWEEPS_DESCRIPTION, inputSchema: sweepsInput, outputSchema: sweepsOutput, annotations: READ_ONLY_ANNOTATIONS },
    (input) => findSweeps(ctx, input),
  );
}
