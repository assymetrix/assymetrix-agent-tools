import { LOG_LEVELS, type LogLevel } from "./log.js";

export const DEFAULT_BASE_URL = "https://api.assymetrix.com/api/v1";
export const DEFAULT_TIMEOUT_MS = 15_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 60_000;

export interface Config {
  /** Undefined when ASSYMETRIX_API_KEY is unset or blank. */
  apiKey: string | undefined;
  /** Base URL without a trailing slash; undefined when the override is unusable. */
  baseUrl: string | undefined;
  /** Why the base URL override was refused. Set only when baseUrl is undefined. */
  baseUrlProblem: string | undefined;
  /** Per-request timeout. */
  timeoutMs: number;
  logLevel: LogLevel;
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const key = env.ASSYMETRIX_API_KEY?.trim();
  const base = parseBaseUrl(env.ASSYMETRIX_API_BASE_URL);
  return {
    apiKey: key ? key : undefined,
    baseUrl: base.baseUrl,
    baseUrlProblem: base.problem,
    timeoutMs: parseTimeout(env.ASSYMETRIX_TIMEOUT_MS),
    logLevel: parseLogLevel(env.ASSYMETRIX_LOG_LEVEL),
  };
}

/**
 * The key is only ever sent to https, or to plain http on this machine (for
 * a local API in tests). Anything else is refused outright rather than
 * warned about, so a typo cannot send the key over the network in clear text.
 */
export function parseBaseUrl(raw: string | undefined): {
  baseUrl: string | undefined;
  problem: string | undefined;
} {
  const value = raw?.trim() || DEFAULT_BASE_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return {
      baseUrl: undefined,
      problem: "ASSYMETRIX_API_BASE_URL is not a valid URL.",
    };
  }
  const isLocalHttp =
    url.protocol === "http:" && LOCAL_HOSTNAMES.has(url.hostname);
  if (url.protocol !== "https:" && !isLocalHttp) {
    return {
      baseUrl: undefined,
      problem:
        "ASSYMETRIX_API_BASE_URL must use https (plain http is allowed only for localhost).",
    };
  }
  if (url.username || url.password || url.search || url.hash) {
    return {
      baseUrl: undefined,
      problem:
        "ASSYMETRIX_API_BASE_URL must not contain a user name, password, query or fragment.",
    };
  }
  return { baseUrl: url.toString().replace(/\/+$/, ""), problem: undefined };
}

function parseTimeout(raw: string | undefined): number {
  const n = Number(raw);
  if (
    !raw ||
    !Number.isInteger(n) ||
    n < MIN_TIMEOUT_MS ||
    n > MAX_TIMEOUT_MS
  ) {
    return DEFAULT_TIMEOUT_MS;
  }
  return n;
}

function parseLogLevel(raw: string | undefined): LogLevel {
  const value = raw?.trim().toLowerCase();
  return LOG_LEVELS.find((level) => level === value) ?? "warn";
}
