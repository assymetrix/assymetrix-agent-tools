import { describe, expect, it } from "vitest";

import {
  DEFAULT_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  loadConfig,
  parseBaseUrl,
} from "../src/config.js";
import { createLogger, redact } from "../src/log.js";
import { TEST_KEY } from "./helpers.js";

describe("loadConfig", () => {
  it("starts without a key and uses the production defaults", () => {
    const config = loadConfig({});
    expect(config.apiKey).toBeUndefined();
    expect(config.baseUrl).toBe(DEFAULT_BASE_URL);
    expect(config.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    expect(config.logLevel).toBe("warn");
  });

  it("trims a pasted key and treats a blank one as unset", () => {
    expect(loadConfig({ ASSYMETRIX_API_KEY: `  ${TEST_KEY}\n` }).apiKey).toBe(
      TEST_KEY,
    );
    expect(loadConfig({ ASSYMETRIX_API_KEY: "   " }).apiKey).toBeUndefined();
  });

  it("ignores a timeout outside 1-60 s and an unknown log level", () => {
    expect(loadConfig({ ASSYMETRIX_TIMEOUT_MS: "500" }).timeoutMs).toBe(
      DEFAULT_TIMEOUT_MS,
    );
    expect(loadConfig({ ASSYMETRIX_TIMEOUT_MS: "soon" }).timeoutMs).toBe(
      DEFAULT_TIMEOUT_MS,
    );
    expect(loadConfig({ ASSYMETRIX_TIMEOUT_MS: "30000" }).timeoutMs).toBe(
      30_000,
    );
    expect(loadConfig({ ASSYMETRIX_LOG_LEVEL: "DEBUG" }).logLevel).toBe(
      "debug",
    );
    expect(loadConfig({ ASSYMETRIX_LOG_LEVEL: "loud" }).logLevel).toBe("warn");
  });
});

describe("parseBaseUrl", () => {
  it("accepts https and drops a trailing slash", () => {
    expect(parseBaseUrl("https://api.example.com/api/v1/").baseUrl).toBe(
      "https://api.example.com/api/v1",
    );
  });

  it("accepts plain http only on this machine", () => {
    expect(parseBaseUrl("http://localhost:3000/api/v1").baseUrl).toBe(
      "http://localhost:3000/api/v1",
    );
    expect(parseBaseUrl("http://127.0.0.1:3000/api/v1").baseUrl).toBe(
      "http://127.0.0.1:3000/api/v1",
    );
    expect(parseBaseUrl("http://[::1]:3000/api/v1").baseUrl).toBe(
      "http://[::1]:3000/api/v1",
    );
  });

  it.each([
    ["http://api.assymetrix.com/api/v1", "https"],
    ["http://localhost.evil.example/api/v1", "https"],
    ["ftp://api.assymetrix.com", "https"],
    ["not a url", "valid URL"],
    ["https://user:pass@api.assymetrix.com/api/v1", "user name"],
    ["https://api.assymetrix.com/api/v1?x=1", "query"],
  ])("refuses %s, so the key is never sent there", (raw, reason) => {
    const parsed = parseBaseUrl(raw);
    expect(parsed.baseUrl).toBeUndefined();
    expect(parsed.problem).toContain(reason);
  });
});

describe("logging", () => {
  it("redacts the configured key and anything shaped like a key", () => {
    expect(redact(`key=${TEST_KEY}`, [TEST_KEY])).toBe("key=[redacted]");
    expect(redact(`other asy_${"f".repeat(64)} here`, [])).toBe(
      "other [redacted] here",
    );
    // Text that only names the format (asy_...) is left alone.
    expect(redact("export ASSYMETRIX_API_KEY=asy_...", [])).toBe(
      "export ASSYMETRIX_API_KEY=asy_...",
    );
    // A configured key in some other format is redacted too, not only asy_ shapes.
    expect(redact("key=custom-Secret-9f8e7d", ["custom-Secret-9f8e7d"])).toBe(
      "key=[redacted]",
    );
  });

  it("writes only at or above the level, and never the key", () => {
    const lines: string[] = [];
    const log = createLogger("warn", [TEST_KEY], (l) => lines.push(l));
    log.info("quiet");
    log.warn(`loud ${TEST_KEY}`);
    expect(lines).toEqual(["[assymetrix-mcp] warn: loud [redacted]\n"]);
  });
});
