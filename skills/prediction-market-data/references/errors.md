# Errors and what to do

Read the HTTP status first, then the `code` field in the JSON body when there is one.

| Status | `code`                    | Meaning                                                               | What to do                                                                                            |
| ------ | ------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 401    | none                      | "Invalid or missing API key"                                          | Go back to SKILL.md step 2. Never print the key while checking.                                       |
| 403    | `TIER_SCOPE_MISSING`      | The plan does not include this kind of data                           | Tell the user. Paid plans: https://dashboard.assymetrix.com/billing                                   |
| 403    | `TIER_CAPABILITY_MISSING` | The plan does not include this endpoint (for example live trades)     | Same as above.                                                                                        |
| 403    | none                      | "Your API key does not have the required scope(s)"                    | The key itself is limited. The user can create a new key in **API Keys**.                             |
| 404    | none                      | Market or event not found                                             | Search again with `GET /sdk/markets?search=…` and use the returned `id`.                              |
| 422    | none                      | A parameter is invalid; `errors` names each field                     | Fix that field and retry once.                                                                        |
| 400    | none                      | The range has more than 500 candles                                   | Use a wider interval or a shorter range (see the interval table in SKILL.md).                         |
| 429    | `RATE_LIMIT_EXCEEDED`     | More than the per-second limit (1 per second on Free)                 | Wait `Retry-After` seconds (or `retryAfterMs`), then retry once. Slow down.                           |
| 429    | none                      | Too many requests from this machine                                   | Wait a minute, then retry once.                                                                       |
| 429    | `TIER_QUOTA_EXCEEDED`     | The monthly allowance is used up                                      | **Do not retry.** Tell the user it resets at `resetAt` (Unix seconds), or that a paid plan raises it. |
| 429    | `RATE_LIMIT_DENIED`       | The plan has no API access                                            | Do not retry. Tell the user.                                                                          |
| 503    | none                      | "Market search timed out …": the search term matched too much          | Do not retry the same search; use a more specific term, or add a platform.                           |
| 5xx    | none                      | Server problem                                                        | Wait a few seconds and retry at most twice, then tell the user.                                       |
