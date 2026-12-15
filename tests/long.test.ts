// Long calls and long lists: progress, cancellation, and resources/list in pages.
import { ProtocolError } from '@modelcontextprotocol/client'
import { afterEach, expect, test, vi } from 'vitest'
import { connect, memoryShop } from './connect.ts'

let close = async () => {}
afterEach(() => close())

async function open(shop = memoryShop()) {
  const c = await connect(shop)
  close = c.close
  return c
}

test('availability_report sends a progress notification a day, then links each day', async () => {
  const { client } = await open()
  const progress: { progress: number; total?: number; message?: string }[] = []
  const r = await client.callTool(
    { name: 'availability_report', arguments: { from_day: '2027-03-04', to_day: '2027-03-07' } },
    { onprogress: (p) => progress.push(p) },
  )
  expect(progress.map((p) => p.progress)).toEqual([1, 2, 3, 4])
  expect(progress[3]).toMatchObject({ total: 4, message: '2027-03-07 (day 4 of 4)' })
  const blocks = r.content as { type: string; text?: string; uri?: string }[]
  expect(blocks[0].text).toContain('2027-03-06: 3 small, 2 medium, 3 large free')
  expect(blocks.filter((b) => b.type === 'resource_link').map((b) => b.uri)).toEqual([
    'bookings://2027-03-04', 'bookings://2027-03-05', 'bookings://2027-03-06', 'bookings://2027-03-07',
  ])
})

test('cancelling availability_report stops it on the server', async () => {
  const shop = { ...memoryShop(), reportDelayMs: 100 }
  const { client } = await open(shop)
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const ac = new AbortController()
  const call = client.callTool(
    { name: 'availability_report', arguments: { from_day: '2027-03-01', to_day: '2027-03-07' } },
    { signal: ac.signal, onprogress: (p) => { if (p.progress === 2) ac.abort('the person pressed Esc') } },
  )
  await expect(call).rejects.toThrow()
  await new Promise((r) => setTimeout(r, 250))
  expect(logged.mock.calls.flat().join('\n')).toMatch(/availability_report cancelled after [23] of 7 days/)
  logged.mockRestore()
})

test('resources/list comes in pages of five; the SDK client walks them all', async () => {
  const { client } = await open()
  const all = await client.listResources()
  expect(all.resources).toHaveLength(13)
  const pages: number[] = []
  let cursor: string | undefined
  do {
    const page = await client.request({ method: 'resources/list', params: cursor ? { cursor } : {} })
    pages.push(page.resources.length)
    cursor = page.nextCursor
  } while (cursor)
  expect(pages).toEqual([5, 5, 3])
})

test('a cursor the server did not issue is -32602', async () => {
  const { client } = await open()
  const err = await client.request({ method: 'resources/list', params: { cursor: 'bogus' } }).catch((e) => e)
  expect(err).toBeInstanceOf(ProtocolError)
  expect(err.code).toBe(-32602)
})

test('over HTTP, cancelling closes the response stream and the server stops', async () => {
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
  const { makeHttpApp, MCP_URL } = await import('../src/http.ts')
  const app = makeHttpApp({ ...memoryShop(), reportDelayMs: 100 })
  const transport = new StreamableHTTPClientTransport(MCP_URL, { fetch: (url, init) => app.fetch(new Request(url, init)) })
  const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  await client.connect(transport)
  close = () => client.close()
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const ac = new AbortController()
  const call = client.callTool(
    { name: 'availability_report', arguments: { from_day: '2027-03-01', to_day: '2027-03-07' } },
    { signal: ac.signal, onprogress: (p) => { if (p.progress === 2) ac.abort('the person pressed Esc') } },
  )
  await expect(call).rejects.toThrow()
  await new Promise((r) => setTimeout(r, 250))
  expect(logged.mock.calls.flat().join('\n')).toMatch(/availability_report cancelled after [23] of 7 days/)
  logged.mockRestore()
})
