// The shop with Amazon Cognito's configuration (aws/shop.env.example), in a process of its own. No AWS:
// a local stand-in for the user pool serves the issuer's metadata and signing key, and the tokens here
// have the shape that AWS documents, signed by a key made for the test.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { parseEnv } from 'node:util'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { parse } from 'yaml'
import { DB_PATH } from '../src/db.ts'

const root = new URL('..', import.meta.url).pathname
const example = parseEnv(readFileSync(`${root}aws/shop.env.example`, 'utf8')) as Record<string, string>
const { PUBLIC_URL, READ_SCOPE, WRITE_SCOPE } = example
const hadDb = existsSync(DB_PATH)
const asked: string[] = []
let pool: Server, shop: ChildProcess, base: string, issuer: string
let token: (claims?: Record<string, unknown>) => Promise<string>

const listening = (s: Server) => new Promise<number>((resolve) => s.listen(0, '127.0.0.1', () => resolve((s.address() as AddressInfo).port)))

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }
  // Only the fields that the shop reads, at the paths that AWS documents for a user pool.
  pool = createServer((req, res) => {
    asked.push(req.url!)
    const docs: Record<string, object> = {
      '/us-east-1_EXAMPLE/.well-known/openid-configuration': {
        issuer, jwks_uri: `${issuer}/.well-known/jwks.json`, response_types_supported: ['code'],
        authorization_endpoint: 'https://shop.auth.us-east-1.amazoncognito.com/oauth2/authorize',
        token_endpoint: 'https://shop.auth.us-east-1.amazoncognito.com/oauth2/token',
      },
      '/us-east-1_EXAMPLE/.well-known/jwks.json': { keys: [jwk] },
    }
    const doc = docs[req.url!]
    res.writeHead(doc ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(doc ?? {}))
  })
  issuer = `http://127.0.0.1:${await listening(pool)}/us-east-1_EXAMPLE`
  token = (claims = {}) => new SignJWT({
    iss: issuer, sub: 'rider-1', client_id: '1example23456789', aud: PUBLIC_URL, scope: READ_SCOPE,
    token_use: 'access', version: 2, username: 'rider', ...claims,
  }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuedAt().setExpirationTime('5m').sign(privateKey)

  const probe = createServer()
  const port = await listening(probe)
  await new Promise((r) => probe.close(r))
  base = `http://127.0.0.1:${port}`
  // The example's values, except the user pool, the port and the address, which are this machine's. The shop also has
  // Keycloak's client secret, as on a reader's machine after chapter 11.
  shop = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/http.ts'], {
    cwd: root, stdio: ['ignore', 'ignore', 'pipe'],
    env: { PATH: process.env.PATH, ...example, ISSUER: issuer, PORT: String(port), LISTEN: '127.0.0.1', SHOP_CLIENT_SECRET: 'unused' },
  })
  let stderr = ''
  await new Promise<void>((resolve, reject) => {
    shop.stderr!.on('data', (d) => { if ((stderr += d).includes('server.start')) resolve() })
    shop.on('exit', (code) => reject(new Error(`the shop stopped (${code}): ${stderr}`)))
  })
})

afterAll(() => {
  shop?.kill()
  pool?.close()
  if (!hadDb) rmSync(DB_PATH, { force: true })
})

