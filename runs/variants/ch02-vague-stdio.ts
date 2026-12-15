// Chapter 2's experiment: the same server with vague tool descriptions, to see which tool the model picks.
// Run only for runs/ch02-vague-*.txt; src/server.ts keeps the real descriptions.
// VAGUE=1 is the first try (runs/ch02-vague-1.txt), VAGUE=2 the second (runs/ch02-vague-2.txt).
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { makeServer, openShop } from '../../src/server.ts'

const TRIES: Record<string, Record<string, string>> = {
  1: { search_handbook: 'Looks up information about the shop.', check_availability: 'Gets bikes.' },
  2: { search_handbook: 'Search the shop\'s data: bikes, bookings and rules.', check_availability: 'Gets bikes.' },
}
const VAGUE = TRIES[process.env.VAGUE ?? '1']

const shop = openShop()
serveStdio(() => {
  const server = makeServer(shop)
  const tools = (server as unknown as { _registeredTools: Record<string, { update(u: { description: string }): void }> })._registeredTools
  for (const [name, description] of Object.entries(VAGUE)) tools[name].update({ description })
  return server
})
