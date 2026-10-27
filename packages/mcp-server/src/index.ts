#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { loadConfig } from "./config.js";
import { createLogger } from "./log.js";
import { createServer, createToolContext } from "./server.js";
import { VERSION } from "./version.js";

const config = loadConfig();
const log = createLogger(config.logLevel, config.apiKey ? [config.apiKey] : []);

if (!config.apiKey) {
  log.warn(
    "ASSYMETRIX_API_KEY is not set. The tools are listed, and each call explains how to get a free key.",
  );
} else if (!config.apiKey.startsWith("asy_")) {
  log.warn(
    "ASSYMETRIX_API_KEY does not look like an Assymetrix key (they start with asy_).",
  );
}
if (config.baseUrlProblem) log.error(config.baseUrlProblem);

const ctx = createToolContext(config, log);
const handle = serveStdio(() => createServer(ctx), {
  onerror: (error) => log.error(`stdio transport error: ${error.message}`),
});

const shutdown = () => {
  void handle.close().finally(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

log.info(`assymetrix-mcp ${VERSION} is serving on stdio`);
