// The bike shop's MCP server. One factory makes a server for each connection, on any transport.
import { McpServer } from '@modelcontextprotocol/server'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { loadHandbook, search, type Handbook } from './handbook.ts'
import { openDb } from './db.ts'

export type Shop = { db: DatabaseSync; handbook: Handbook }

export function openShop(): Shop {
  return { db: openDb(), handbook: loadHandbook() }
}

export function makeServer(shop: Shop): McpServer {
  const server = new McpServer(
    { name: 'bikeshop', version: '1.0.0' },
    { instructions: 'Tailwind Bike Rental: its staff handbook (hours, refunds, helmets, damage, deposits, holidays).' },
  )

  server.registerTool('search_handbook', {
    title: 'Search the staff handbook',
    description: 'Search the bike shop\'s staff handbook (hours, refunds, helmets, damage, deposits, holidays) and return the passages that best match the query. Use it for any question about the shop\'s rules.',
    inputSchema: z.object({ query: z.string().describe('Words to look for, such as "refund window"') }),
  }, async ({ query }) => {
    const hits = search(shop.handbook, query)
    if (hits.length === 0) return { content: [{ type: 'text', text: `Nothing in the handbook matches "${query}".` }] }
    return { content: hits.map((h) => ({ type: 'text' as const, text: `${h.file}.md, "${h.section}": ${h.text}` })) }
  })

  return server
}
