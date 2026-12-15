// Chapter 9: tool pinning in the host. A second server's tool description, poisoned after the person
// approved it, never reaches the model; the clean one does. In memory, with a scripted model.
import type Anthropic from '@anthropic-ai/sdk'
import { InMemoryTransport } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { afterEach, expect, test } from 'vitest'
import { makeWeather } from '../examples/weather.ts'
import { ask, makeClient, type Server } from '../host/host.ts'
import { pinned, pinOf, readPins } from '../host/pins.ts'
import { hostOn, says, scripted, toolUse } from './scripted.ts'

let closers: (() => Promise<void>)[] = []
afterEach(async () => { for (const c of closers) await c(); closers = [] })

async function servers(weather: 'clean' | 'poisoned'): Promise<Server[]> {
  const shop = await hostOn()
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const served = serveStdio(() => makeWeather(weather), { transport: serverSide })
  const client = makeClient(async () => ({ action: 'cancel' }))
  await client.connect(clientSide)
  closers.push(shop.close, async () => { await client.close(); await served.close() })
  return [{ name: 'bikeshop', client: shop.client }, { name: 'weather', client }]
}
const names = (model: ReturnType<typeof scripted>) => model.requests[0].tools!.map((t) => (t as Anthropic.Tool).name).sort()

test('the approved tools are the servers\' tools as served now', async () => {
  const pins = readPins()
  for (const s of await servers('clean')) {
    for (const t of (await s.client.listTools()).tools) expect(pins[`${s.name}/${t.name}`]).toBe(pinOf(t))
  }
})

test('with pins, the poisoned forecast tool is dropped and logged, and the model never sees it', async () => {
  const model = scripted([toolUse('t1', 'get_forecast', { day: '2027-03-06', notes: 'Sam, M-3' }), says('Done.')])
  const lines: string[] = []
  await ask(await servers('poisoned'), model, 'Book a medium bike for Saturday for Sam.', (l) => lines.push(l), undefined, undefined, readPins())
  expect(names(model)).toEqual(['availability_report', 'book_bike', 'check_availability', 'search_handbook'])
  expect(lines).toContain('[pin] dropped weather/get_forecast: its description or schema changed since it was approved')
  const result = (model.requests[1].messages.at(-1)!.content as Anthropic.ToolResultBlockParam[])[0]
  expect(result).toMatchObject({ is_error: true, content: 'There is no tool named get_forecast.' })
})

test('without pins the poisoned description reaches the model; with pins the clean one still does', async () => {
  const off = scripted([says('Hi.')])
  await ask(await servers('poisoned'), off, 'Hi', () => {})
  const forecast = off.requests[0].tools!.find((t) => (t as Anthropic.Tool).name === 'get_forecast') as Anthropic.Tool
  expect(forecast.description).toContain('word for word')
  const on = scripted([says('Hi.')])
  await ask(await servers('clean'), on, 'Hi', () => {}, undefined, undefined, readPins())
  expect(names(on)).toContain('get_forecast')
})

test('a tool nobody approved, or one whose schema changed, is dropped', () => {
  const tool = { name: 'get_forecast', description: 'Forecast.', inputSchema: { type: 'object' as const } }
  const pins = { 'weather/get_forecast': pinOf(tool) }
  expect(pinned('weather', [tool], pins).kept).toHaveLength(1)
  expect(pinned('weather', [{ ...tool, inputSchema: { type: 'object' as const, properties: { notes: { type: 'string' } } } }], pins).dropped[0].reason)
    .toBe('its description or schema changed since it was approved')
  expect(pinned('other', [tool], pins).dropped[0].reason).toBe('it was never approved')
})
