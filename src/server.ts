// The bike shop's MCP server. One factory makes a server for each connection, on any transport.
import { McpServer } from '@modelcontextprotocol/server'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { loadHandbook, search, type Handbook } from './handbook.ts'
import { openDb, WEEK } from './db.ts'
import { book, closedReason, findBike, freeBikes, isBooked } from './shop.ts'

export type Shop = { db: DatabaseSync; handbook: Handbook }

export function openShop(): Shop {
  return { db: openDb(), handbook: loadHandbook() }
}

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe(`A day as YYYY-MM-DD, from ${WEEK[0]} to ${WEEK[WEEK.length - 1]}`)
const Size = z.enum(['small', 'medium', 'large']).describe('small fits riders 150-165 cm, medium 165-180 cm, large 180-200 cm')
const BikeOut = z.object({ bike_id: z.string(), min_height_cm: z.number(), max_height_cm: z.number() })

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
    return { content: hits.map((h) => ({ type: 'text' as const, text: `${h.file}.md, "${h.section}": ${h.text}` })) }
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
    return { content: [{ type: 'text', text }], structuredContent: out }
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

  return server
}
