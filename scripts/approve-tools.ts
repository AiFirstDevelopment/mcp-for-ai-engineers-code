// Approve the tools the host's servers serve now: a pin of each in host/approved-tools.json (host/pins.ts).
// Run it after reading each tool's description and schema, and again after any change you accept.
//
//   node scripts/approve-tools.ts [--weather]
import { writeFileSync } from 'node:fs'
import { connectServers } from '../host/host.ts'
import { APPROVED, pinOf, type Pins } from '../host/pins.ts'

const servers = await connectServers({ weather: process.argv.includes('--weather') }, async () => ({ action: 'decline' }))
const pins: Pins = {}
for (const s of servers) {
  for (const t of (await s.client.listTools()).tools) {
    pins[`${s.name}/${t.name}`] = pinOf(t)
    console.log(`${s.name}/${t.name}: ${t.description}`)
  }
  await s.client.close()
}
writeFileSync(APPROVED, JSON.stringify(pins, null, 2) + '\n')
console.log(`host/approved-tools.json: ${Object.keys(pins).length} approved tools`)
