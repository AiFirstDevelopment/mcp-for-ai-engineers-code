// Chapter 11: the shop calls a second service with an access token issued for that service. The test
// stands in for Keycloak's token endpoint, and records every request the shop sends; the deposits
// service is the real one, called in memory. No Keycloak, no network.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createLocalJWKSet, decodeJwt, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { beforeAll, expect, test } from 'vitest'
import { READ, WRITE, type Auth } from '../src/auth.ts'
import { depositsClient } from '../src/deposits.ts'
import { makeHttpApp, MCP_URL } from '../src/http.ts'
import { pinOf, readPins } from '../host/pins.ts'
import { DEPOSITS_URL, serveDeposits } from '../services/deposits.ts'
import { connect, memoryShop } from './connect.ts'

const ISSUER = 'http://localhost:8080/realms/bikeshop'
const SECRET = 'the-shop-client-secret'
const RECORDS = { 'rider-1': [{ day: '2027-03-06', dollars: 120 }], 'rider-2': [{ day: '2027-03-03', dollars: 120 }, { day: '2027-03-07', dollars: 120 }] }
let auth: Auth
let sign: (claims?: Record<string, unknown>) => Promise<string>

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }] })
  auth = {
    resource: MCP_URL, issuer: ISSUER, keys,
    oauthMetadata: { issuer: ISSUER, authorization_endpoint: `${ISSUER}/protocol/openid-connect/auth`, token_endpoint: `${ISSUER}/protocol/openid-connect/token`, response_types_supported: ['code'] },
  }
  sign = (claims) => new SignJWT({ iss: ISSUER, aud: MCP_URL.href, sub: 'rider-1', azp: 'bikeshop-host', scope: READ, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuedAt().setExpirationTime('5m').sign(privateKey)
})

type Sent = { url: string; params: Record<string, string>; all: string; authorization: string }

// The shop over HTTP with sign-in, and everything it sent to the token endpoint and to the deposits service.
function shopWith(keycloak: (params: Record<string, string>) => Promise<Response> = async (params) =>
  Response.json({ access_token: await sign({ aud: DEPOSITS_URL, azp: MCP_URL.href, scope: 'deposits:read', sub: decodeJwt(params.subject_token).sub }), token_type: 'Bearer', expires_in: 300 })) {
  const sent: Sent[] = []
  const send = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    const text = await request.clone().text()
    const params = Object.fromEntries(new URLSearchParams(text))
    sent.push({ url: request.url, params, all: [request.url, text, ...request.headers.values()].join('\n'), authorization: request.headers.get('authorization') ?? '' })
    return request.url === DEPOSITS_URL ? serveDeposits(request, auth.keys, RECORDS) : keycloak(params)
  }) as typeof fetch
  const app = makeHttpApp({ ...memoryShop(), deposits: depositsClient(SECRET, send) }, auth)
  return { app, sent, toDeposits: () => sent.filter((s) => s.url === DEPOSITS_URL), toKeycloak: () => sent.filter((s) => s.url !== DEPOSITS_URL) }
}

async function rpc(app: ReturnType<typeof makeHttpApp>, method: string, params: Record<string, unknown>, token?: string) {
  const res = await app.fetch(new Request(MCP_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28', 'mcp-method': method,
      ...(params.name ? { 'mcp-name': String(params.name) } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': {},
    } } }),
  }))
  return res.json()
}
const myDeposits = (app: ReturnType<typeof makeHttpApp>, token: string) => rpc(app, 'tools/call', { name: 'my_deposits', arguments: {} }, token)

test('each user sees only their own deposits', async () => {
  const { app } = shopWith()
  expect((await myDeposits(app, await sign({ sub: 'rider-1' }))).result.structuredContent).toEqual({ deposits: RECORDS['rider-1'] })
  expect((await myDeposits(app, await sign({ sub: 'rider-2' }))).result.structuredContent).toEqual({ deposits: RECORDS['rider-2'] })
})

test('the shop sends Keycloak the exchange request of RFC 8693, with its own client ID and secret', async () => {
  const { app, toKeycloak } = shopWith()
  const token = await sign()
  await myDeposits(app, token)
  expect(toKeycloak()).toHaveLength(1)
  expect(toKeycloak()[0]).toMatchObject({ url: `${ISSUER}/protocol/openid-connect/token`, params: {
    grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange', subject_token: token,
    subject_token_type: 'urn:ietf:params:oauth:token-type:access_token', audience: DEPOSITS_URL, scope: 'deposits:read',
    client_id: MCP_URL.href, client_secret: SECRET,
  } })
})

test('the deposits service receives a token issued for it, for the same user, and never the user\'s own', async () => {
  const { app, toDeposits } = shopWith()
  const token = await sign({ sub: 'rider-2' })
  await myDeposits(app, token)
  expect(toDeposits()).toHaveLength(1)
  expect(toDeposits()[0].all).not.toContain(token)
  expect(decodeJwt(toDeposits()[0].authorization.replace('Bearer ', ''))).toMatchObject({ aud: DEPOSITS_URL, scope: 'deposits:read', sub: 'rider-2' })
})

test('the deposits service refuses the user\'s own token, and a token without its scope', async () => {
  const get = (token: string) => serveDeposits(new Request(DEPOSITS_URL, { headers: { authorization: `Bearer ${token}` } }), auth.keys, RECORDS)
  expect((await get(await sign({ scope: `${READ} ${WRITE}` }))).status).toBe(401)
  expect((await get(await sign({ aud: DEPOSITS_URL }))).status).toBe(403)
  expect((await get(await sign({ aud: DEPOSITS_URL, scope: 'deposits:read' }))).status).toBe(200)
})

test('when Keycloak refuses, the tool returns an error with no token and no secret, and the deposits service gets no request', async () => {
  // This Keycloak repeats the whole request in its answer, so a tool that passed the answer on would leak.
  const { app, toDeposits } = shopWith(async (params) => Response.json({ error: 'access_denied', error_description: JSON.stringify(params) }, { status: 403 }))
  const token = await sign()
  const { result } = await myDeposits(app, token)
  expect(result.isError).toBe(true)
  expect(result.content[0].text).toBe('Keycloak refused the token exchange (403 access_denied); the deposits service got no request.')
  expect(JSON.stringify(result)).not.toContain(token)
  expect(JSON.stringify(result)).not.toContain(SECRET)
  expect(toDeposits()).toHaveLength(0)
})

test('when a service is down, the tool returns one fixed sentence', async () => {
  const { app } = shopWith(async () => { throw new TypeError(`fetch failed ${SECRET}`) })
  const { result } = await myDeposits(app, await sign())
  expect(result).toMatchObject({ isError: true, content: [{ type: 'text', text: 'The shop could not reach Keycloak or the deposits service.' }] })
})

test('my_deposits is served over HTTP with sign-in, with no arguments and an approved pin, and not over stdio', async () => {
  const { app } = shopWith()
  const signedIn = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  await signedIn.connect(new StreamableHTTPClientTransport(MCP_URL, {
    fetch: (url, init) => app.fetch(new Request(url, init)),
    requestInit: { headers: { authorization: `Bearer ${await sign()}` } },
  }))
  const tool = (await signedIn.listTools()).tools.find((t) => t.name === 'my_deposits')!
  await signedIn.close()
  expect(tool.inputSchema.properties).toEqual({})
  expect(readPins()['bikeshop/my_deposits']).toBe(pinOf(tool))
  const { client, close } = await connect()
  expect((await client.listTools()).tools.map((t) => t.name)).not.toContain('my_deposits')
  await close()
})
