// Asking the person: book_bike's form through the SDK client, and its protected requestState on the wire.
import { afterEach, expect, test } from 'vitest'
import { makeHttpApp, MCP_URL } from '../src/http.ts'
import { bookingsOn } from '../src/shop.ts'
import { accepts, connect, memoryShop, type AskPerson } from './connect.ts'

let close = async () => {}
afterEach(() => close())

const ARGS = { bike_id: 'M-3', day: '2027-03-06', name: 'Sam' }
const text = (r: { content?: unknown }) => (r.content as { text?: string }[]).map((b) => b.text).join('\n')
const sams = (shop: ReturnType<typeof memoryShop>) => bookingsOn(shop.db, '2027-03-06').filter((b) => b.name === 'Sam').length

async function open(askPerson?: AskPerson) {
  const c = await connect(memoryShop(), askPerson)
  close = c.close
  return c
}

test('the form asks only what the call lacks; the SDK retries with the answers and the bike is booked', async () => {
  const forms: unknown[] = []
  const { client, shop } = await open((form) => (forms.push(form), { action: 'accept', content: { height_cm: 172, accept_deposit: true } }))
  const r = await client.callTool({ name: 'book_bike', arguments: ARGS })
  expect(r.isError).toBeFalsy()
  expect(r.structuredContent).toMatchObject({ bike_id: 'M-3', name: 'Sam', height_cm: 172 })
  expect(forms).toHaveLength(1)
  expect(forms[0]).toMatchObject({ mode: 'form', message: expect.stringContaining('Book M-3 (a medium bike) on 2027-03-06 for Sam?') })
  expect(Object.keys((forms[0] as { requestedSchema: { properties: object } }).requestedSchema.properties)).toEqual(['height_cm', 'accept_deposit'])
  expect(sams(shop)).toBe(1)
})

test.each(['decline', 'cancel'] as const)('a %s ends the call with an error result, asked once, nothing booked', async (action) => {
  let asked = 0
  const { client, shop } = await open(() => (asked++, { action }))
  const r = await client.callTool({ name: 'book_bike', arguments: ARGS })
  expect(r.isError).toBe(true)
  expect(text(r)).toBe(`The person chose ${action} on the booking form, so nothing was booked. Do not ask again unless they ask.`)
  expect(asked).toBe(1)
  expect(sams(shop)).toBe(0)
})

test('no agreement to the deposit, no booking', async () => {
  const { client, shop } = await open(() => ({ action: 'accept', content: { height_cm: 172, accept_deposit: false } }))
  const r = await client.callTool({ name: 'book_bike', arguments: ARGS })
  expect(text(r)).toBe('The person did not agree to the deposit, so nothing was booked.')
  expect(sams(shop)).toBe(0)
})

test('a rider the bike does not fit is told the size range', async () => {
  const { client, shop } = await open(accepts(190))
  const r = await client.callTool({ name: 'book_bike', arguments: ARGS })
  expect(text(r)).toContain('M-3 fits riders 165-180 cm, and the rider is 190 cm')
  expect(sams(shop)).toBe(0)
})

test('a client without the elicitation capability gets an error result, not -32021', async () => {
  const { client, shop } = await open()
  const r = await client.callTool({ name: 'book_bike', arguments: ARGS })
  expect(r.isError).toBe(true)
  expect(text(r)).toContain('did not declare the elicitation capability')
  expect(sams(shop)).toBe(0)
})

// The wire, by hand: what a client sends back is under the client's control.
const envelope = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1.0.0' },
  'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } },
}
async function rpc(app: ReturnType<typeof makeHttpApp>, method: string, params: Record<string, unknown>) {
  const res = await app.fetch(new Request(MCP_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28',
      'mcp-method': method, ...(params.name || params.uri ? { 'mcp-name': String(params.name ?? params.uri) } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: envelope } }),
  }))
  return res.json()
}
const ACCEPTED = { booking: { action: 'accept', content: { height_cm: 172, accept_deposit: true } } }

test('requestState is refused when tampered with, reused for other arguments, sent to another method, or replayed', async () => {
  const shop = memoryShop()
  const app = makeHttpApp(shop)
  const first = await rpc(app, 'tools/call', { name: 'book_bike', arguments: ARGS })
  expect(first.result).toMatchObject({ resultType: 'input_required', inputRequests: { booking: { method: 'elicitation/create' } } })
  const state: string = first.result.requestState

  // The payload can be read (signed, not encrypted), but changing it breaks the signature.
  const [v, body, mac] = state.split('.')
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString())
  expect(JSON.stringify(payload)).toContain('"args"')
  const forged = [v, Buffer.from(JSON.stringify({ ...payload, p: { ...payload.p, args: 'x' } })).toString('base64url'), mac].join('.')
  const tampered = await rpc(app, 'tools/call', { name: 'book_bike', arguments: ARGS, inputResponses: ACCEPTED, requestState: forged })
  expect(tampered.error.code).toBe(-32602)

  const otherArgs = await rpc(app, 'tools/call', { name: 'book_bike', arguments: { ...ARGS, name: 'Mallory' }, inputResponses: ACCEPTED, requestState: state })
  expect(otherArgs.result.content[0].text).toBe('This booking form was filled in for a different booking; nothing was booked.')

  const otherMethod = await rpc(app, 'resources/read', { uri: 'handbook://refunds', inputResponses: ACCEPTED, requestState: state })
  expect(otherMethod.error.code).toBe(-32602)

  const booked = await rpc(app, 'tools/call', { name: 'book_bike', arguments: ARGS, inputResponses: ACCEPTED, requestState: state })
  expect(booked.result.structuredContent).toMatchObject({ bike_id: 'M-3', name: 'Sam' })

  const replay = await rpc(app, 'tools/call', { name: 'book_bike', arguments: ARGS, inputResponses: ACCEPTED, requestState: state })
  expect(replay.result.content[0].text).toBe('This booking form was already used; nothing more was booked.')
  expect(sams(shop)).toBe(1)
})

test('a used requestState is refused by its nonce even when the bike is free again', async () => {
  const shop = memoryShop()
  const app = makeHttpApp(shop)
  const first = await rpc(app, 'tools/call', { name: 'book_bike', arguments: ARGS })
  const state = first.result.requestState
  await rpc(app, 'tools/call', { name: 'book_bike', arguments: ARGS, inputResponses: ACCEPTED, requestState: state })
  shop.db.prepare("DELETE FROM bookings WHERE name = 'Sam'").run()
  const replay = await rpc(app, 'tools/call', { name: 'book_bike', arguments: ARGS, inputResponses: ACCEPTED, requestState: state })
  expect(replay.result.content[0].text).toBe('This booking form was already used; nothing more was booked.')
  expect(sams(shop)).toBe(0)
})
