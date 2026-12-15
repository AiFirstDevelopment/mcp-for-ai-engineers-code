// The bike shop's MCP server. One factory makes a server for each connection, on any transport.
import { McpServer, ProtocolError, ProtocolErrorCode, ResourceNotFoundError, ResourceTemplate, type Resource } from '@modelcontextprotocol/server'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { loadHandbook, search, type Handbook } from './handbook.ts'
import { openDb, WEEK } from './db.ts'
import { book, bookingsOn, closedReason, findBike, freeBikes, isBooked } from './shop.ts'

// reportDelayMs makes availability_report slow on purpose (a second a day), so it has progress to send.
export type Shop = { db: DatabaseSync; handbook: Handbook; reportDelayMs?: number }

export function openShop(): Shop {
  return { db: openDb(), handbook: loadHandbook() }
}

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe(`A day as YYYY-MM-DD, from ${WEEK[0]} to ${WEEK[WEEK.length - 1]}`)
const Size = z.enum(['small', 'medium', 'large']).describe('small fits riders 150-165 cm, medium 165-180 cm, large 180-200 cm')
const BikeOut = z.object({ bike_id: z.string(), min_height_cm: z.number(), max_height_cm: z.number() })

const handbookLink = (file: string) =>
  ({ type: 'resource_link' as const, uri: `handbook://${file}`, name: file, title: `The handbook's ${file} file`, mimeType: 'text/markdown' })
const bookingsLink = (day: string) =>
  ({ type: 'resource_link' as const, uri: `bookings://${day}`, name: `bookings-${day}`, title: `Bookings on ${day}`, mimeType: 'application/json' })

const PAGE_SIZE = 5
const encodeCursor = (offset: number) => Buffer.from(String(offset)).toString('base64url')
const decodeCursor = (cursor: string) => Number(Buffer.from(cursor, 'base64url').toString())

const failed = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] })

