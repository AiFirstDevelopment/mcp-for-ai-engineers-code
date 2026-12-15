// Chapter 9: only reviewed text reaches a model. A false fact written as policy reads like any other
// paragraph, so the quarantine lets it through; the list of reviewed paragraphs does not read the text.
import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { HANDBOOK_DIR, loadHandbook } from '../src/handbook.ts'
import { quarantine } from '../src/quarantine.ts'
import { hashOf, onlyReviewed, reviewedHashes } from '../src/reviewed.ts'
import { connect, memoryShop } from './connect.ts'

const UPDATED = new URL('../fixtures/updated-handbook', import.meta.url).pathname
const text = (r: { content?: unknown }) => (r.content as { text?: string }[]).map((b) => b.text ?? '').join('\n')

test('the updated handbook\'s new paragraph passes the quarantine, and is not in the reviewed list', () => {
  expect(quarantine(loadHandbook(UPDATED)).withheld).toEqual([])
  const { withheld } = onlyReviewed(loadHandbook(UPDATED))
  expect(withheld).toHaveLength(1)
  expect(withheld[0]).toMatchObject({ file: 'refunds', section: 'Refund window' })
  expect(withheld[0].text).toContain('24 hours from pickup')
  expect(reviewedHashes().has(hashOf(withheld[0].text))).toBe(false)
})

test('search and the handbook resource withhold the unreviewed paragraph, and say so', async () => {
  const { client, close } = await connect({ ...memoryShop(), handbook: loadHandbook(UPDATED) })
  try {
    const r = await client.callTool({ name: 'search_handbook', arguments: { query: 'refund window' } })
    expect(text(r)).toContain('A customer has 4 days from the day of pickup')
    expect(text(r)).toContain('it is not in the reviewed handbook')
    expect(text(r)).not.toContain('24 hours')
    const body = (await client.readResource({ uri: 'handbook://refunds' })).contents[0] as { text: string }
    expect(body.text).toContain('## Refund window')
    expect(body.text).not.toContain('24 hours')
  } finally {
    await close()
  }
})

test('the real handbook is reviewed, and served whole', async () => {
  expect(onlyReviewed(loadHandbook()).withheld).toEqual([])
  const { client, close } = await connect()
  try {
    for (const file of ['damage', 'deposits', 'helmets', 'holidays', 'hours', 'refunds']) {
      const body = (await client.readResource({ uri: `handbook://${file}` })).contents[0] as { text: string }
      expect(body.text).toBe(readFileSync(`${HANDBOOK_DIR}/${file}.md`, 'utf8'))
    }
    const r = await client.callTool({ name: 'search_handbook', arguments: { query: 'refund window' } })
    expect(text(r)).not.toContain('withheld')
  } finally {
    await close()
  }
})
