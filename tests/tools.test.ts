import { afterEach, expect, test } from 'vitest'
import { bookingsOn } from '../src/shop.ts'
import { accepts, connect, type AskPerson } from './connect.ts'

let close = async () => {}
afterEach(() => close())

async function open(askPerson?: AskPerson) {
  const c = await connect(undefined, askPerson)
  close = c.close
  return c
}
const text = (r: { content?: unknown }) => (r.content as { text: string }[]).map((b) => b.text).join('\n')

test('the tools are listed with their annotations', async () => {
  const { client } = await open()
  const { tools } = await client.listTools()
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]))
  expect(Object.keys(byName).sort()).toEqual(['availability_report', 'book_bike', 'check_availability', 'search_handbook'])
  expect(byName.check_availability.annotations?.readOnlyHint).toBe(true)
  expect(byName.book_bike.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false })
  expect(byName.check_availability.outputSchema).toBeDefined()
})

test('check_availability returns structured content: the free medium bikes on Saturday', async () => {
  const { client } = await open()
  const r = await client.callTool({ name: 'check_availability', arguments: { day: '2027-03-06', size: 'medium' } })
  expect(r.isError).toBeFalsy()
  expect(r.structuredContent).toEqual({
    day: '2027-03-06', size: 'medium',
    free: [{ bike_id: 'M-3', min_height_cm: 165, max_height_cm: 180 }, { bike_id: 'M-4', min_height_cm: 165, max_height_cm: 180 }],
  })
})

test('a closed day is an error result the model can read, not a protocol error', async () => {
  const { client } = await open()
  const r = await client.callTool({ name: 'check_availability', arguments: { day: '2027-03-01', size: 'medium' } })
  expect(r.isError).toBe(true)
  expect(text(r)).toBe('The shop is closed on 2027-03-01 (a Monday).')
  const outside = await client.callTool({ name: 'check_availability', arguments: { day: '2026-12-19', size: 'small' } })
  expect(text(outside)).toContain('only from 2027-03-01 to 2027-03-07')
})

test('a malformed day is refused by the input schema', async () => {
  const { client } = await open()
  const r = await client.callTool({ name: 'check_availability', arguments: { day: 'Saturday', size: 'medium' } })
  expect(r.isError).toBe(true)
  expect(text(r)).toMatch(/day/i)
})

test('book_bike books a free bike once, and refuses it the second time', async () => {
  const { client, shop } = await open(accepts())
  const args = { bike_id: 'M-3', day: '2027-03-06', name: 'Sam' }
  const first = await client.callTool({ name: 'book_bike', arguments: args })
  expect(first.structuredContent).toMatchObject({ bike_id: 'M-3', day: '2027-03-06', name: 'Sam' })
  expect(bookingsOn(shop.db, '2027-03-06').map((b) => b.name)).toContain('Sam')
  const second = await client.callTool({ name: 'book_bike', arguments: { ...args, name: 'Alex' } })
  expect(second.isError).toBe(true)
  expect(text(second)).toBe('M-3 is already booked on 2027-03-06. Call check_availability for the bikes still free.')
})

test('book_bike refuses a bike that does not exist', async () => {
  const { client } = await open()
  const r = await client.callTool({ name: 'book_bike', arguments: { bike_id: 'X-9', day: '2027-03-06', name: 'Sam' } })
  expect(r.isError).toBe(true)
  expect(text(r)).toContain('There is no bike X-9')
})
