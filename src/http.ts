// The server over Streamable HTTP on http://localhost:8000/mcp. Stateless: no session, every
// request carries its own protocol version and capabilities, and any instance can answer it.
// AUTH=1 puts Keycloak sign-in in front of it (src/auth.ts).
import { createMcpHandler, localhostAllowedOrigins, originValidationResponse, type AuthInfo } from '@modelcontextprotocol/server'
import { toNodeHandler } from '@modelcontextprotocol/node'
import { createServer } from 'node:http'
import { keycloakAuth, withAuth, type Auth } from './auth.ts'
import { makeServer, openShop, type Shop } from './server.ts'
import { withWireLog } from './wire.ts'

export const PORT = Number(process.env.PORT ?? 8000)
export const MCP_URL = new URL(`http://localhost:${PORT}/mcp`)

// The whole HTTP face as one fetch function, so the tests can call it without a socket.
export function makeHttpApp(shop: Shop, auth?: Auth) {
  const mcp = createMcpHandler(() => makeServer({ ...shop, stepUp: !!auth }), { legacy: 'reject', onerror: (e) => console.error('bikeshop:', e.message) })
  const app = {
    async fetch(request: Request, options?: { authInfo?: AuthInfo }): Promise<Response> {
      if (new URL(request.url).pathname !== MCP_URL.pathname) return new Response('Not found', { status: 404 })
      // A browser's request from a page that is not on this machine gets 403 (DNS rebinding).
      return originValidationResponse(request, localhostAllowedOrigins()) ?? mcp.fetch(request, options)
    },
  }
  return auth ? withAuth(app, auth) : app
}

if (import.meta.filename === process.argv[1]) {
  const auth = process.env.AUTH ? await keycloakAuth(MCP_URL) : undefined
  const app = makeHttpApp(openShop(), auth)
  const logged = process.env.WIRE_LOG ? withWireLog(app, process.env.WIRE_LOG) : app
  createServer(toNodeHandler(logged)).listen(PORT, 'localhost', () =>
    console.error(`bikeshop: serving on ${MCP_URL.href}${auth ? `, sign-in through ${auth.issuer}` : ''}`))
}
