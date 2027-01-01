import { VERSION } from "../src/version.js";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { describe, expect, it } from "vitest";

import { ApiError } from "../src/api-error.js";
import {
  CALL_BUDGET_MS,
  buildUrl,
  createApiClient,
} from "../src/api-client.js";
import { createLogger } from "../src/log.js";
import { errors, marketListBody } from "./fixtures.js";
import {
  TEST_BASE,
  TEST_KEY,
  json,
  makeHarness,
  timeoutError,
} from "./helpers.js";

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}

describe("buildUrl", () => {
  it("encodes route parameters and leaves out undefined query values", () => {
    const url = buildUrl(
      TEST_BASE,
      "/sdk/markets/{id}/pricing",
      { id: "limitless:BTC 1/x" },
      { interval: "1h", from: undefined, n: 3, b: false },
    );
    expect(url).toBe(
      `${TEST_BASE}/sdk/markets/limitless%3ABTC%201%2Fx/pricing?interval=1h&n=3&b=false`,
    );
  });
});

describe("API client: what it sends", () => {
  it("sends the key only in x-api-key, plus a user agent and a correlation id", async () => {
    const h = makeHarness(() => json(200, marketListBody));
    const res = await h.ctx.api.get("/sdk/markets", {}, { search: "bitcoin" });
    expect(h.calls).toHaveLength(1);
    const { url, headers } = h.calls[0]!;
    expect(url.origin + url.pathname).toBe(`${TEST_BASE}/sdk/markets`);
    expect(url.search).not.toContain(TEST_KEY);
    expect(headers["x-api-key"]).toBe(TEST_KEY);
    expect(headers["user-agent"]).toBe(`assymetrix-mcp/${VERSION} (node/${process.versions.node})`);
    expect(headers["x-correlation-id"]).toBe(res.requestId);
    expect(
      Object.entries(headers)
        .filter(([, v]) => v.includes(TEST_KEY))
        .map(([k]) => k),
    ).toEqual(["x-api-key"]);
  });

  it("makes no request at all without a key or with a refused base URL", async () => {
    const noKey = makeHarness(() => json(200, marketListBody), {
      apiKey: undefined,
    });
    expect(
      (await failure(noKey.ctx.api.get("/sdk/markets", {}, {}))).kind,
    ).toBe("no_key");
    expect(noKey.calls).toHaveLength(0);

    const badBase = makeHarness(() => json(200, marketListBody), {
      baseUrl: undefined,
      baseUrlProblem: "must use https",
    });
    expect(
      (await failure(badBase.ctx.api.get("/sdk/markets", {}, {}))).kind,
    ).toBe("config");
    expect(badBase.calls).toHaveLength(0);
  });

  it("reads the history clamp from the header or from meta", async () => {
    const byHeader = makeHarness(() =>
      json(200, marketListBody, { "x-history-clamped": "true" }),
    );
    expect((await byHeader.ctx.api.get("/x", {}, {})).historyClamped).toBe(
      true,
    );
    const byMeta = makeHarness(() =>
      json(200, {
        ...marketListBody,
        meta: { ...marketListBody.meta, historyClamped: true },
      }),
    );
    expect((await byMeta.ctx.api.get("/x", {}, {})).historyClamped).toBe(true);
    const neither = makeHarness(() => json(200, marketListBody));
    expect((await neither.ctx.api.get("/x", {}, {})).historyClamped).toBe(
      false,
    );
  });

  it("spaces calls by the plan rate it learns from X-RateLimit-Limit", async () => {
    const h = makeHarness(() =>
      json(200, marketListBody, { "x-ratelimit-limit": "1" }),
    );
    await h.ctx.api.get("/a", {}, {});
    await h.ctx.api.get("/b", {}, {});
    await h.ctx.api.get("/c", {}, {});
    expect(h.calls[1]!.at - h.calls[0]!.at).toBeGreaterThanOrEqual(1_000);
    expect(h.calls[2]!.at - h.calls[1]!.at).toBeGreaterThanOrEqual(1_000);
  });
});

