// Approve the tools the host's servers serve now: a pin of each in host/approved-tools.json (host/pins.ts).
// Run it after reading each tool's description and schema, and again after any change you accept.
//
//   node scripts/approve-tools.ts [--weather] [--url http://localhost:8000/mcp]
//                          (--url: the bike shop's tools as served over HTTP, my_deposits among them, with sign-in)
import { writeFileSync } from 'node:fs'
import { connectServers, makeClient } from '../host/host.ts'
import { connectSignedIn, HostSignIn } from '../host/oauth.ts'
import { APPROVED, pinOf, readPins, type Pins } from '../host/pins.ts'

const decline = async () => ({ action: 'decline' as const })
const at = process.argv.indexOf('--url')
const servers = await connectServers({ bikeshop: at < 0, weather: process.argv.includes('--weather') }, decline)
if (at > 0) {
  const client = makeClient(decline)
  await connectSignedIn(client, new URL(process.argv[at + 1]), new HostSignIn())
  servers.unshift({ name: 'bikeshop', client })
}
// The pin of a tool that is not served here stays: my_deposits is served only over HTTP.
const pins: Pins = readPins()
for (const s of servers) {
  for (const t of (await s.client.listTools()).tools) {
    pins[`${s.name}/${t.name}`] = pinOf(t)
    console.log(`${s.name}/${t.name}: ${t.description}`)
  }
  await s.client.close()
}
writeFileSync(APPROVED, JSON.stringify(pins, null, 2) + '\n')
console.log(`host/approved-tools.json: ${Object.keys(pins).length} approved tools`)
