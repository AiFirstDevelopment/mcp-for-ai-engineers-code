// The wire log keeps everything the client and server say, hides credentials, and lets a cancel through.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { toNodeHandler } from '@modelcontextprotocol/node'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { makeHttpApp } from '../src/http.ts'
import { withWireLog } from '../src/wire.ts'
import { memoryShop } from './connect.ts'

let close = async () => {}
afterEach(() => close())

// A real socket on a free local port: a client closing its connection is what the log must pass on.
test('a cancelled call still stops the server through the wire log, and the log hides the token', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'wire-')), 'wire.jsonl')
  const app = withWireLog(makeHttpApp({ ...memoryShop(), reportDelayMs: 100 }), log)
  const server: Server = createServer(toNodeHandler(app))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`)
  const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: 'Bearer not-a-real-token' } } })
  const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  await client.connect(transport)
  close = async () => { await client.close(); server.closeAllConnections(); server.close() }
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const ac = new AbortController()
  const call = client.callTool(
    { name: 'availability_report', arguments: { from_day: '2027-03-01', to_day: '2027-03-07' } },
    { signal: ac.signal, onprogress: (p) => { if (p.progress === 2) ac.abort('stop') } },
  )
  await expect(call).rejects.toThrow()
  await new Promise((r) => setTimeout(r, 250))
  expect(logged.mock.calls.flat().join('\n')).toMatch(/availability_report cancelled after [23] of 7 days/)
  logged.mockRestore()
  const text = readFileSync(log, 'utf8')
  expect(text).toContain('"authorization":"Bearer [redacted]"')
  expect(text).not.toContain('not-a-real-token')
  expect(text).toContain('notifications/progress')
})

// What Claude Code does on Esc: it stops reading the response stream (cancels it) without aborting the request.
test('a client that cancels the response stream stops the tool call through the wire log', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'wire-')), 'wire.jsonl')
  const app = withWireLog(makeHttpApp({ ...memoryShop(), reportDelayMs: 100 }), log)
  const server: Server = createServer(toNodeHandler(app))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  close = async () => { server.closeAllConnections(); server.close() }
  const port = (server.address() as AddressInfo).port
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'availability_report' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
      name: 'availability_report', arguments: { from_day: '2027-03-01', to_day: '2027-03-07' },
      _meta: { progressToken: 'p', 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} },
    } }),
  })
  const reader = res.body!.getReader()
  let seen = ''
  while (!seen.includes('"progress":2')) seen += new TextDecoder().decode((await reader.read()).value)
  await reader.cancel()
  await new Promise((r) => setTimeout(r, 400))
  expect(logged.mock.calls.flat().join('\n')).toMatch(/availability_report cancelled after [23] of 7 days/)
  logged.mockRestore()
})
