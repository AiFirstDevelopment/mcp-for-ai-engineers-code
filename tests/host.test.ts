// The host's loop with scripted model replies: no model call, the server in memory.
import type Anthropic from '@anthropic-ai/sdk'
import { afterEach, expect, test } from 'vitest'
import { ask } from '../host/host.ts'
import { bookingsOn } from '../src/shop.ts'
import { hostOn, says, scripted, toolUse } from './scripted.ts'

let close = async () => {}
afterEach(() => close())

test('the host hands the server\'s tools to the model', async () => {
  const { client, close: c } = await hostOn()
  close = c
  const model = scripted([says('Hello.')])
  await ask(client, model, 'Hi', () => {})
  const names = model.requests[0].tools?.map((t) => (t as Anthropic.Tool).name).sort()
  expect(names).toEqual(['availability_report', 'book_bike', 'check_availability', 'search_handbook'])
  expect((model.requests[0].tools?.[0] as Anthropic.Tool).input_schema.type).toBe('object')
})

test('the host runs each tool call, returns the result, and stops at the answer', async () => {
  const { client, shop, close: c } = await hostOn(undefined, async () => ({ action: 'accept', content: { height_cm: 172, accept_deposit: true } }))
  close = c
  const model = scripted([
    toolUse('t1', 'check_availability', { day: '2027-03-06', size: 'medium' }),
    toolUse('t2', 'book_bike', { bike_id: 'M-3', day: '2027-03-06', name: 'Sam' }),
    toolUse('t3', 'search_handbook', { query: 'refund' }),
    says('Booked M-3 for Sam. Refunds: 4 days.'),
  ])
  const lines: string[] = []
  const { answer, usage } = await ask(client, model, 'Book a medium bike for Saturday for Sam, and tell me the refund rule.', (l) => lines.push(l))
  expect(answer).toBe('Booked M-3 for Sam. Refunds: 4 days.')
  expect(usage).toEqual({ calls: 4, input: 400, output: 80 })
  expect(bookingsOn(shop.db, '2027-03-06').some((b) => b.bike_id === 'M-3' && b.name === 'Sam')).toBe(true)
  const second = model.requests[1].messages.at(-1)!.content as Anthropic.ToolResultBlockParam[]
  expect(second[0]).toMatchObject({ type: 'tool_result', tool_use_id: 't1', is_error: false })
  expect(JSON.parse(second[0].content as string).free[0].bike_id).toBe('M-3')
  expect(lines[0]).toBe('[tool call] check_availability {"day":"2027-03-06","size":"medium"}')
})

test('an error result reaches the model marked is_error', async () => {
  const { client, close: c } = await hostOn()
  close = c
  const model = scripted([toolUse('t1', 'check_availability', { day: '2027-03-01', size: 'small' }), says('Closed on Mondays.')])
  await ask(client, model, 'Monday?', () => {})
  const result = (model.requests[1].messages.at(-1)!.content as Anthropic.ToolResultBlockParam[])[0]
  expect(result).toMatchObject({ is_error: true, content: 'The shop is closed on 2027-03-01 (a Monday).' })
})

test('the host gives up after ten turns', async () => {
  const { client, close: c } = await hostOn()
  close = c
  const model = scripted(Array.from({ length: 10 }, (_, i) => toolUse(`t${i}`, 'search_handbook', { query: 'hours' })))
  await expect(ask(client, model, 'Loop', () => {})).rejects.toThrow('no answer after 10 turns')
})
