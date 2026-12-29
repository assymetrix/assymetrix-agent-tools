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
  numOrNull,
  ok,
  record,
  strOrNull,
} from "./shared.js";

/**
 * Two cross-venue answers (Developer plan and up): who moved first after a jump, and which venues
 * list a question. Both report what the record shows and when; neither says why.
 */

const NEEDS_FULL_ID =
  'This tool needs the market id from search_markets, with its venue in front (e.g. "polymarket:0x…"). Call search_markets first.';
const notesOf = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const nullableNumber = z.number().nullable();
const nullableString = z.string().nullable();

// ─── who_moved_first ──────────────────────────────────────────────────────

export const whoMovedFirstInput = z.object({
  market_id: MarketIdSchema,
  at: z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/,
    )
    .optional()
    .describe(
      "When the jump happened, as an ISO time with a zone (e.g. 2026-12-28T07:08:00Z). Leave out for the biggest one-minute move of the last 24 hours.",
    ),
  minutes: z
    .number()
    .int()
    .min(5)
    .max(60)
    .optional()
    .describe("Minutes either side of the jump to look at (default 15)"),
  min_move: z
    .number()
    .min(0.01)
    .max(0.5)
    .optional()
    .describe(
      "Smallest change in YES price that counts as a move (default 0.03 = 3 points)",
    ),
});

const venueRow = z.object({
  venue: z.string(),
  market: z.string(),
  question: nullableString,
  inverse: z.boolean(),
  before: nullableNumber,
  after: nullableNumber,
  change: nullableNumber,
  moved: z.boolean(),
  crossedAt: nullableString,
  rank: nullableNumber,
  lagMs: nullableNumber,
  trades: z.number(),
  /** The evidence behind a lead: the crossing held, the recording had no gap, all trades were read. */
  crossingHeld: z.boolean().nullable(),
  recordedWithoutGap: z.boolean().nullable(),
  tradesCut: z.boolean().nullable(),
});

export const whoMovedFirstOutput = z.object({
  question: nullableString,
  at: nullableString,
  venues: z.array(venueRow),
  movedFirst: z
    .object({ venue: z.string(), market: z.string(), leadMs: z.number() })
    .nullable(),
  notCovered: z.array(
    z.object({ venue: z.string(), market: z.string(), why: z.string() }),
  ),
  notes: z.array(z.string()),
  requestId: z.string(),
});

export const WHO_MOVED_FIRST_DESCRIPTION =
  "For a jump in one market, show when each venue listing the same question crossed the middle of its own move, by the time Assymetrix's recorder received the trade, " +
  "and how far behind the first each one was in milliseconds. A venue is named as first only when the evidence holds (a lead of three seconds or more on the recorder's clock, since a busy recorder can receive a trade 2-3 s late, and not the other way on the venues' own clocks, " +
  "the price stayed past the middle, the venue behind still traded at the old price, no recorder gap); otherwise movedFirst is null and the notes say why. Polymarket and Kalshi so far. " +
  "It reports what moved and when, never why: do not present a cause, and never call a trader an insider. Developer plan and up.";

export async function whoMovedFirst(
  ctx: ToolContext,
  input: z.infer<typeof whoMovedFirstInput>,
): Promise<CallToolResult> {
  const ref = splitMarketId(input.market_id);
  if (!ref) return fail(NEEDS_FULL_ID);
  return guarded(
    ctx,
    "who_moved_first",
    async () => {
      const res = await ctx.api.get<unknown>(
        "/sdk/answers/first-move",
        {},
        {
          venue: ref.venue,
          market: ref.market,
          at: input.at,
          minutes: input.minutes,
          minMove: input.min_move,
        },
      );
      const b = record(res.body);
      if (!Array.isArray(b.venues)) throw badResponse(res.requestId);
      const first = b.movedFirst ? record(b.movedFirst) : null;
      return ok({
        question: strOrNull(b.question),
        at: strOrNull(b.at),
        venues: b.venues.map((raw) => {
          const v = record(raw);
          return {
            venue: String(v.venue ?? ""),
            market: String(v.market ?? ""),
            question: strOrNull(v.question),
            inverse: v.inverse === true,
            before: numOrNull(v.before),
            after: numOrNull(v.after),
            change: numOrNull(v.change),
            moved: v.moved === true,
            crossedAt: strOrNull(v.crossedAt),
            rank: numOrNull(v.rank),
            lagMs: numOrNull(v.lagMs),
            trades: numOrNull(v.trades) ?? 0,
            crossingHeld:
              typeof v.crossingHeld === "boolean" ? v.crossingHeld : null,
            recordedWithoutGap:
              typeof v.recordedWithoutGap === "boolean"
                ? v.recordedWithoutGap
                : null,
            tradesCut: typeof v.tradesCut === "boolean" ? v.tradesCut : null,
          };
        }),
        movedFirst: first
          ? {
              venue: String(first.venue ?? ""),
              market: String(first.market ?? ""),
              leadMs: numOrNull(first.leadMs) ?? 0,
            }
          : null,
        notCovered: (Array.isArray(b.notCovered) ? b.notCovered : []).map(
          (raw) => {
            const n = record(raw);
            return {
              venue: String(n.venue ?? ""),
              market: String(n.market ?? ""),
              why: String(n.why ?? ""),
            };
          },
        ),
        notes: notesOf(b.notes),
        requestId: res.requestId,
      });
    },
    (err) => ({ ...answersErrors(err), notFoundFromApi: true }),
  );
}

