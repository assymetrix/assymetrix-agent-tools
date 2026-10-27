/**
 * Replies shaped like the Assymetrix Data API v1 (`/sdk` routes): the response
 * envelope, markets, candles, trades, and the API's error bodies.
 */

const meta = {
  requestId: "server-generated",
  timestamp: "2026-10-22T11:59:58.000Z",
  version: "1.0",
  platform: "assymetrix",
};

export const polymarketMarket = {
  id: "polymarket:0xabc123",
  platform: "polymarket",
  platformId: "0xabc123",
  platformMarketId: "601697",
  question: "Will Bitcoin reach $150k by the end of 2026?",
  description:
    'This market resolves to "Yes" if the Binance BTC/USDT 1-minute candle closes above $150,000 at any time before 2027-01-01 00:00 UTC.',
  slug: "bitcoin-150k-2026",
  category: "crypto",
  marketType: "binary",
  status: "active",
  pricing: {
    lastPrice: 0.23,
    bestBid: 0.22,
    bestAsk: 0.24,
    spread: 0.02,
    priceChange1h: null,
    priceChange24h: -0.01,
    priceChange7d: 0.03,
  },
  volume: {
    volume24hUsd: "125000.123456",
    volume7dUsd: "750000.000000",
    volumeTotalUsd: "4200000.000000",
  },
  liquidityUsd: "500000.000000",
  openInterestUsd: null,
  outcomes: [
    {
      id: "polymarket:0xabc123:0",
      index: 0,
      label: "Yes",
      price: 0.23,
      winner: null,
      tokenId: "7132",
    },
    {
      id: "polymarket:0xabc123:1",
      index: 1,
      label: "No",
      price: 0.77,
      winner: null,
      tokenId: "7133",
    },
  ],
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T23:59:59.000Z",
  negRisk: false,
  negRiskMarketId: null,
};

export const kalshiMarket = {
  ...polymarketMarket,
  id: "kalshi:KXBTC-26DEC31-T150000",
  platform: "kalshi",
  platformId: "KXBTC-26DEC31-T150000",
  platformMarketId: "KXBTC-26DEC31-T150000",
  slug: "kxbtc-26dec31-t150000",
  pricing: {
    ...polymarketMarket.pricing,
    lastPrice: 0.21,
    bestBid: 0.2,
    bestAsk: 0.22,
  },
  volume: {
    volume24hUsd: "40000.000000",
    volume7dUsd: null,
    volumeTotalUsd: "900000.000000",
  },
  outcomes: null,
};

/** GET /sdk/markets (lists leave outcomes out: includeOutcomes false). */
export const marketListBody = {
  data: [
    { ...polymarketMarket, outcomes: null },
    { ...kalshiMarket, outcomes: null },
  ],
  total: 2,
  page: 1,
  limit: 10,
  hasNextPage: false,
  meta,
};

/** GET /sdk/markets/{id} */
export const marketDetailBody = { data: polymarketMarket, meta };

/** GET /sdk/markets/{id}/pricing */
export function pricingBody(candleTimes: string[]) {
  return {
    data: {
      marketId: polymarketMarket.id,
      interval: "1h",
      currentPrice: 0.23,
      candles: candleTimes.map((time, i) => ({
        time,
        open: 0.2 + i / 1000,
        high: 0.25,
        low: 0.19,
        close: 0.21 + i / 1000,
        volumeUsd: "1250.500000",
      })),
      from: candleTimes[0] ?? "2026-10-15T12:00:00.000Z",
      to: candleTimes.at(-1) ?? "2026-10-22T12:00:00.000Z",
    },
    meta,
  };
}

/** GET /sdk/markets/{id}/trades */
export const tradesBody = {
  data: [
    {
      id: "polymarket:0xtx1",
      platform: "polymarket",
      marketId: polymarketMarket.id,
      outcomeIndex: 0,
      outcomeLabel: "Yes",
      timestamp: "2026-10-22T11:58:00.000Z",
      side: "buy",
      price: "0.230000",
      size: "100.000000",
      usdValue: "23.000000",
      maker: "0xmaker",
      taker: "0xtaker",
      transactionHash: "0xtx1",
      role: "taker",
      matchId: "polymarket:match:0xtx1",
    },
  ],
  total: 1,
  page: 1,
  limit: 50,
  hasNextPage: true,
  meta,
};

export const errors = {
  unauthorized: { statusCode: 401, message: "Invalid or missing API key" },
  scopeMissing: {
    code: "TIER_SCOPE_MISSING",
    requiredScope: "read:trades",
    product: "data_api",
    upgradeUrl: "/billing",
    message:
      "Your current plan does not include required scope(s): read:trades. Upgrade your plan to unlock this endpoint.",
  },
  keyScope: {
    statusCode: 403,
    message: "Your API key does not have the required scope(s): read:trades",
    error: "Forbidden",
  },
  notFound: {
    statusCode: 404,
    message: "Market not found",
    error: "Not Found",
  },
  validation: {
    status: 422,
    errors: {
      interval:
        "interval must be one of the following values: 1m, 5m, 15m, 30m, 1h, 4h, 1d",
    },
  },
  rateLimitExceeded: {
    statusCode: 429,
    code: "RATE_LIMIT_EXCEEDED",
    product: "data_api",
    message: "Request rate limit exceeded (1 req/sec). Retry in 1s.",
    retryAfterMs: 800,
    limit: 1,
  },
  rateLimitDenied: {
    statusCode: 429,
    code: "RATE_LIMIT_DENIED",
    product: "data_api",
    message: "Your current plan does not include API rate-limited access.",
  },
  quotaExceeded: {
    statusCode: 429,
    code: "TIER_QUOTA_EXCEEDED",
    product: "data_api",
    feature: "REST_API",
    message:
      "API usage limit for the current billing period exceeded (10000/10000). Upgrade your plan to increase the limit.",
    currentUsage: 10_000,
    limit: 10_000,
    resetAt: 1_793_000_000,
  },
  ipThrottle: {
    statusCode: 429,
    message: "ThrottlerException: Too Many Requests",
  },
  serverError: { statusCode: 500, message: "Internal server error" },
  searchTimeout: {
    statusCode: 503,
    message: "Market search timed out after 10 s. Try a more specific search term.",
    error: "Service Unavailable",
  },
  unavailable: { statusCode: 503, message: "Service Unavailable" },
};
