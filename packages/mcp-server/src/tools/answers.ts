import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

import type { ApiError, DescribeOptions } from "../api-error.js";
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
} from "./shared.js";

/**
 * The Answers API (Developer plan and up): answers built from the venues' live order books and the
 * Market Graph, which matches the same question across venues. Every answer states what the data
 * shows and when; none predicts or says why.
 */

const PLAN_NOTE =
  "The Answers tools need the Developer plan or higher; search_markets, get_market_prices and get_market_history work on every plan.";

/** A 403 for the missing `answers` capability, in plain words. */
export const answersErrors = (err: ApiError): DescribeOptions =>
  err.status === 403 && err.code === "TIER_CAPABILITY_MISSING"
    ? { capabilityNote: PLAN_NOTE }
    : {};

/** "polymarket:0x…" → venue and the venue's id. The Answers routes take them apart. */
export function splitMarketId(
  id: string,
): { venue: string; market: string } | null {
  const i = id.indexOf(":");
  if (i <= 0 || i === id.length - 1) return null;
  return { venue: id.slice(0, i), market: id.slice(i + 1) };
}

const NEEDS_FULL_ID =
  'This tool needs the market id from search_markets, with its venue in front (e.g. "polymarket:0x…"). Call search_markets first.';

const nullableNumber = z.number().nullable();
const feeBasis = z.object({
  known: z.boolean(),
  rule: z.string(),
  source: z.string(),
  checked: z.string(),
  note: z.string().nullable(),
});

const leg = z.object({
  venue: z.string(),
  market: z.string(),
  question: z.string().nullable(),
  side: z.string(),
  inverse: z.boolean(),
  confidence: z.string(),
  shares: z.number(),
  avgPrice: nullableNumber,
  costUsd: z.number(),
  feeUsd: nullableNumber,
  feeBasis,
  totalUsd: z.number(),
  perShare: nullableNumber,
  filled: z.boolean(),
  bookAgeSeconds: nullableNumber,
  stale: z.boolean(),
});

// ─── find_cheapest_route ──────────────────────────────────────────────────

export const findCheapestRouteInput = z
  .object({
    market_id: MarketIdSchema,
    side: z.enum(["yes", "no"]).describe("The side to price: yes or no"),
    shares: z
      .number()
      .min(1)
      .max(10_000_000)
      .optional()
      .describe("Size in shares. Give this or usd."),
    usd: z
      .number()
      .min(1)
      .max(10_000_000)
      .optional()
      .describe("Size as USD to spend, fees included. Give this or shares."),
  })
  .refine((v) => (v.shares === undefined) !== (v.usd === undefined), {
    message: "give exactly one of shares and usd",
  });

export const findCheapestRouteOutput = z.object({
  question: z.string().nullable(),
  side: z.string(),
  asOf: z.string(),
  graphDate: z.string().nullable(),
  best: leg.nullable(),
  legs: z.array(leg),
  split: z
    .object({
      shares: z.number(),
      totalUsd: z.number(),
      perShare: nullableNumber,
      venues: z.array(
        z.object({
          venue: z.string(),
          market: z.string(),
          shares: z.number(),
          totalUsd: z.number(),
        }),
      ),
    })
    .nullable(),
  notes: z.array(z.string()),
  requestId: z.string(),
});

type Leg = z.infer<typeof leg>;

function toLeg(raw: unknown): Leg {
  const l = record(raw);
  const f = record(l.feeBasis);
  return {
    venue: String(l.venue ?? ""),
    market: String(l.market ?? ""),
    question: strOrNull(l.question),
    side: String(l.side ?? ""),
    inverse: l.inverse === true,
    confidence: String(l.confidence ?? ""),
    shares: numOrNull(l.shares) ?? 0,
    avgPrice: numOrNull(l.avgPrice),
    costUsd: numOrNull(l.costUsd) ?? 0,
    feeUsd: numOrNull(l.feeUsd),
    feeBasis: {
      known: f.known === true,
      rule: String(f.rule ?? ""),
      source: String(f.source ?? ""),
      checked: String(f.checked ?? ""),
      note: strOrNull(f.note),
    },
    totalUsd: numOrNull(l.totalUsd) ?? 0,
    perShare: numOrNull(l.perShare),
    filled: l.filled === true,
    bookAgeSeconds: numOrNull(l.bookAgeSeconds),
    stale: l.stale !== false,
  };
}

const notesOf = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export const FIND_CHEAPEST_ROUTE_DESCRIPTION =
  "Find the cheapest way to get a YES or NO position of a given size on a market, across every venue that lists the same question, " +
  "after order-book depth and each venue's published taker fee. Returns each venue's average price, fee (with the fee rule, its source and date), " +
  "total and cost per share, the best venue that fills the whole size, and the cost when the size is split across venues. " +
  "On a venue where the question is reversed, the other side is priced (inverse: true). Opinion does not publish its per-market fee rate, and Pascal has no fee rule here: their fee is null. " +
  "Read-only: it places nothing. Developer plan and up.";

