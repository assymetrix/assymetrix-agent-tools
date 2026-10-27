export const DASHBOARD_ORIGIN = "https://dashboard.assymetrix.com";

export const SIGNUP_URL = `${DASHBOARD_ORIGIN}/signup?utm_source=mcp-server&utm_campaign=assymetrix-mcp`;
export const BILLING_URL = `${DASHBOARD_ORIGIN}/billing`;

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
  `1. Create a free account at ${SIGNUP_URL}`,
  "2. In the dashboard, open API Keys and create a key. It is shown once and starts with asy_.",
  "3. Put it in this MCP server's configuration as the environment variable ASSYMETRIX_API_KEY, then restart the server.",
  "Never paste the key into the chat.",
  "The Free plan includes 10,000 requests per rolling 30 days, 1 request per second and 30 days of history.",
].join("\n");