// ─── find_venues_listing ──────────────────────────────────────────────────

export const findVenuesListingInput = z.object({
  market_id: MarketIdSchema,
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .describe(
      "Use the newest Market Graph on or before this day (YYYY-MM-DD). Leave out for the newest.",
    ),
});

export const findVenuesListingOutput = z.object({
  question: nullableString,
  checked: z.string(),
  venues: z.array(
    z.object({
      venue: z.string(),
      status: z.enum(["listed", "unverified", "no-match", "not-checked"]),
      marketsInList: nullableNumber,
      markets: z.array(
        z.object({
          market: z.string(),
          text: z.string(),
          confidence: z.string(),
          inverse: z.boolean(),
          openNow: z.boolean().nullable(),
        }),
      ),
    }),
  ),
  notes: z.array(z.string()),
  requestId: z.string(),
});

export const FIND_VENUES_LISTING_DESCRIPTION =
  "Show which venues list the same question as a market, which don't, and when that was checked (the day of the newest Market Graph and how many open markets each venue had). " +
  "Statuses: listed (with the matching markets and whether each is still open), unverified (the matcher found a candidate but that venue pair has not passed the 95% accuracy check, so it is neither listed nor not), " +
  "no-match (the matcher paired none of that venue's markets with it: not proof the venue lacks the question) and not-checked. Say no-match as 'no match found', never as 'not listed'. Developer plan and up.";

const STATUSES = ["listed", "unverified", "no-match", "not-checked"] as const;

export async function findVenuesListing(
  ctx: ToolContext,
  input: z.infer<typeof findVenuesListingInput>,
): Promise<CallToolResult> {
  const ref = splitMarketId(input.market_id);
  if (!ref) return fail(NEEDS_FULL_ID);
  return guarded(
    ctx,
    "find_venues_listing",
    async () => {
      const res = await ctx.api.get<unknown>(
        "/sdk/answers/listed",
        {},
        { venue: ref.venue, market: ref.market, date: input.date },
      );
      const b = record(res.body);
      if (!Array.isArray(b.venues)) throw badResponse(res.requestId);
      return ok({
        question: strOrNull(b.question),
        checked: String(b.checked ?? ""),
        venues: b.venues.map((raw) => {
          const v = record(raw);
          const status = STATUSES.find((s) => s === v.status) ?? "not-checked";
          return {
            venue: String(v.venue ?? ""),
            status,
            marketsInList: numOrNull(v.marketsInList),
            markets: (Array.isArray(v.markets) ? v.markets : []).map((m) => {
              const x = record(m);
              return {
                market: String(x.market ?? ""),
                text: String(x.text ?? ""),
                confidence: String(x.confidence ?? ""),
                inverse: x.inverse === true,
                openNow: typeof x.openNow === "boolean" ? x.openNow : null,
              };
            }),
          };
        }),
        notes: notesOf(b.notes),
        requestId: res.requestId,
      });
    },
    (err) => ({ ...answersErrors(err), notFoundFromApi: true }),
  );
}

export function registerCrossVenueTools(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.registerTool(
    "who_moved_first",
    {
      title: "Who moved first after a jump",
      description: WHO_MOVED_FIRST_DESCRIPTION,
      inputSchema: whoMovedFirstInput,
      outputSchema: whoMovedFirstOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (input) => whoMovedFirst(ctx, input),
  );
  server.registerTool(
    "find_venues_listing",
    {
      title: "Which venues list this question",
      description: FIND_VENUES_LISTING_DESCRIPTION,
      inputSchema: findVenuesListingInput,
      outputSchema: findVenuesListingOutput,
      annotations: READ_ONLY_ANNOTATIONS,
    },
    (input) => findVenuesListing(ctx, input),
  );
}
