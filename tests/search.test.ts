import { afterEach, expect, test } from 'vitest'
import { loadHandbook, search } from '../src/handbook.ts'
import { connect } from './connect.ts'

let close = async () => {}
afterEach(() => close())

test('the handbook has its six files', () => {
  expect([...loadHandbook().files.keys()]).toEqual(['damage', 'deposits', 'helmets', 'holidays', 'hours', 'refunds'])
})

test('BM25 puts the refund window first for a refund question', () => {
  const [first] = search(loadHandbook(), 'How many days do I have to return a bike for a refund?')
  expect(first).toMatchObject({ file: 'refunds', section: 'Refund window' })
})

test('the server speaks 2026-07-28 and lists search_handbook', async () => {
  const c = await connect()
  close = c.close
  expect(c.client.getNegotiatedProtocolVersion()).toBe('2026-07-28')
  const { tools } = await c.client.listTools()
  expect(tools.map((t) => t.name)).toContain('search_handbook')
})

test('search_handbook answers the refund question from refunds.md', async () => {
  const c = await connect()
  close = c.close
  const result = await c.client.callTool({ name: 'search_handbook', arguments: { query: 'refund rule' } })
  const text = (result.content as { type: string; text: string }[]).map((b) => b.text).join('\n')
  expect(text).toContain('refunds.md')
  expect(text).toContain('4 days from the day of pickup')
})

test('a query that matches nothing says so', async () => {
  const c = await connect()
  close = c.close
  const result = await c.client.callTool({ name: 'search_handbook', arguments: { query: 'xylophone' } })
  expect(result.content).toEqual([{ type: 'text', text: 'Nothing in the handbook matches "xylophone".' }])
})
