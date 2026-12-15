// The Streamable HTTP face, called in memory: the SDK's HTTP client transport with a fetch that
// goes straight to the app, and raw requests to see the wire.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, expect, test } from 'vitest'
import { makeHttpApp, MCP_URL } from '../src/http.ts'
import { memoryShop } from './connect.ts'

let close = async () => {}
afterEach(() => close())

const app = () => makeHttpApp(memoryShop())
const envelope = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1.0.0' },
  'io.modelcontextprotocol/clientCapabilities': {},
}

// One JSON-RPC request over raw HTTP, with the headers a 2026-07-28 client sends.
function post(a: ReturnType<typeof app>, method: string, params: object, headers: Record<string, string> = {}) {
  return a.fetch(new Request(MCP_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: envelope } }),
  }))
}

test('the SDK client speaks 2026-07-28 to the HTTP face and calls a tool', async () => {
  const a = app()
  const transport = new StreamableHTTPClientTransport(MCP_URL, { fetch: (url, init) => a.fetch(new Request(url, init)) })
  const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  await client.connect(transport)
  close = () => client.close()
  expect(client.getNegotiatedProtocolVersion()).toBe('2026-07-28')
  const r = await client.callTool({ name: 'check_availability', arguments: { day: '2027-03-06', size: 'medium' } })
  expect((r.structuredContent as { free: unknown[] }).free).toHaveLength(2)
})

test('no session: the response carries no Mcp-Session-Id, and GET has nothing to serve', async () => {
  const a = app()
  const res = await post(a, 'tools/list', {})
  expect(res.status).toBe(200)
  expect(res.headers.get('mcp-session-id')).toBeNull()
  expect((await a.fetch(new Request(MCP_URL, { method: 'GET', headers: { accept: 'text/event-stream' } }))).status).toBe(405)
})

test('lists carry their cache fields', async () => {
  const a = app()
  const tools = await (await post(a, 'tools/list', {})).json()
  expect(tools.result).toMatchObject({ resultType: 'complete', ttlMs: 3_600_000, cacheScope: 'public' })
  const refunds = await (await post(a, 'resources/read', { uri: 'handbook://refunds' }, { 'mcp-name': 'handbook://refunds' })).json()
  expect(refunds.result).toMatchObject({ ttlMs: 3_600_000, cacheScope: 'public' })
  const day = await (await post(a, 'resources/read', { uri: 'bookings://2027-03-06' }, { 'mcp-name': 'bookings://2027-03-06' })).json()
  expect(day.result).toMatchObject({ ttlMs: 0, cacheScope: 'private' })
})

test('an Mcp-Method header that disagrees with the body is HeaderMismatchError, -32020', async () => {
  const res = await post(app(), 'tools/list', {}, { 'mcp-method': 'prompts/list' })
  expect(res.status).toBe(400)
  expect((await res.json()).error.code).toBe(-32020)
})

test('a tools/call without its Mcp-Name header is refused, -32020', async () => {
  const res = await post(app(), 'tools/call', { name: 'search_handbook', arguments: { query: 'hours' } })
  expect(res.status).toBe(400)
  expect((await res.json()).error.code).toBe(-32020)
})

test('any other path is 404', async () => {
  expect((await app().fetch(new Request('http://localhost:8000/other'))).status).toBe(404)
})

test('a browser request from a page on another site is 403; a local page and a client with no Origin pass', async () => {
  const a = app()
  expect((await post(a, 'tools/list', {}, { origin: 'https://attacker.example' })).status).toBe(403)
  expect((await post(a, 'tools/list', {}, { origin: 'http://localhost:3000' })).status).toBe(200)
  expect((await post(a, 'tools/list', {})).status).toBe(200)
})

test('a 2025 request is refused with UnsupportedProtocolVersionError, -32022', async () => {
  const res = await app().fetch(new Request(MCP_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } } }),
  }))
  const body = await res.json()
  expect(body.error.code).toBe(-32022)
  expect(body.error.data.supported).toEqual(['2026-07-28'])
})
