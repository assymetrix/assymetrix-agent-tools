import {
  InMemoryTransport,
  type McpServer,
} from "@modelcontextprotocol/server";

import type { ApiClientDeps } from "../src/api-client.js";
import type { Config } from "../src/config.js";
import { createLogger } from "../src/log.js";
import type { Clock } from "../src/pacer.js";
import { createServer, createToolContext } from "../src/server.js";
import type { ToolContext } from "../src/tools/shared.js";

/** A made-up key in the real format. It must never show up in any output. */
/** Same shape as a real key (asy_ + 64 hex, api-keys.service), but made up. */
export const TEST_KEY =
  "asy_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
export const TEST_BASE = "https://api.test.invalid/api/v1";
export const T0 = Date.parse("2026-10-22T12:00:00.000Z");

export interface FakeClock {
  clock: Clock;
  sleeps: number[];
  advance(ms: number): void;
}

/** Virtual time: sleep() returns at once and moves the clock forward. */
export function fakeClock(start = T0): FakeClock {
  let t = start;
  const sleeps: number[] = [];
  return {
    clock: {
      now: () => t,
      sleep: async (ms) => {
        sleeps.push(ms);
        t += ms;
      },
    },
    sleeps,
    advance: (ms) => {
      t += ms;
    },
  };
}

export interface FakeCall {
  url: URL;
  headers: Record<string, string>;
  at: number;
}

export type FakeHandler = (
  call: FakeCall,
  index: number,
) => Response | Error | Promise<Response | Error>;

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export function timeoutError(): Error {
  return new DOMException(
    "The operation was aborted due to timeout",
    "TimeoutError",
  );
}

export interface Harness {
  ctx: ToolContext;
  calls: FakeCall[];
  logLines: string[];
  time: FakeClock;
}

export function makeHarness(
  handler: FakeHandler,
  overrides: Partial<Config> = {},
): Harness {
  const time = fakeClock();
  const calls: FakeCall[] = [];
  const logLines: string[] = [];
  const config: Config = {
    apiKey: TEST_KEY,
    baseUrl: TEST_BASE,
    baseUrlProblem: undefined,
    timeoutMs: 15_000,
    logLevel: "debug",
    ...overrides,
  };
  const log = createLogger(
    "debug",
    config.apiKey ? [config.apiKey] : [],
    (line) => logLines.push(line),
  );
  let n = 0;
  const deps: ApiClientDeps = {
    fetch: async (input, init) => {
      const call: FakeCall = {
        url: new URL(String(input)),
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        at: time.clock.now(),
      };
      calls.push(call);
      const result = await handler(call, calls.length - 1);
      if (result instanceof Error) throw result;
      return result;
    },
    clock: time.clock,
    newRequestId: () => `req-${++n}`,
    random: () => 0,
    timeoutSignal: () => new AbortController().signal,
  };
  return { ctx: createToolContext(config, log, deps), calls, logLines, time };
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

export interface McpTestClient {
  request(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<JsonRpcResponse>;
  callTool(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  initializeResult: Record<string, unknown>;
  close(): Promise<void>;
}

export interface ToolResult {
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

/**
 * A minimal JSON-RPC client over the SDK's in-memory transport, speaking the
 * 2025-11-25 handshake (initialize, then notifications/initialized).
 */
export async function connect(server: McpServer): Promise<McpTestClient> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const pending = new Map<number, (message: JsonRpcResponse) => void>();
  clientSide.onmessage = (message) => {
    const m = message as unknown as JsonRpcResponse;
    if (typeof m.id === "number" && pending.has(m.id)) {
      pending.get(m.id)?.(m);
      pending.delete(m.id);
    }
  };
  await server.connect(serverSide);
  await clientSide.start();
  let nextId = 1;
  const request = (method: string, params?: Record<string, unknown>) =>
    new Promise<JsonRpcResponse>((resolve, reject) => {
      const id = nextId++;
      pending.set(id, resolve);
      clientSide
        .send({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) })
        .catch(reject);
    });
  const init = await request("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "vitest", version: "0.0.0" },
  });
  if (!init.result)
    throw new Error(`initialize failed: ${JSON.stringify(init.error)}`);
  await clientSide.send({
    jsonrpc: "2.0",
    method: "notifications/initialized",
  });
  return {
    request,
    initializeResult: init.result,
    async callTool(name, args) {
      const res = await request("tools/call", { name, arguments: args });
      if (!res.result)
        throw new Error(`tools/call failed: ${JSON.stringify(res.error)}`);
      return res.result as unknown as ToolResult;
    },
    close: () => clientSide.close(),
  };
}

export async function connectHarness(
  handler: FakeHandler,
  overrides: Partial<Config> = {},
) {
  const harness = makeHarness(handler, overrides);
  const client = await connect(createServer(harness.ctx));
  return { ...harness, client };
}

export function textOf(result: ToolResult): string {
  return result.content.map((c) => c.text).join("\n");
}