export async function findCheapestRoute(
  ctx: ToolContext,
  input: z.infer<typeof findCheapestRouteInput>,
): Promise<CallToolResult> {
  const ref = splitMarketId(input.market_id);
  if (!ref) return fail(NEEDS_FULL_ID);
  return guarded(
    ctx,
    "find_cheapest_route",
    async () => {
      const res = await ctx.api.get<unknown>(
        "/sdk/answers/route",
        {},
        {
          venue: ref.venue,
          market: ref.market,
          side: input.side,
          shares: input.shares,
          usd: input.usd,
        },
      );
      const b = record(res.body);
      if (!Array.isArray(b.legs)) throw badResponse(res.requestId);
      const split = b.split ? record(b.split) : null;
      return ok({
        question: strOrNull(b.question),
        side: String(b.side ?? input.side),
        asOf: String(b.asOf ?? ""),
        graphDate: strOrNull(b.graphDate),
        best: b.best ? toLeg(b.best) : null,
        legs: b.legs.map(toLeg),
        split: split
          ? {
              shares: numOrNull(split.shares) ?? 0,
              totalUsd: numOrNull(split.totalUsd) ?? 0,
              perShare: numOrNull(split.perShare),
              venues: (Array.isArray(split.venues) ? split.venues : []).map(
                (raw) => {
                  const v = record(raw);
                  return {
                    venue: String(v.venue ?? ""),
                    market: String(v.market ?? ""),
                    shares: numOrNull(v.shares) ?? 0,
                    totalUsd: numOrNull(v.totalUsd) ?? 0,
                  };
                },
              ),
            }
          : null,
        notes: notesOf(b.notes),
        requestId: res.requestId,
      });
    },
    answersErrors,
  );
}

// ─── find_disagreements ───────────────────────────────────────────────────

export const findDisagreementsInput = z.object({
  topic: z
    .string()
    .trim()
    .max(100)
    .optional()
    .describe(
      'Words that must all appear in the question, e.g. "fed january". Leave out for every topic.',
    ),
  min_gap: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe("Smallest gap between YES prices, 0-1 (default 0.03, 3 points)"),
  venues: z
    .string()
    .regex(/^[a-z-]+,[a-z-]+$/)
    .optional()
    .describe('Only pairs between two venues, e.g. "polymarket,limitless"'),
  limit: z.number().int().min(1).max(50).optional().describe("Default 10"),
});

const side = z.object({
  venue: z.string(),
  market: z.string(),
  question: z.string(),
  yes: z.number(),
});

export const findDisagreementsOutput = z.object({
  asOf: z.string(),
  graphDate: z.string().nullable(),
  total: z.number(),
  disagreements: z.array(
    z.object({
      gap: z.number(),
      confidence: z.string(),
      inverse: z.boolean(),
      closeGapDays: nullableNumber,
      a: side,
      b: side,
      edgeBeforeFees: nullableNumber,
    }),
  ),
  notes: z.array(z.string()),
  requestId: z.string(),
});

export const FIND_DISAGREEMENTS_DESCRIPTION =
  "Find where prediction-market venues price the same question differently right now: matched markets whose live YES prices differ, largest gap first, " +
  "with each venue's price, how sure the match is, the difference in close dates and the edge from the best asks before fees. " +
  "A reversed question is shown as 1 - its price. A gap can come from different rules or close dates, so check both before calling it the same bet. " +
  "Developer plan and up.";

const toSide = (raw: unknown) => {
  const s = record(raw);
  return {
    venue: String(s.venue ?? ""),
    market: String(s.market ?? ""),
    question: String(s.question ?? ""),
    yes: numOrNull(s.yes) ?? 0,
  };
};

export async function findDisagreements(
  ctx: ToolContext,
  input: z.infer<typeof findDisagreementsInput>,
): Promise<CallToolResult> {
  return guarded(
    ctx,
    "find_disagreements",
    async () => {
      const res = await ctx.api.get<unknown>(
        "/sdk/answers/disagreements",
        {},
        {
          topic: input.topic || undefined,
          minGap: input.min_gap,
          venues: input.venues,
          limit: input.limit ?? 10,
        },
      );
      const b = record(res.body);
      if (!Array.isArray(b.disagreements)) throw badResponse(res.requestId);
      return ok({
        asOf: String(b.asOf ?? ""),
        graphDate: strOrNull(b.graphDate),
        total: numOrNull(b.total) ?? b.disagreements.length,
        disagreements: b.disagreements.map((raw) => {
          const d = record(raw);
          return {
            gap: numOrNull(d.gap) ?? 0,
            confidence: String(d.confidence ?? ""),
            inverse: d.inverse === true,
            closeGapDays: numOrNull(d.closeGapDays),
            a: toSide(d.a),
            b: toSide(d.b),
            edgeBeforeFees: numOrNull(d.edgeBeforeFees),
          };
        }),
        notes: notesOf(b.notes),
        requestId: res.requestId,
      });
    },
    answersErrors,
  );
}

