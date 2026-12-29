import { McpServer } from "@modelcontextprotocol/server";

import {
  type ApiClientDeps,
  createApiClient,
  defaultApiClientDeps,
} from "./api-client.js";
import type { Config } from "./config.js";
import { SERVER_INSTRUCTIONS } from "./instructions.js";
import type { Logger } from "./log.js";
import { registerAnswersTools } from "./tools/answers.js";
import { registerCrossVenueTools } from "./tools/answers-cross.js";
import { registerNewsTools } from "./tools/answers-news.js";
import { registerGetMarketHistory } from "./tools/get-market-history.js";
import { registerGetMarketPrices } from "./tools/get-market-prices.js";
import { registerSearchMarkets } from "./tools/search-markets.js";
import type { ToolContext } from "./tools/shared.js";
import { VERSION } from "./version.js";

export const SERVER_NAME = "assymetrix";

/**
 * Built once per process. Every McpServer the factory makes shares it, so
 * there is one request queue and one pacing gap however many are created.
 */
export function createToolContext(
  config: Config,
  log: Logger,
  deps: ApiClientDeps = defaultApiClientDeps,
): ToolContext {
  return {
    api: createApiClient(config, log, deps),
    config,
    log,
    clock: deps.clock,
  };
}

/** The factory serveStdio calls: a new McpServer on every call, per the SDK. */
export function createServer(ctx: ToolContext): McpServer {
  const server = new McpServer(
    {
      name: SERVER_NAME,
      version: VERSION,
      title: "Assymetrix prediction market data",
      websiteUrl: "https://assymetrix.com",
    },
    { instructions: SERVER_INSTRUCTIONS },
  );
  registerSearchMarkets(server, ctx);
  registerGetMarketPrices(server, ctx);
  registerGetMarketHistory(server, ctx);
  registerAnswersTools(server, ctx);
  registerCrossVenueTools(server, ctx);
  registerNewsTools(server, ctx);
  return server;
}
