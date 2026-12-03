#!/usr/bin/env node
// Cross-venue odds: one question, priced on Polymarket, Kalshi and Limitless side by side.
// Read-only, no dependencies (Node 18+). Uses your own key:
//
//   export ASSYMETRIX_API_KEY=asy_...
//   node odds.mjs "bitcoin"              # the busiest matching market on each venue
//   node odds.mjs "Federal Reserve" 5    # the 5 busiest on each venue
//
// Three requests per run, paced to one a second for the Free plan. Not financial advice.

const API = process.env.ASSYMETRIX_API_BASE_URL ?? 'https://api.assymetrix.com/api/v1'
export const VENUES = ['polymarket', 'kalshi', 'limitless']
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The last traded Yes price (0 to 1), or the Yes outcome's price. */
export function yesPrice(m) {
  if (typeof m?.pricing?.lastPrice === 'number') return m.pricing.lastPrice
  const yes = (m?.outcomes ?? []).find((o) => String(o.label).toLowerCase() === 'yes')
  return typeof yes?.price === 'number' ? yes.price : null
}

/** One venue's active markets matching the text, busiest first. */
export async function search(venue, text, key, limit = 1, fetcher = fetch) {
  const qs = new URLSearchParams({ platform: venue, status: 'active', search: text, limit: '50', deduplicate: 'false' })
  const res = await fetcher(`${API}/sdk/markets?${qs}`, { headers: { 'x-api-key': key, accept: 'application/json' } })
  if (!res.ok) throw new Error(`${venue}: HTTP ${res.status}`)
  const body = await res.json()
  return (body.data ?? [])
    .map((m) => ({ id: m.id, question: m.question, price: yesPrice(m), volume24h: m.volume?.volume24hUsd ?? 0, endDate: m.endDate ?? null }))
    .filter((m) => m.price !== null)
    .sort((a, b) => b.volume24h - a.volume24h)
    .slice(0, limit)
}

export function line(venue, m) {
  if (!m) return `${venue.padEnd(11)} no active market among the markets the API returned`
  const vol = m.volume24h >= 1000 ? `$${Math.round(m.volume24h / 1000)}k 24h` : `$${Math.round(m.volume24h)} 24h`
  return `${venue.padEnd(11)} ${(m.price * 100).toFixed(0).padStart(3)}%  ${vol.padEnd(11)} ${m.question}`
}

async function main() {
  const [text, n = '1'] = process.argv.slice(2)
  const key = process.env.ASSYMETRIX_API_KEY
  if (!text) { console.error('Usage: node odds.mjs "<search text>" [markets per venue]'); process.exit(2) }
  if (!key) { console.error('Set ASSYMETRIX_API_KEY. A free key: https://dashboard.assymetrix.com/signup?utm_source=github&utm_campaign=examples'); process.exit(1) }
  console.log(`"${text}" across venues, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`)
  for (const [i, venue] of VENUES.entries()) {
    if (i) await sleep(1050)
    try {
      const found = await search(venue, text, key, Number(n) || 1)
      if (!found.length) console.log(line(venue, null))
      for (const m of found) console.log(line(venue, m))
    } catch (err) { console.log(`${venue.padEnd(11)} request failed: ${err.message}`) }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main()