function post(method: string, params: object, authorization?: string, headers: Record<string, string> = {}) {
  return fetch(`${base}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2026-07-28',
      'mcp-method': method, ...('name' in params ? { 'mcp-name': String(params.name) } : {}), ...(authorization ? { authorization } : {}), ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } },
    } } }),
  })
}
const search = { name: 'search_handbook', arguments: { query: 'refund' } }

test('the shop reads the user pool\'s metadata at openid-configuration', () => {
  expect(asked[0]).toBe('/us-east-1_EXAMPLE/.well-known/openid-configuration')
})

test('the 401 and the protected resource metadata name the public URL and the user pool', async () => {
  const res = await post('tools/list', {})
  expect(res.status).toBe(401)
  expect(res.headers.get('www-authenticate')).toContain('resource_metadata="https://shop.example.com/.well-known/oauth-protected-resource/mcp"')
  expect(res.headers.get('www-authenticate')).toContain(`scope="${READ_SCOPE}"`)
  const metadata = await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)
  expect(await metadata.json()).toMatchObject({ resource: PUBLIC_URL, authorization_servers: [issuer], scopes_supported: [READ_SCOPE] })
})

test('a token in Cognito\'s shape with the read scope calls a read tool', async () => {
  const res = await post('tools/call', search, `Bearer ${await token()}`)
  expect(res.status).toBe(200)
  expect((await res.json()).result.isError).toBeFalsy()
})

test('with only the read scope, book_bike gets 403 insufficient_scope naming the whole write scope', async () => {
  const res = await post('tools/call', { name: 'book_bike', arguments: { bike_id: 'M-3', day: '2027-03-06', name: 'Sam' } }, `Bearer ${await token()}`)
  expect(res.status).toBe(403)
  expect(res.headers.get('www-authenticate')).toContain('insufficient_scope')
  expect(res.headers.get('www-authenticate')).toContain(`${READ_SCOPE} ${WRITE_SCOPE}`)
})

test('a token for another URL, or with no audience, gets 401', async () => {
  for (const aud of ['https://other.example/mcp', 'http://localhost:8000/mcp', undefined]) {
    expect((await post('tools/call', search, `Bearer ${await token({ aud })}`)).status, `aud ${aud}`).toBe(401)
  }
})

test('another service\'s scope with the same last part gets 403', async () => {
  for (const scope of ['https://other.example/bookings:read', 'bookings:read']) {
    expect((await post('tools/call', search, `Bearer ${await token({ scope })}`)).status, scope).toBe(403)
  }
})

test('the tool list has no my_deposits, which needs Keycloak\'s token exchange', async () => {
  const { result } = await (await post('tools/list', {}, `Bearer ${await token()}`)).json()
  const names = result.tools.map((t: { name: string }) => t.name)
  expect(names).toContain('book_bike')
  expect(names).not.toContain('my_deposits')
})

test('a web page may call the shop only from the shop\'s own host', async () => {
  const authorization = `Bearer ${await token()}`
  expect((await post('tools/call', search, authorization, { origin: 'https://shop.example.com' })).status).toBe(200)
  for (const origin of ['http://localhost:3000', 'https://other.example']) {
    expect((await post('tools/call', search, authorization, { origin })).status, origin).toBe(403)
  }
})

// The template against AWS's published schemas (tests/fixtures/cloudformation/).
type Schema = { typeName: string; properties: Record<string, unknown>; required?: string[]; definitions?: Record<string, Schema> }
type Resource = { Type: string; DependsOn?: string; Properties: Record<string, unknown> }
const fixtures = `${root}tests/fixtures/cloudformation/`
const schemas = Object.fromEntries(readdirSync(fixtures).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(fixtures + f, 'utf8')) as Schema).map((s) => [s.typeName, s]))
const template = parse(readFileSync(`${root}aws/template.yaml`, 'utf8'), {
  customTags: [{ tag: '!Ref', resolve: (name: string) => ({ Ref: name }) }],
}) as { Parameters: object; Resources: Record<string, Resource> }

function problems(schema: Pick<Schema, 'properties' | 'required'>, properties: Record<string, unknown>) {
  return [
    ...Object.keys(properties).filter((name) => !(name in schema.properties)).map((name) => `AWS has no property ${name}`),
    ...(schema.required ?? []).filter((name) => !(name in properties)).map((name) => `${name} is required`),
  ]
}

test('every property in the template exists in AWS\'s schema, and every required property is there', () => {
  expect(Object.keys(template.Resources)).toHaveLength(4)
  for (const [name, { Type, Properties }] of Object.entries(template.Resources)) {
    expect(schemas[Type], Type).toBeDefined()
    expect(problems(schemas[Type], Properties), name).toEqual([])
  }
  const { Scopes } = template.Resources.ShopScopes.Properties as { Scopes: Record<string, unknown>[] }
  for (const scope of Scopes) expect(problems(schemas['AWS::Cognito::UserPoolResourceServer'].definitions!.ResourceServerScopeType, scope)).toEqual([])
})

test('the template and the shop\'s configuration agree on the URL and the scopes', () => {
  const { Identifier, Scopes } = template.Resources.ShopScopes.Properties as { Identifier: string; Scopes: { ScopeName: string }[] }
  expect(Identifier).toBe(PUBLIC_URL)
  const scopes = Scopes.map((s) => `${Identifier}/${s.ScopeName}`)
  expect(scopes).toEqual([READ_SCOPE, WRITE_SCOPE])
  for (const client of ['BookHost', 'ClaudeCode']) {
    expect(template.Resources[client]).toMatchObject({
      DependsOn: 'ShopScopes',
      Properties: { AllowedOAuthScopes: scopes, AllowedOAuthFlows: ['code'], AllowedOAuthFlowsUserPoolClient: true, GenerateSecret: false },
    })
  }
  expect(template.Resources.ClaudeCodeDocument.Properties.ClientId).toEqual({ Ref: 'ClaudeCode' })
})
