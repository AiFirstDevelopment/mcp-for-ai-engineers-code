// Connect the SDK's client to the server in memory: no process, no network, the 2026-07-28 revision.
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { openDb, seed } from '../src/db.ts'
import { loadHandbook } from '../src/handbook.ts'
import { makeServer, type Shop } from '../src/server.ts'

export function memoryShop(): Shop {
  const db = openDb(':memory:')
  seed(db)
  return { db, handbook: loadHandbook(), reportDelayMs: 20 }
}

export async function connect(shop = memoryShop()) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const served = serveStdio(() => makeServer(shop), { transport: serverSide })
  const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  await client.connect(clientSide)
  return { client, shop, close: async () => { await client.close(); await served.close() } }
}
