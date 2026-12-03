import { test } from 'node:test'
import assert from 'node:assert/strict'
import { line, search, yesPrice } from './odds.mjs'

const rows = [
  { id: 'kalshi:A', question: 'Bitcoin above $100k on Dec 31?', pricing: { lastPrice: 0.42 }, volume: { volume24hUsd: 12_000 } },
  { id: 'kalshi:B', question: 'Bitcoin above $120k on Dec 31?', pricing: { lastPrice: 0.08 }, volume: { volume24hUsd: 90_000 } },
  { id: 'kalshi:C', question: 'No price yet', volume: { volume24hUsd: 1e6 } },
]
const fetcher = async (url, init) => {
  assert.match(url, /\/sdk\/markets\?platform=kalshi&status=active&search=bitcoin/)
  assert.equal(init.headers['x-api-key'], 'k')
  return { ok: true, json: async () => ({ data: rows }) }
}

test('reads the Yes price from lastPrice or the Yes outcome', () => {
  assert.equal(yesPrice({ outcomes: [{ label: 'No', price: 0.7 }, { label: 'Yes', price: 0.3 }] }), 0.3)
  assert.equal(yesPrice({}), null)
})
test('busiest priced market first', async () => {
  const found = await search('kalshi', 'bitcoin', 'k', 2, fetcher)
  assert.deepEqual(found.map((m) => m.id), ['kalshi:B', 'kalshi:A'])
  assert.match(line('kalshi', found[0]), /8%\s+\$90k 24h/)
  assert.match(line('limitless', null), /no active market/)
})
