// Sign-in on the HTTP face, with tokens signed here by a key made for the test: the discovery
// documents, the 401 that points to them, the audience, issuer and expiry checks, the step-up
// for book_bike, and the form bound to the person who opened it. No Keycloak, no network.
import { Client, InsufficientScopeError, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import { jwtVerifier, READ, WRITE, type Auth } from '../src/auth.ts'
import { makeHttpApp, MCP_URL } from '../src/http.ts'
import { bookingsOn } from '../src/shop.ts'
import { accepts, memoryShop, type AskPerson } from './connect.ts'

const ISSUER = 'http://localhost:8080/realms/bikeshop'
let auth: Auth
let sign: (claims: Record<string, unknown>) => Promise<string>
let close = async () => {}
afterEach(() => close())

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }
  auth = {
    resource: MCP_URL,
    issuer: ISSUER,
    keys: createLocalJWKSet({ keys: [jwk] }),
    oauthMetadata: {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/protocol/openid-connect/auth`,
      token_endpoint: `${ISSUER}/protocol/openid-connect/token`,
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
    },
  }
  sign = (claims) => new SignJWT({ iss: ISSUER, aud: MCP_URL.href, sub: 'rider-1', azp: 'bikeshop-host', scope: READ, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuedAt().setExpirationTime(claims.exp as number ?? '5m').sign(privateKey)
})

const app = (shop = memoryShop()) => makeHttpApp(shop, auth)

async function connectWith(a: ReturnType<typeof app>, token: string, askPerson?: AskPerson) {
  const transport = new StreamableHTTPClientTransport(MCP_URL, {
    fetch: (url, init) => a.fetch(new Request(url, init)),
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  })
  const client = new Client({ name: 'test', version: '1.0.0' }, {
    capabilities: askPerson ? { elicitation: { form: {} } } : {},
    versionNegotiation: { mode: { pin: '2026-07-28' } },
  })
  if (askPerson) client.setRequestHandler('elicitation/create', async (r) => askPerson(r.params as never))
  await client.connect(transport)
  close = () => client.close()
  return client
}

const tokenFor = (claims: Record<string, unknown> = {}) => sign(claims)
const toolsList = (a: ReturnType<typeof app>, headers: Record<string, string>) => a.fetch(new Request(MCP_URL, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/list', ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1.0.0' },
    'io.modelcontextprotocol/clientCapabilities': {},
  } } }),
}))

test('the protected resource metadata names the server, Keycloak and only the read scope', async () => {
  const res = await app().fetch(new Request('http://localhost:8000/.well-known/oauth-protected-resource/mcp'))
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({ resource: MCP_URL.href, authorization_servers: [ISSUER], scopes_supported: [READ] })
})

test('a request with no token gets 401 and the address of that metadata', async () => {
  const res = await toolsList(app(), {})
  expect(res.status).toBe(401)
  expect(res.headers.get('www-authenticate')).toContain('resource_metadata="http://localhost:8000/.well-known/oauth-protected-resource/mcp"')
})

test('a token issued for another audience is refused', async () => {
  const res = await toolsList(app(), { authorization: `Bearer ${await tokenFor({ aud: 'http://localhost:9000/mcp' })}` })
  expect(res.status).toBe(401)
  expect(res.headers.get('www-authenticate')).toContain('invalid_token')
})

test('a token whose audience is only part of the server\'s URL is refused, and one that names the whole URL is accepted', async () => {
  for (const aud of ['/mcp', 'mcp', ['mcp', '/mcp']]) {
    const res = await toolsList(app(), { authorization: `Bearer ${await tokenFor({ aud })}` })
    expect(res.status, `aud ${JSON.stringify(aud)}`).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('Token was not issued for this resource')
  }
  for (const aud of [MCP_URL.href, ['account', MCP_URL.href]]) {
    expect((await toolsList(app(), { authorization: `Bearer ${await tokenFor({ aud })}` })).status, `aud ${JSON.stringify(aud)}`).toBe(200)
  }
})

test('a token from another issuer, an expired token and a token without the read scope are refused', async () => {
  const a = app()
  expect((await toolsList(a, { authorization: `Bearer ${await tokenFor({ iss: 'http://localhost:8080/realms/other' })}` })).status).toBe(401)
  expect((await toolsList(a, { authorization: `Bearer ${await tokenFor({ exp: Math.floor(Date.now() / 1000) - 60 })}` })).status).toBe(401)
  expect((await toolsList(a, { authorization: `Bearer ${await tokenFor({ scope: 'profile' })}` })).status).toBe(403)
})

test('the client ID is read from azp, as Keycloak writes it, or from client_id, as Cognito does', async () => {
  const clientOf = async (claims: Record<string, unknown>) => (await jwtVerifier(auth).verifyAccessToken(await tokenFor(claims))).clientId
  expect(await clientOf({})).toBe('bikeshop-host')
  expect(await clientOf({ azp: undefined, client_id: '1example23456789' })).toBe('1example23456789')
})

test('a token with the read scope lists the tools and checks availability', async () => {
  const client = await connectWith(app(), await tokenFor())
  const r = await client.callTool({ name: 'check_availability', arguments: { day: '2027-03-06', size: 'medium' } })
  expect((r.structuredContent as { free: unknown[] }).free).toHaveLength(2)
})

test('book_bike with only the read scope gets 403 insufficient_scope naming both scopes', async () => {
  const client = await connectWith(app(), await tokenFor(), accepts())
  const err = await client.callTool({ name: 'book_bike', arguments: { bike_id: 'M-3', day: '2027-03-06', name: 'Sam' } }).catch((e) => e)
  expect(err).toBeInstanceOf(InsufficientScopeError)
  expect((err as InsufficientScopeError).requiredScope).toBe(`${READ} ${WRITE}`)
})

test('with both scopes, book_bike asks the person and books', async () => {
  const client = await connectWith(app(), await tokenFor({ scope: `${READ} ${WRITE}` }), accepts())
  const r = await client.callTool({ name: 'book_bike', arguments: { bike_id: 'M-3', day: '2027-03-06', name: 'Sam' } })
  expect(r.isError).toBeFalsy()
  expect(r.structuredContent).toMatchObject({ bike_id: 'M-3', name: 'Sam', height_cm: 172 })
})

// The wire, by hand, with a token on each request.
async function rpc(a: ReturnType<typeof app>, token: string, params: Record<string, unknown>) {
  const res = await a.fetch(new Request(MCP_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28',
      'mcp-method': 'tools/call', 'mcp-name': 'book_bike', authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'book_bike', ...params, _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } },
    } } }),
  }))
  return res.json()
}

test('a form opened by one person cannot be finished with another person\'s token', async () => {
  const a = app()
  const both = `${READ} ${WRITE}`
  const args = { bike_id: 'M-3', day: '2027-03-06', name: 'Sam' }
  const answers = { booking: { action: 'accept', content: { height_cm: 172, accept_deposit: true } } }
  const first = await rpc(a, await tokenFor({ scope: both, sub: 'rider-1' }), { arguments: args })
  const requestState: string = first.result.requestState
  const other = await rpc(a, await tokenFor({ scope: both, sub: 'rider-2' }), { arguments: args, requestState, inputResponses: answers })
  expect(other.error.code).toBe(-32602)
  const own = await rpc(a, await tokenFor({ scope: both, sub: 'rider-1' }), { arguments: args, requestState, inputResponses: answers })
  expect(own.result.structuredContent).toMatchObject({ bike_id: 'M-3', name: 'Sam' })
})

test('least privilege: a read-only token books nothing, whatever the model was told', async () => {
  const shop = memoryShop()
  const client = await connectWith(app(shop), await tokenFor(), accepts())
  await expect(client.callTool({ name: 'book_bike', arguments: { bike_id: 'L-2', day: '2027-03-06', name: 'Mallory' } })).rejects.toBeInstanceOf(InsufficientScopeError)
  expect(bookingsOn(shop.db, '2027-03-06').filter((b) => b.name === 'Mallory')).toHaveLength(0)
})

test('no token passthrough: serving a signed-in client, the server sends the client\'s token nowhere', async () => {
  const token = await tokenFor({ scope: `${READ} ${WRITE}` })
  const a = app()
  const outbound = vi.spyOn(globalThis, 'fetch')
  try {
    const client = await connectWith(a, token, accepts())
    await client.callTool({ name: 'search_handbook', arguments: { query: 'refund' } })
    await client.callTool({ name: 'book_bike', arguments: { bike_id: 'M-3', day: '2027-03-06', name: 'Sam' } })
    expect(outbound.mock.calls.filter((c) => JSON.stringify(c).includes(token))).toEqual([])
  } finally {
    outbound.mockRestore()
  }
})
