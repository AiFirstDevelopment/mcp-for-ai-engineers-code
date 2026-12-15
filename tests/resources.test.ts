import { ProtocolError } from '@modelcontextprotocol/client'
import { afterEach, expect, test } from 'vitest'
import { connect } from './connect.ts'

let close = async () => {}
afterEach(() => close())

async function open() {
  const c = await connect()
  close = c.close
  return c
}

test('resources/list has the six handbook files and the seven days of bookings', async () => {
  const { client } = await open()
  const { resources } = await client.listResources()
  const uris = resources.map((r) => r.uri)
  expect(uris).toContain('handbook://refunds')
  expect(uris.filter((u) => u.startsWith('handbook://'))).toHaveLength(6)
  expect(uris.filter((u) => u.startsWith('bookings://'))).toEqual([
    'bookings://2027-03-01', 'bookings://2027-03-02', 'bookings://2027-03-03', 'bookings://2027-03-04',
    'bookings://2027-03-05', 'bookings://2027-03-06', 'bookings://2027-03-07',
  ])
})

test('the bookings template names any day', async () => {
  const { client } = await open()
  const { resourceTemplates } = await client.listResourceTemplates()
  expect(resourceTemplates.map((t) => t.uriTemplate)).toEqual(['bookings://{day}'])
})

test('reading handbook://refunds gives the whole file', async () => {
  const { client } = await open()
  const { contents } = await client.readResource({ uri: 'handbook://refunds' })
  expect(contents[0]).toMatchObject({ uri: 'handbook://refunds', mimeType: 'text/markdown' })
  expect((contents[0] as { text: string }).text).toMatch(/^# Refunds/)
})

test('reading bookings://2027-03-06 gives that day\'s bookings', async () => {
  const { client } = await open()
  const { contents } = await client.readResource({ uri: 'bookings://2027-03-06' })
  const body = JSON.parse((contents[0] as { text: string }).text)
  expect(body).toEqual({
    day: '2027-03-06', open: true,
    bookings: [{ bike_id: 'L-1', name: 'Hana' }, { bike_id: 'M-1', name: 'Eli' }, { bike_id: 'M-2', name: 'Fay' }, { bike_id: 'S-3', name: 'Gus' }],
  })
})

test('a day outside the week is resource-not-found, -32602 with the uri', async () => {
  const { client } = await open()
  const err = await client.readResource({ uri: 'bookings://2027-04-01' }).catch((e) => e)
  expect(err).toBeInstanceOf(ProtocolError)
  expect(err.code).toBe(-32602)
  expect(err.data).toEqual({ uri: 'bookings://2027-04-01' })
})

test('tool results carry resource links', async () => {
  const { client } = await open()
  const search = await client.callTool({ name: 'search_handbook', arguments: { query: 'refund window' } })
  expect(search.content).toContainEqual(expect.objectContaining({ type: 'resource_link', uri: 'handbook://refunds' }))
  const free = await client.callTool({ name: 'check_availability', arguments: { day: '2027-03-06', size: 'medium' } })
  expect(free.content).toContainEqual(expect.objectContaining({ type: 'resource_link', uri: 'bookings://2027-03-06' }))
})

test('the plan_a_rental prompt asks for the handbook and availability, and no booking', async () => {
  const { client } = await open()
  const { prompts } = await client.listPrompts()
  expect(prompts.map((p) => p.name)).toEqual(['plan_a_rental'])
  const { messages } = await client.getPrompt({ name: 'plan_a_rental', arguments: { day: '2027-03-06', height: '172' } })
  const text = (messages[0].content as { text: string }).text
  expect(text).toContain('172 cm')
  expect(text).toContain('search the handbook')
  expect(text).toContain('check availability on 2027-03-06')
  expect(text).toContain('do not book anything')
})