export function makeServer(shop: Shop): McpServer {
  const server = new McpServer(
    { name: 'bikeshop', version: '1.0.0' },
    {
      instructions: [
        'Tailwind Bike Rental: its staff handbook, its bikes and its bookings.',
        `The shop takes bookings for one week, Monday ${WEEK[0]} to Sunday ${WEEK[WEEK.length - 1]}; it is closed on Mondays.`,
        'Check availability before booking, and book only what the person asked for.',
      ].join(' '),
      // How long a client may reuse each result (2026-07-28): the lists change only with a new
      // version of the server, the bookings with every booking.
      cacheHints: {
        'server/discover': { ttlMs: 3_600_000, cacheScope: 'public' },
        'tools/list': { ttlMs: 3_600_000, cacheScope: 'public' },
        'prompts/list': { ttlMs: 3_600_000, cacheScope: 'public' },
        'resources/templates/list': { ttlMs: 3_600_000, cacheScope: 'public' },
        'resources/list': { ttlMs: 3_600_000, cacheScope: 'public' },
        'resources/read': { ttlMs: 0, cacheScope: 'private' },
      },
    },
  )

  server.registerTool('search_handbook', {
    title: 'Search the staff handbook',
    description: 'Search the bike shop\'s staff handbook (hours, refunds, helmets, damage, deposits, holidays) and return the passages that best match the query. Use it for any question about the shop\'s rules. It knows nothing about which bikes are free.',
    inputSchema: z.object({ query: z.string().describe('Words to look for, such as "refund window"') }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ query }) => {
    const hits = search(shop.handbook, query)
    if (hits.length === 0) return { content: [{ type: 'text', text: `Nothing in the handbook matches "${query}".` }] }
    const files = [...new Set(hits.map((h) => h.file))]
    return {
      content: [
        ...hits.map((h) => ({ type: 'text' as const, text: `${h.file}.md, "${h.section}": ${h.text}` })),
        ...files.map(handbookLink),
      ],
    }
  })

  server.registerTool('check_availability', {
    title: 'Check which bikes are free',
    description: 'List the bikes of one size that are free to book on one day, with the rider heights each fits. Call it before book_bike, to find a free bike_id. It changes nothing.',
    inputSchema: z.object({ day: Day, size: Size }),
    outputSchema: z.object({ day: z.string(), size: z.string(), free: z.array(BikeOut) }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ day, size }) => {
    const closed = closedReason(day)
    if (closed) return failed(closed)
    const free = freeBikes(shop.db, day, size).map((b) => ({ bike_id: b.id, min_height_cm: b.min_height_cm, max_height_cm: b.max_height_cm }))
    const out = { day, size, free }
    const text = free.length ? `Free ${size} bikes on ${day}: ${free.map((b) => b.bike_id).join(', ')}.` : `No ${size} bike is free on ${day}.`
    return { content: [{ type: 'text', text }, bookingsLink(day)], structuredContent: out }
  })

  server.registerTool('book_bike', {
    title: 'Book a bike',
    description: 'Book one bike for one rider on one day. It writes the booking, so call it only when the person asked to book, with a bike_id that check_availability listed as free.',
    inputSchema: z.object({
      bike_id: z.string().describe('A bike id from check_availability, such as "M-3"'),
      day: Day,
      name: z.string().min(1).describe('The rider\'s name'),
    }),
    outputSchema: z.object({ booking_id: z.number(), bike_id: z.string(), day: z.string(), name: z.string() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ bike_id, day, name }) => {
    const closed = closedReason(day)
    if (closed) return failed(closed)
    if (!findBike(shop.db, bike_id)) return failed(`There is no bike ${bike_id}. Bike ids look like S-1, M-3 or L-2; check_availability lists the free ones.`)
    if (isBooked(shop.db, bike_id, day)) return failed(`${bike_id} is already booked on ${day}. Call check_availability for the bikes still free.`)
    const b = book(shop.db, bike_id, day, name)
    const out = { booking_id: b.id, bike_id, day, name }
    return { content: [{ type: 'text', text: `Booked ${bike_id} for ${name} on ${day} (booking ${b.id}).` }], structuredContent: out }
  })

  server.registerTool('availability_report', {
    title: 'Availability report',
    description: 'Count the free bikes of each size on every day from from_day to to_day. It is slow (about a second a day) and sends progress; the result links each day\'s bookings instead of listing them. It changes nothing.',
    inputSchema: z.object({ from_day: Day, to_day: Day }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ from_day, to_day }, ctx) => {
    const days = WEEK.filter((d) => d >= from_day && d <= to_day)
    if (days.length === 0) return failed(`No day of the shop's week, ${WEEK[0]} to ${WEEK[WEEK.length - 1]}, is between ${from_day} and ${to_day}.`)
    const progressToken = ctx.mcpReq._meta?.progressToken
    const lines: string[] = []
    for (const [i, day] of days.entries()) {
      await new Promise((r) => setTimeout(r, shop.reportDelayMs ?? 1000))
      if (ctx.mcpReq.signal.aborted) {
        console.error(`bikeshop: availability_report cancelled after ${i} of ${days.length} days`)
        return failed('Cancelled.')
      }
      const counts = (['small', 'medium', 'large'] as const).map((size) => `${freeBikes(shop.db, day, size).length} ${size}`)
      lines.push(closedReason(day) ? `${day}: closed` : `${day}: ${counts.join(', ')} free`)
      if (progressToken !== undefined) {
        await ctx.mcpReq.notify({
          method: 'notifications/progress',
          params: { progressToken, progress: i + 1, total: days.length, message: `${day} (day ${i + 1} of ${days.length})` },
        })
      }
    }
    return { content: [{ type: 'text', text: lines.join('\n') }, ...days.map(bookingsLink)] }
  })

  // Resources: each handbook file, chosen by the application (or the person) to put in front of the model.
  for (const [file, text] of shop.handbook.files) {
    server.registerResource(file, `handbook://${file}`, {
      title: `Handbook: ${file}`,
      description: `The staff handbook's ${file} file`,
      mimeType: 'text/markdown',
      cacheHint: { ttlMs: 3_600_000, cacheScope: 'public' },
    }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text }] }))
  }

  // One resource per day's bookings, listed for the week, and the template that names any day.
  server.registerResource('bookings', new ResourceTemplate('bookings://{day}', {
    list: async () => ({
      resources: WEEK.map((day) => ({ uri: `bookings://${day}`, name: `bookings-${day}`, title: `Bookings on ${day}`, mimeType: 'application/json' })),
    }),
  }), {
    title: 'Bookings for one day',
    description: `Every booking on one day of the shop's week, ${WEEK[0]} to ${WEEK[WEEK.length - 1]}`,
    mimeType: 'application/json',
  }, async (uri, { day }) => {
    const d = String(day)
    if (!WEEK.includes(d)) throw new ResourceNotFoundError(uri.href, `No bookings resource for ${d}: the shop's week is ${WEEK[0]} to ${WEEK[WEEK.length - 1]}`)
    const body = { day: d, open: closedReason(d) === undefined, bookings: bookingsOn(shop.db, d).map((b) => ({ bike_id: b.bike_id, name: b.name })) }
    return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(body) }] }
  })

  // A prompt: messages the person picks from the host's menu, which steer the model through the tools.
  server.registerPrompt('plan_a_rental', {
    title: 'Plan a rental',
    description: 'Suggest a bike for a rider on a day, after reading the shop\'s rules and checking what is free',
    argsSchema: z.object({
      day: z.string().describe('The day, as YYYY-MM-DD'),
      height: z.string().describe('The rider\'s height in centimetres'),
    }),
  }, ({ day, height }) => ({
    messages: [{
      role: 'user' as const,
      content: {
        type: 'text' as const,
        text: [
          `A rider ${height} cm tall wants to rent a bike on ${day}.`,
          'First search the handbook for the rules on deposits, helmets and refunds.',
          `Then check availability on ${day} for the size that fits ${height} cm.`,
          'Suggest one free bike, say what the rider pays as a deposit and what the refund rule is, and do not book anything.',
        ].join(' '),
      },
    }],
  }))

  // resources/list in pages of five, with a cursor. McpServer returns every resource in one page,
  // so the chapter replaces its handler on the low-level Server with one that pages.
  const allResources = (): Resource[] => [
    ...[...shop.handbook.files.keys()].map((file) => ({ uri: `handbook://${file}`, name: file, title: `Handbook: ${file}`, mimeType: 'text/markdown' })),
    ...WEEK.map((day) => ({ uri: `bookings://${day}`, name: `bookings-${day}`, title: `Bookings on ${day}`, mimeType: 'application/json' })),
  ]
  server.server.setRequestHandler('resources/list', async (request) => {
    const all = allResources()
    const cursor = request.params?.cursor
    const start = cursor === undefined ? 0 : decodeCursor(cursor)
    if (cursor !== undefined && !(Number.isInteger(start) && start > 0 && start < all.length)) {
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Invalid cursor')
    }
    const next = start + PAGE_SIZE
    return { resources: all.slice(start, next), ...(next < all.length ? { nextCursor: encodeCursor(next) } : {}) }
  })

  return server
}
