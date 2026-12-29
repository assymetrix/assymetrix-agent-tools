import { BILLING_URL, GET_A_KEY_STEPS, dashboardUrl } from "./links.js";

export type ApiErrorKind =
  | "no_key" // no request sent
  | "config" // no request sent
  | "network"
  | "timeout"
  | "bad_response"
  | "http";

export interface ApiErrorInit {
  kind: ApiErrorKind;
  message: string;
  status?: number;
  /** The `code` field of the API's error body, e.g. TIER_QUOTA_EXCEEDED. */
  code?: string;
  body?: Record<string, unknown>;
  retryAfterSec?: number;
  requestId?: string;
  /** The API stopped a market search at its own time limit (see searchTimeout()). */
  searchTimeout?: boolean;
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly body: Record<string, unknown>;
  readonly retryAfterSec: number | undefined;
  readonly requestId: string | undefined;
  readonly searchTimeout: boolean;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = "ApiError";
    this.kind = init.kind;
    this.status = init.status;
    this.code = init.code;
    this.body = init.body ?? {};
    this.retryAfterSec = init.retryAfterSec;
    this.requestId = init.requestId;
    this.searchTimeout = init.searchTimeout ?? false;
  }
}

/** The start of the API's message when it stops a market search at its time limit. */
export const SEARCH_TIMEOUT_MESSAGE = "Market search timed out";

/**
 * A 503 from GET /sdk/markets with a search term whose body carries the API's
 * search-timeout message. Retrying the same search would only time out again,
 * so this one is final. Every other 503 keeps the normal retry rule.
 */
