// Connect the SDK's client to the server in memory: no process, no network, the 2026-07-28 revision.
import { Client, InMemoryTransport, type ElicitRequestFormParams, type ElicitResult } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { newStateKey } from '../src/booking-state.ts'
import { openDb, seed } from '../src/db.ts'
import { loadHandbook } from '../src/handbook.ts'
import { makeServer, type Shop } from '../src/server.ts'

export function memoryShop(): Shop {
  const db = openDb(':memory:')
  seed(db)
  return { db, handbook: loadHandbook(), stateKey: newStateKey(), reportDelayMs: 20 }
}

// With askPerson, the client declares the elicitation capability and answers forms with it.
export type AskPerson = (form: ElicitRequestFormParams) => ElicitResult | Promise<ElicitResult>
export const accepts = (height_cm = 172): AskPerson => () => ({ action: 'accept', content: { height_cm, accept_deposit: true } })

export async function connect(shop = memoryShop(), askPerson?: AskPerson) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const served = serveStdio(() => makeServer(shop), { transport: serverSide })
  const capabilities = askPerson ? { elicitation: { form: {} } } : {}
  const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities, versionNegotiation: { mode: { pin: '2026-07-28' } } })
  if (askPerson) client.setRequestHandler('elicitation/create', async (request) => askPerson(request.params as ElicitRequestFormParams))
  await client.connect(clientSide)
  return { client, shop, close: async () => { await client.close(); await served.close() } }
}
