// The server over Streamable HTTP on http://localhost:8000/mcp. Stateless: no session, every
// request carries its own protocol version and capabilities, and any instance can answer it.
import { createMcpHandler } from '@modelcontextprotocol/server'
import { toNodeHandler } from '@modelcontextprotocol/node'
import { createServer } from 'node:http'
import { makeServer, openShop, type Shop } from './server.ts'
import { withWireLog } from './wire.ts'

export const PORT = Number(process.env.PORT ?? 8000)
export const MCP_URL = new URL(`http://localhost:${PORT}/mcp`)

// The whole HTTP face as one fetch function, so the tests can call it without a socket.
export function makeHttpApp(shop: Shop) {
  const mcp = createMcpHandler(() => makeServer(shop), { onerror: (e) => console.error('bikeshop:', e.message) })
  return {
    async fetch(request: Request): Promise<Response> {
      if (new URL(request.url).pathname === MCP_URL.pathname) return mcp.fetch(request)
      return new Response('Not found', { status: 404 })
    },
  }
}

if (import.meta.filename === process.argv[1]) {
  const app = makeHttpApp(openShop())
  const logged = process.env.WIRE_LOG ? withWireLog(app, process.env.WIRE_LOG) : app
  createServer(toNodeHandler(logged)).listen(PORT, 'localhost', () => console.error(`bikeshop: serving on ${MCP_URL.href}`))
}