export function searchTimeout(
  err: ApiError,
  route: string,
  query: Record<string, unknown>,
): ApiError {
  const message = err.body.message;
  const isSearchTimeout =
    err.kind === "http" &&
    err.status === 503 &&
    route === "/sdk/markets" &&
    typeof query.search === "string" &&
    query.search.length > 0 &&
    typeof message === "string" &&
    message.startsWith(SEARCH_TIMEOUT_MESSAGE);
  if (!isSearchTimeout) return err;
  return new ApiError({
    kind: err.kind,
    message: err.message,
    status: err.status,
    code: err.code,
    body: err.body,
    retryAfterSec: err.retryAfterSec,
    requestId: err.requestId,
    searchTimeout: true,
  });
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

/** 422 bodies are {"status":422,"errors":{"field":"constraint text"}} */
function fieldErrors(body: Record<string, unknown>): string | undefined {
  const errors = body.errors;
  if (!errors || typeof errors !== "object") return undefined;
  const parts = Object.entries(errors as Record<string, unknown>)
    .map(
      ([field, text]) =>
        `${field}: ${typeof text === "string" ? text : JSON.stringify(text)}`,
    )
    .slice(0, 10);
  return parts.length > 0 ? parts.join("; ") : undefined;
}

export interface DescribeOptions {
  /** Extra sentence for a timeout, e.g. a hint to narrow the search. */
  timeoutHint?: string;
  timeoutMs?: number;
  /** Replaces the generic text for 403 TIER_CAPABILITY_MISSING, e.g. which plan includes the tool. */
  capabilityNote?: string;
  /** A 404 is passed on in the API's own words (e.g. no Market Graph for that day), not as "no market". */
  notFoundFromApi?: boolean;
}

/**
 * Turns an API failure into the text the model reads. It names the fix in
 * plain words and never includes the key or a raw response body.
 */
export function describeApiError(
  err: ApiError,
  options: DescribeOptions = {},
): string {
  const text = describe(err, options);
  return err.requestId ? `${text}\n(request id ${err.requestId})` : text;
}

function describe(err: ApiError, options: DescribeOptions): string {
  const body = err.body;
  switch (err.kind) {
    case "no_key":
      return `No Assymetrix API key is set, so no data was requested.\nTo get a free key:\n${GET_A_KEY_STEPS}`;
    case "config":
      return `This MCP server is not configured correctly, so no request was sent: ${err.message}`;
    case "timeout": {
      const seconds = options.timeoutMs
        ? ` within ${Math.round(options.timeoutMs / 1000)} seconds`
        : "";
      const hint = options.timeoutHint
        ? ` ${options.timeoutHint}`
        : " Try again in a minute.";
      return `The Assymetrix API did not answer${seconds}.${hint}`;
    }
    case "network":
      return "Could not reach the Assymetrix API (network error). Check the internet connection and try again.";
    case "bad_response":
      return "The Assymetrix API sent a reply this server could not read. Try again in a minute.";
    case "http":
      break;
  }

  const status = err.status ?? 0;
  const apiMessage = str(body.message);

  if (status === 401) {
    return `The Assymetrix API rejected the API key: it is missing, unknown, revoked or expired. Check ASSYMETRIX_API_KEY in this server's configuration.\nTo get a new key:\n${GET_A_KEY_STEPS}`;
  }
  if (status === 403) {
    switch (err.code) {
      case "TIER_SCOPE_MISSING": {
        const scope = Array.isArray(body.requiredScope)
          ? body.requiredScope.join(", ")
          : (str(body.requiredScope) ?? "a higher plan");
        return `The user's Assymetrix plan does not include this data (it needs ${scope}). Plans: ${dashboardUrl(body.upgradeUrl)}`;
      }
      case "TIER_CAPABILITY_MISSING":
        return `The user's Assymetrix plan does not include this feature${str(body.required) ? ` (${str(body.required)})` : ""}.${options.capabilityNote ? ` ${options.capabilityNote}` : ""} Plans: ${BILLING_URL}`;
      case "TIER_QUOTA_DENIED":
        return `The user's Assymetrix plan does not include API access. Plans: ${BILLING_URL}`;
      default:
        return `This API key is not allowed to read this data${apiMessage ? ` (${apiMessage})` : ""}. Create a key with read access on the API Keys page of the Assymetrix dashboard.`;
    }
  }
  if (status === 404) {
    if (options.notFoundFromApi && apiMessage)
      return `The Assymetrix API found nothing: ${apiMessage}`;
    return "No market matches that id. Use search_markets to find the market and pass its id.";
  }
  if (status === 422) {
    return `The Assymetrix API rejected the request parameters: ${fieldErrors(body) ?? apiMessage ?? "invalid input"}.`;
  }
  if (status === 400) {
    return `The Assymetrix API rejected the request: ${apiMessage ?? "bad request"}.`;
  }
  if (status === 429) {
    switch (err.code) {
      case "TIER_QUOTA_EXCEEDED": {
        const used = num(body.currentUsage);
        const limit = num(body.limit);
        const resetAt = num(body.resetAt);
        const usage =
          used !== undefined && limit !== undefined
            ? ` (${used} of ${limit})`
            : "";
        const reset =
          resetAt !== undefined
            ? ` It resets at ${new Date(resetAt * 1000).toISOString()}.`
            : "";
        return `The user's Assymetrix plan has used its request allowance for this period${usage}.${reset} Do not retry before then. More requests: ${BILLING_URL}`;
      }
      case "RATE_LIMIT_DENIED":
        return `The user's Assymetrix plan does not include API access at any request rate. Plans: ${BILLING_URL}`;
      case "RATE_LIMIT_EXCEEDED": {
        const limit = num(body.limit);
        return `The plan's request rate limit was hit${limit !== undefined ? ` (${limit} per second)` : ""} and waiting did not clear it, perhaps because other programs use the same account. Wait a few seconds, then make one call at a time.`;
      }
      default:
        return `Too many requests were sent from this machine in the last minute${err.retryAfterSec ? ` (retry after about ${err.retryAfterSec} seconds)` : ""}. Wait, then make one call at a time.`;
    }
  }
  if (err.searchTimeout && apiMessage) {
    return `The Assymetrix API stopped this search: ${apiMessage}`;
  }
  if (status >= 500) {
    return `The Assymetrix API had a server error (HTTP ${status}). Try again in a minute.`;
  }
  return `The Assymetrix API returned HTTP ${status}${apiMessage ? `: ${apiMessage}` : ""}.`;
}