// ─── get_market_move ──────────────────────────────────────────────────────

export const getMarketMoveInput = z.object({
  market_id: MarketIdSchema,
  hours: z
    .number()
    .int()
    .min(1)
    .max(168)
    .optional()
    .describe("Window in hours (default 24)"),
});

const series = {
  now: nullableNumber,
  change: nullableNumber,
  history: z.boolean(),
  volumeUsd: nullableNumber,
  biggestHour: z
    .object({
      start: z.string(),
      from: z.number(),
      to: z.number(),
      change: z.number(),
    })
    .nullable(),
};

export const getMarketMoveOutput = z.object({
  venue: z.string(),
  market: z.string(),
  question: z.string().nullable(),
  hours: z.number(),
  asOf: z.string(),
  ...series,
  otherVenues: z.array(
    z.object({
      venue: z.string(),
      market: z.string(),
      question: z.string(),
      inverse: z.boolean(),
      confidence: z.string(),
      ...series,
    }),
  ),
  movedFirst: z
    .object({ venue: z.string(), hourStarting: z.string() })
    .nullable(),
  notes: z.array(z.string()),
  requestId: z.string(),
});

export const GET_MARKET_MOVE_DESCRIPTION =
  "Show how a market moved over a window (default 24 hours): YES price now, the change, volume and the biggest hourly move, " +
  "plus the same question on other venues and which venue's biggest move started first. It reports what moved and when, never why: " +
  "do not present a cause unless the user gives one or a source states it. Developer plan and up.";

const toSeries = (raw: Record<string, unknown>) => {
  const h = raw.biggestHour ? record(raw.biggestHour) : null;
  return {
    now: numOrNull(raw.now),
    change: numOrNull(raw.change),
    history: raw.history === true,
    volumeUsd: numOrNull(raw.volumeUsd),
    biggestHour: h
      ? {
          start: String(h.start ?? ""),
          from: numOrNull(h.from) ?? 0,
          to: numOrNull(h.to) ?? 0,
          change: numOrNull(h.change) ?? 0,
        }
      : null,
  };
};

export async function getMarketMove(
  ctx: ToolContext,
  input: z.infer<typeof getMarketMoveInput>,
): Promise<CallToolResult> {
  const ref = splitMarketId(input.market_id);
  if (!ref) return fail(NEEDS_FULL_ID);
  return guarded(
    ctx,
    "get_market_move",
    async () => {
      const res = await ctx.api.get<unknown>(
        "/sdk/answers/move",
        {},
        { venue: ref.venue, market: ref.market, hours: input.hours },
      );
      const b = record(res.body);
      if (typeof b.venue !== "string") throw badResponse(res.requestId);
      const first = b.movedFirst ? record(b.movedFirst) : null;
      return ok({
        venue: b.venue,
        market: String(b.market ?? ref.market),
        question: strOrNull(b.question),
        hours: numOrNull(b.hours) ?? input.hours ?? 24,
        asOf: String(b.asOf ?? ""),
        ...toSeries(b),
        otherVenues: (Array.isArray(b.otherVenues) ? b.otherVenues : []).map(
          (raw) => {
            const o = record(raw);
            return {
              venue: String(o.venue ?? ""),
              market: String(o.market ?? ""),
              question: String(o.question ?? ""),
              inverse: o.inverse === true,
              confidence: String(o.confidence ?? ""),
              ...toSeries(o),
            };
          },
        ),
        movedFirst: first
          ? {
              venue: String(first.venue ?? ""),
              hourStarting: String(first.hourStarting ?? ""),
            }
          : null,
        notes: notesOf(b.notes),
        requestId: res.requestId,
      });
    },
    answersErrors,
  );
}

// ─── find_markets_for_story ───────────────────────────────────────────────

