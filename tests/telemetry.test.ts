// Chapter 10: what the server tells its operator. Logs are JSON lines on stderr; spans come from the
// SDK's OpenTelemetry instrumentation once an SDK is registered, and continue the client's trace.
import { propagation, trace } from '@opentelemetry/api'
import { W3CTraceContextPropagator } from '@opentelemetry/core'
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { accepts, connect } from './connect.ts'

const exporter = new InMemorySpanExporter()
let close = async () => {}
afterEach(() => close())

beforeAll(() => {
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }))
  propagation.setGlobalPropagator(new W3CTraceContextPropagator())
})
afterAll(() => {
  trace.disable()
  propagation.disable()
})

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736'

test('every request the server serves is a span, child of the trace the client sent in _meta', async () => {
  exporter.reset()
  const { client, close: c } = await connect()
  close = c
  await client.callTool({
    name: 'check_availability',
    arguments: { day: '2027-03-06', size: 'medium' },
    _meta: { traceparent: `00-${TRACE_ID}-00f067aa0ba902b7-01` },
  })
  const span = exporter.getFinishedSpans().find((s) => s.attributes['gen_ai.tool.name'] === 'check_availability')
  expect(span).toBeDefined()
  expect(span!.attributes['mcp.method.name']).toBe('tools/call')
  expect(span!.spanContext().traceId).toBe(TRACE_ID)
  expect(span!.parentSpanContext?.spanId).toBe('00f067aa0ba902b7')
})

test('a tool that returns an error result is a span with an error status', async () => {
  exporter.reset()
  const { client, close: c } = await connect()
  close = c
  await client.callTool({ name: 'check_availability', arguments: { day: '2027-03-01', size: 'medium' } })
  const span = exporter.getFinishedSpans().find((s) => s.attributes['gen_ai.tool.name'] === 'check_availability')
  expect(span?.status.code).toBe(2)
})

test('the log is JSON lines on stderr: a booking is logged by its id, never the rider\'s name', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const { client, close: c } = await connect(undefined, accepts())
    close = c
    await client.callTool({ name: 'book_bike', arguments: { bike_id: 'M-3', day: '2027-03-06', name: 'Sam' } })
    await client.callTool({ name: 'book_bike', arguments: { bike_id: 'M-3', day: '2027-03-06', name: 'Kim' } })
    const lines = logged.mock.calls.map((c) => JSON.parse(String(c[0])))
    expect(lines.find((l) => l.event === 'booking.made')).toMatchObject({ level: 'info', bike_id: 'M-3', day: '2027-03-06', booking_id: 11 })
    expect(lines.find((l) => l.event === 'booking.refused')).toMatchObject({ msg: expect.stringContaining('already booked') })
    expect(JSON.stringify(lines)).not.toMatch(/Sam|Kim/)
  } finally {
    logged.mockRestore()
  }
})
