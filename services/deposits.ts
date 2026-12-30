// The deposits service: a second service, on http://localhost:8001/deposits. It is a plain HTTP API, not
// an MCP server. It answers only an access token that Keycloak issued for this service (aud) with the
// scope deposits:read, and it returns the deposits of the user that the token names (sub).
//
//   npm run deposits
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { log } from '../src/log.ts'

export const ISSUER = process.env.ISSUER ?? 'http://localhost:8080/realms/bikeshop'
export const DEPOSITS_URL = 'http://localhost:8001/deposits'
export const SCOPE = 'deposits:read'

// Each user's deposits, by the user's ID at Keycloak. npm run keycloak:up writes the file for the test users.
export const RECORDS = new URL('./deposits.json', import.meta.url).pathname
export type Deposit = { day: string; dollars: number }
export type Records = Record<string, Deposit[]>
const readRecords = (): Records => (existsSync(RECORDS) ? JSON.parse(readFileSync(RECORDS, 'utf8')) : {})

const refuse = (status: number, error: string, reason: string) => {
  log('deposits.refused', reason, { status, error })
  return Response.json({ error, error_description: reason }, { status, headers: { 'www-authenticate': `Bearer error="${error}"` } })
}

// The whole service as one fetch function, so the tests can call it without a socket.
export async function serveDeposits(request: Request, keys: JWTVerifyGetKey, records = readRecords()): Promise<Response> {
  if (new URL(request.url).pathname !== '/deposits') return new Response('Not found', { status: 404 })
  const token = request.headers.get('authorization')?.replace(/^Bearer /i, '') ?? ''
  try {
    const { payload } = await jwtVerify(token, keys, { issuer: ISSUER, audience: DEPOSITS_URL })
    if (!String(payload.scope ?? '').split(' ').includes(SCOPE)) return refuse(403, 'insufficient_scope', `The token has no scope ${SCOPE}`)
    const { aud, azp, scope, sub } = payload
    log('deposits.read', 'read one user\'s deposits', { aud, azp, scope, sub })
    return Response.json({ deposits: records[String(sub)] ?? [] })
  } catch (e) {
    return refuse(401, 'invalid_token', (e as Error).message)
  }
}

if (import.meta.filename === process.argv[1]) {
  const keys = createRemoteJWKSet(new URL(`${ISSUER}/protocol/openid-connect/certs`))
  createServer(async (req, res) => {
    const reply = await serveDeposits(new Request(DEPOSITS_URL.replace('/deposits', req.url ?? '/'), { headers: { authorization: req.headers.authorization ?? '' } }), keys)
    res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(await reply.text())
  }).listen(8001, 'localhost', () => log('deposits.start', `serving on ${DEPOSITS_URL}`))
}