export const findMarketsForStoryInput = z.object({
  headline: z
    .string()
    .trim()
    .min(3)
    .max(300)
    .describe(
      'A news headline or a sentence about an event, in English, e.g. "Fed holds rates, signals cuts in March"',
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(10)
    .optional()
    .describe("How many questions to return (default 3)"),
  min_match: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe(
      "Share of the headline's weight a market must carry, 0-1 (default 0.5); lower finds looser matches",
    ),
});

const storyMarket = z.object({
  venue: z.string(),
  market: z.string(),
  question: z.string().nullable(),
  yes: nullableNumber,
  inverse: z.boolean(),
  confidence: z.string(),
  close: z.string().nullable(),
  updated: z.string().nullable(),
  ageSeconds: nullableNumber,
  stale: z.boolean(),
});

export const findMarketsForStoryOutput = z.object({
  asOf: z.string(),
  graphDate: z.string().nullable(),
  headline: z.string(),
  words: z.array(z.string()),
  groups: z.array(
    z.object({
      question: z.string().nullable(),
      match: z.number(),
      markets: z.array(storyMarket),
      noMatchOn: z.array(z.string()),
      spread: nullableNumber,
      disagree: z.boolean().nullable(),
    }),
  ),
  notes: z.array(z.string()),
  requestId: z.string(),
});

export const FIND_MARKETS_FOR_STORY_DESCRIPTION =
  "Find the prediction markets a news headline is about, on every venue that lists the same question: give a headline in English and get, " +
  "for each matching question, the market on each venue with its YES price, when it last changed and whether that price is stale, " +
  "the spread between venues and whether they disagree, and the venues with no matched market. Matching uses the headline's words by fixed rules " +
  "(names, teams and places count more than common words), so the same headline always gives the same markets. It says what the markets price, never why. " +
  "Use the market ids with get_market_prices, get_market_move or find_cheapest_route. Developer plan and up.";

export async function findMarketsForStory(
  ctx: ToolContext,
  input: z.infer<typeof findMarketsForStoryInput>,
): Promise<CallToolResult> {
  return guarded(
    ctx,
    "find_markets_for_story",
    async () => {
      const res = await ctx.api.get<unknown>(
        "/sdk/answers/story",
        {},
        {
          headline: input.headline,
          limit: input.limit ?? 3,
          minMatch: input.min_match,
        },
      );
      const b = record(res.body);
      if (!Array.isArray(b.groups)) throw badResponse(res.requestId);
      return ok({
        asOf: String(b.asOf ?? ""),
        graphDate: strOrNull(b.graphDate),
        headline: String(b.headline ?? input.headline),
        words: Array.isArray(b.words)
          ? b.words.filter((x): x is string => typeof x === "string")
          : [],
        groups: b.groups.map((raw) => {
          const g = record(raw);
          return {
            question: strOrNull(g.question),
            match: numOrNull(g.match) ?? 0,
            markets: (Array.isArray(g.markets) ? g.markets : []).map((m) => {
              const x = record(m);
              return {
                venue: String(x.venue ?? ""),
                market: String(x.market ?? ""),
                question: strOrNull(x.question),
                yes: numOrNull(x.yes),
                inverse: x.inverse === true,
                confidence: String(x.confidence ?? ""),
                close: strOrNull(x.close),
                updated: strOrNull(x.updated),
                ageSeconds: numOrNull(x.ageSeconds),
                stale: x.stale !== false,
              };
            }),
            noMatchOn: Array.isArray(g.noMatchOn)
              ? g.noMatchOn.filter((x): x is string => typeof x === "string")
              : [],
            spread: numOrNull(g.spread),
            disagree: typeof g.disagree === "boolean" ? g.disagree : null,
          };
        }),
        notes: notesOf(b.notes),
        requestId: res.requestId,
      });
    },
    answersErrors,
  );
}

// ─── Registration ─────────────────────────────────────────────────────────

export function registerAnswersTools(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.registerTool(
    "find_cheapest_route",
    {
      title: "Find the cheapest route",
      description: FIND_CHEAPEST_ROUTE_DESCRIPTION,
      inputSchema: findCheapestRouteInput,
      outputSchema: findCheapestRouteOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (input) => findCheapestRoute(ctx, input),
  );
  server.registerTool(
    "find_disagreements",
    {
      title: "Find where venues disagree",
      description: FIND_DISAGREEMENTS_DESCRIPTION,
      inputSchema: findDisagreementsInput,
      outputSchema: findDisagreementsOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (input) => findDisagreements(ctx, input),
  );
  server.registerTool(
    "get_market_move",
    {
      title: "Get a market's move",
      description: GET_MARKET_MOVE_DESCRIPTION,
      inputSchema: getMarketMoveInput,
      outputSchema: getMarketMoveOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (input) => getMarketMove(ctx, input),
  );
  server.registerTool(
    "find_markets_for_story",
    {
      title: "Find the markets a headline is about",
      description: FIND_MARKETS_FOR_STORY_DESCRIPTION,
      inputSchema: findMarketsForStoryInput,
      outputSchema: findMarketsForStoryOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (input) => findMarketsForStory(ctx, input),
  );
}
