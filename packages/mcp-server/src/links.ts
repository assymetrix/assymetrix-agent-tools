export const DASHBOARD_ORIGIN = "https://dashboard.assymetrix.com";
export const SITE_ORIGIN = "https://www.assymetrix.com";

/** Keys are given through early access until self-serve sign-up opens (early 2027). */
export const SIGNUP_URL = `${SITE_ORIGIN}/api-key?utm_source=mcp-server&utm_campaign=assymetrix-mcp`;
export const BILLING_URL = `${SITE_ORIGIN}/plans?utm_source=mcp-server&utm_campaign=assymetrix-mcp`;

/** The API returns upgrade links as dashboard paths, e.g. "/billing". */
export function dashboardUrl(pathOrUrl: unknown): string {
  if (
    typeof pathOrUrl === "string" &&
    /^\/[A-Za-z0-9/_?=&.-]*$/.test(pathOrUrl)
  ) {
    return `${DASHBOARD_ORIGIN}${pathOrUrl}`;
  }
  return BILLING_URL;
}

export const GET_A_KEY_STEPS = [
  `1. Request a key at ${SIGNUP_URL} (Open Access is free).`,
  "2. The key starts with asy_ and is shown once: keep it somewhere safe.",
  "3. Put it in this MCP server's configuration as the environment variable ASSYMETRIX_API_KEY, then restart the server.",
  "Never paste the key into the chat.",
  "Open Access (free) includes 10,000 requests a month. Plans: " + BILLING_URL,
].join("\n");
