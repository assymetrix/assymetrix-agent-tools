import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { type IncomingHttpHeaders, type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { errors, marketListBody } from "./fixtures.js";
import { TEST_KEY } from "./helpers.js";

/**
 * End to end through the built binary: a real child process on stdio,
 * talking to a fake API on 127.0.0.1. Nothing leaves this machine.
 */
const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));

interface Seen {
  path: string;
  headers: IncomingHttpHeaders;
}

let api: Server;
let apiBase: string;
const seen: Seen[] = [];

beforeAll(async () => {
  if (!existsSync(BIN))
    throw new Error(
      "dist/index.js is missing: run the build first (pnpm build)",
    );
  api = createServer((req, res) => {
    seen.push({ path: req.url ?? "", headers: req.headers });
    const unauthorized = req.headers["x-api-key"] !== TEST_KEY;
    res.writeHead(unauthorized ? 401 : 200, {
      "content-type": "application/json",
      "x-ratelimit-limit": "1",
    });
    res.end(
      JSON.stringify(unauthorized ? errors.unauthorized : marketListBody),
    );
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  apiBase = `http://127.0.0.1:${(api.address() as AddressInfo).port}/api/v1`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => api.close(() => resolve()));
});

interface Run {
  stdout: string;
  stderr: string;
  responses: Map<number, Record<string, unknown>>;
}

/** Sends the messages one by one, waits for each answer, then closes stdin. */
async function run(
  env: Record<string, string | undefined>,
  messages: Record<string, unknown>[],
): Promise<Run> {
  const childEnv: NodeJS.ProcessEnv = { PATH: process.env.PATH, ...env };
  for (const key of Object.keys(childEnv))
    if (childEnv[key] === undefined) delete childEnv[key];
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [BIN], {
    env: childEnv,
    stdio: "pipe",
  });
  let stdout = "";
  let stderr = "";
  const responses = new Map<number, Record<string, unknown>>();
  const waiters = new Map<number, () => void>();
  child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
  child.stdout.on("data", (d: Buffer) => {
    stdout += d.toString();
    for (const line of stdout.split("\n")) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line) as { id?: number };
        if (typeof msg.id === "number" && !responses.has(msg.id)) {
          responses.set(msg.id, msg as Record<string, unknown>);
          waiters.get(msg.id)?.();
        }
      } catch {
        // partial line; the next chunk completes it
      }
    }
  });
  for (const message of messages) {
    const id = message.id;
    const answered =
      typeof id === "number"
        ? new Promise<void>((resolve, reject) => {
            waiters.set(id, resolve);
            setTimeout(
              () =>
                reject(
                  new Error(
                    `no answer to ${String(message.method)} (stderr: ${stderr})`,
                  ),
                ),
              10_000,
            );
          })
        : Promise.resolve();
    child.stdin.write(`${JSON.stringify(message)}\n`);
    await answered;
  }
  child.stdin.end();
  await new Promise<void>((resolve) => child.on("close", () => resolve()));
  return { stdout, stderr, responses };
}

const handshake = [
  {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "stdio-test", version: "0" },
    },
  },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 2, method: "tools/list" },
];

const search = (id: number) => ({
  jsonrpc: "2.0",
  id,
  method: "tools/call",
  params: { name: "search_markets", arguments: { query: "bitcoin" } },
});

function expectOnlyJsonRpcOnStdout(stdout: string) {
  const lines = stdout.split("\n").filter((l) => l.trim().length > 0);
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    const msg = JSON.parse(line) as { jsonrpc?: string };
    expect(msg.jsonrpc).toBe("2.0");
  }
}

describe("the built binary over stdio", () => {
  it("with a key: lists tools, calls the API once per call, and stdout carries only JSON-RPC", async () => {
    seen.length = 0;
    const result = await run(
      {
        ASSYMETRIX_API_KEY: TEST_KEY,
        ASSYMETRIX_API_BASE_URL: apiBase,
        ASSYMETRIX_LOG_LEVEL: "debug",
      },
      [...handshake, search(3), search(4)],
    );
    expectOnlyJsonRpcOnStdout(result.stdout);
    const tools = (
      result.responses.get(2)?.result as { tools: { name: string }[] }
    ).tools;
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
    const call = result.responses.get(3)?.result as {
      isError?: boolean;
      structuredContent: { markets: unknown[] };
    };
    expect(call.isError).toBeFalsy();
    expect(call.structuredContent.markets).toHaveLength(2);
    expect(seen).toHaveLength(2);
    expect(seen[0]!.path).toContain("/api/v1/sdk/markets?search=bitcoin");
    expect(seen[0]!.headers["x-api-key"]).toBe(TEST_KEY);
    // the key goes to the API header and nowhere else
    expect(result.stdout).not.toContain(TEST_KEY);
    expect(result.stderr).not.toContain(TEST_KEY);
    expect(result.stderr).toContain("GET /sdk/markets 200");
  });

  it("with a wrong key: a clear error, and the key is still never printed", async () => {
    const wrong = "asy_" + "deadbeef".repeat(8);
    const result = await run(
      {
        ASSYMETRIX_API_KEY: wrong,
        ASSYMETRIX_API_BASE_URL: apiBase,
        ASSYMETRIX_LOG_LEVEL: "debug",
      },
      [...handshake, search(3)],
    );
    expectOnlyJsonRpcOnStdout(result.stdout);
    const call = result.responses.get(3)?.result as {
      isError?: boolean;
      content: { text: string }[];
    };
    expect(call.isError).toBe(true);
    expect(call.content[0]!.text).toContain("rejected the API key");
    expect(result.stdout + result.stderr).not.toContain(wrong);
  });

  it("without a key: starts, lists tools, and sends no request", async () => {
    seen.length = 0;
    const result = await run(
      { ASSYMETRIX_API_KEY: undefined, ASSYMETRIX_API_BASE_URL: apiBase },
      [...handshake, search(3)],
    );
    expectOnlyJsonRpcOnStdout(result.stdout);
    expect(
      (result.responses.get(2)?.result as { tools: unknown[] }).tools,
    ).toHaveLength(13);
    const call = result.responses.get(3)?.result as {
      isError?: boolean;
      content: { text: string }[];
    };
    expect(call.isError).toBe(true);
    expect(call.content[0]!.text).toContain("No Assymetrix API key is set");
    expect(seen).toHaveLength(0);
    expect(result.stderr).toContain("ASSYMETRIX_API_KEY is not set");
  });

  it("refuses a plain-http base URL that is not this machine, and sends nothing", async () => {
    seen.length = 0;
    const result = await run(
      {
        ASSYMETRIX_API_KEY: TEST_KEY,
        ASSYMETRIX_API_BASE_URL: "http://api.example.invalid/api/v1",
      },
      [...handshake, search(3)],
    );
    const call = result.responses.get(3)?.result as {
      isError?: boolean;
      content: { text: string }[];
    };
    expect(call.isError).toBe(true);
    expect(call.content[0]!.text).toContain("must use https");
    expect(seen).toHaveLength(0);
  });
});