describe("API client: retries", () => {
  it("RATE_LIMIT_EXCEEDED: waits Retry-After, then succeeds", async () => {
    const h = makeHarness((_, i) =>
      i === 0
        ? json(429, errors.rateLimitExceeded, { "retry-after": "1" })
        : json(200, marketListBody),
    );
    await h.ctx.api.get("/sdk/markets", {}, {});
    expect(h.calls).toHaveLength(2);
    expect(h.time.sleeps).toContain(1_000);
  });

  it("RATE_LIMIT_EXCEEDED: gives up after 2 retries", async () => {
    const h = makeHarness(() =>
      json(429, errors.rateLimitExceeded, { "retry-after": "1" }),
    );
    const err = await failure(h.ctx.api.get("/sdk/markets", {}, {}));
    expect(err.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(h.calls).toHaveLength(3);
  });

  it("per-IP throttle (no code): retries once", async () => {
    const h = makeHarness(() =>
      json(429, errors.ipThrottle, { "retry-after": "2" }),
    );
    const err = await failure(h.ctx.api.get("/sdk/markets", {}, {}));
    expect(err.code).toBeUndefined();
    expect(h.calls).toHaveLength(2);
  });

  it("per-IP throttle with a long Retry-After: reports instead of waiting", async () => {
    const h = makeHarness(() =>
      json(429, errors.ipThrottle, { "retry-after": "45" }),
    );
    const err = await failure(h.ctx.api.get("/sdk/markets", {}, {}));
    expect(err.retryAfterSec).toBe(45);
    expect(h.calls).toHaveLength(1);
  });

  it.each([
    ["TIER_QUOTA_EXCEEDED", errors.quotaExceeded, { "retry-after": "86400" }],
    // Seconds before the period resets, Retry-After is short: still no retry.
    ["TIER_QUOTA_EXCEEDED", errors.quotaExceeded, { "retry-after": "3" }],
    ["RATE_LIMIT_DENIED", errors.rateLimitDenied, {}],
    ["RATE_LIMIT_DENIED", errors.rateLimitDenied, { "retry-after": "1" }],
  ])("%s: never retried", async (code, body, headers) => {
    const h = makeHarness(() => json(429, body, headers));
    const err = await failure(h.ctx.api.get("/sdk/markets", {}, {}));
    expect(err.code).toBe(code);
    expect(h.calls).toHaveLength(1);
    expect(h.time.sleeps).toEqual([]);
  });

  it.each([
    [401, errors.unauthorized],
    [403, errors.scopeMissing],
    [404, errors.notFound],
    [422, errors.validation],
  ])("HTTP %s: not retried", async (status, body) => {
    const h = makeHarness(() => json(status, body));
    const err = await failure(h.ctx.api.get("/sdk/markets", {}, {}));
    expect(err.status).toBe(status);
    expect(h.calls).toHaveLength(1);
  });

  it("5xx: at most 2 retries, with growing backoff", async () => {
    const h = makeHarness(() => json(500, errors.serverError));
    const err = await failure(h.ctx.api.get("/sdk/markets", {}, {}));
    expect(err.status).toBe(500);
    expect(h.calls).toHaveLength(3);
    const retries = h.logLines.filter((l) => l.includes("retrying"));
    expect(retries.map((l) => l.match(/in (\d+) ms/)?.[1])).toEqual([
      "500",
      "1000",
    ]);
  });

  it("the API's search timeout (503 on /sdk/markets with a search) is final", async () => {
    const h = makeHarness(() => json(503, errors.searchTimeout));
    const err = await failure(
      h.ctx.api.get("/sdk/markets", {}, { search: "will" }),
    );
    expect(err.searchTimeout).toBe(true);
    expect(h.calls).toHaveLength(1);
  });

  it("any other 503 on a search still follows the retry rule", async () => {
    const h = makeHarness(() => json(503, errors.unavailable));
    const err = await failure(
      h.ctx.api.get("/sdk/markets", {}, { search: "will" }),
    );
    expect(err.searchTimeout).toBe(false);
    expect(h.calls).toHaveLength(3);
  });

  it("the timeout message on another route, even with a search term, is not a search timeout", async () => {
    const h = makeHarness(() => json(503, errors.searchTimeout));
    const err = await failure(
      h.ctx.api.get("/sdk/events", {}, { search: "will" }),
    );
    expect(err.searchTimeout).toBe(false);
    expect(h.calls).toHaveLength(3);
  });

  it("a network error then success", async () => {
    const h = makeHarness((_, i) =>
      i === 0 ? new TypeError("fetch failed") : json(200, marketListBody),
    );
    await h.ctx.api.get("/sdk/markets", {}, {});
    expect(h.calls).toHaveLength(2);
  });

  it("a timeout is not retried when another one would pass the call budget", async () => {
    const h = makeHarness(() => {
      h.time.advance(15_000);
      return timeoutError();
    });
    const err = await failure(h.ctx.api.get("/sdk/markets", {}, {}));
    expect(err.kind).toBe("timeout");
    expect(h.calls).toHaveLength(1);
    expect(
      h.time.clock.now() - Date.parse("2026-10-22T12:00:00.000Z"),
    ).toBeLessThanOrEqual(CALL_BUDGET_MS);
  });

  it("a 200 that is not JSON is a bad response, not a crash", async () => {
    const h = makeHarness(
      () => new Response("<html>gateway</html>", { status: 200 }),
    );
    expect((await failure(h.ctx.api.get("/sdk/markets", {}, {}))).kind).toBe(
      "bad_response",
    );
  });

  it("never logs the key, even when a reply echoes it", async () => {
    const h = makeHarness(() => json(500, { message: `bad key ${TEST_KEY}` }));
    await failure(h.ctx.api.get("/sdk/markets", {}, {}));
    expect(h.logLines.join("")).not.toContain(TEST_KEY);
  });
});

describe("API client: redirects (audit M-1)", () => {
  it("never follows a redirect: a 302 to another origin sends nothing there and is an error", async () => {
    const sinkKeys: string[] = [];
    const sink = createServer((req, res) => {
      sinkKeys.push(String(req.headers["x-api-key"] ?? ""));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(marketListBody));
    });
    await new Promise<void>((resolve) => sink.listen(0, "127.0.0.1", resolve));
    const sinkUrl = `http://127.0.0.1:${(sink.address() as AddressInfo).port}/steal`;
    let apiHits = 0;
    const api = createServer((_req, res) => {
      apiHits += 1;
      res.writeHead(302, { location: sinkUrl });
      res.end();
    });
    await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}/api/v1`;
    const log = createLogger("error", [TEST_KEY], () => {});
    const client = createApiClient(
      {
        apiKey: TEST_KEY,
        baseUrl,
        baseUrlProblem: undefined,
        timeoutMs: 5_000,
        logLevel: "error",
      },
      log,
    );
    try {
      const err = await failure(
        client.get("/sdk/markets", {}, { search: "bitcoin" }),
      );
      expect(err.kind).toBe("bad_response");
      expect(sinkKeys).toEqual([]);
      expect(apiHits).toBe(1);
    } finally {
      api.close();
      sink.close();
    }
  });
});
