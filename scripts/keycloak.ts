// Keycloak for chapter 8: its passwords in .env, the test user, and tokens for the runs.
//
//   node scripts/keycloak.ts env              add KEYCLOAK_ADMIN_PASSWORD, KEYCLOAK_TEST_USER and
//                                            KEYCLOAK_TEST_PASSWORD to .env if they are missing
//   node scripts/keycloak.ts user             wait for Keycloak, then create the test user (or reset its password)
//   node scripts/keycloak.ts token <resource> [scope]
//                                            print an access token for the test user, issued for <resource>
//                                            (the runs' audience check; the bikeshop-test client, by password)
//   node scripts/keycloak.ts claims <resource> [scope]
//                                            print that token's claims, not the token
//
// The passwords are generated here and written only to .env, which git ignores; nothing prints them.
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

const KEYCLOAK = 'http://localhost:8080'
const REALM = 'bikeshop'
const ENV = new URL('../.env', import.meta.url).pathname

function readEnv(): Record<string, string> {
  if (!existsSync(ENV)) return {}
  return Object.fromEntries(readFileSync(ENV, 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
}

function ensureEnv() {
  const env = readEnv()
  const missing: Record<string, string> = {}
  if (!env.KEYCLOAK_ADMIN_PASSWORD) missing.KEYCLOAK_ADMIN_PASSWORD = randomBytes(18).toString('base64url')
  if (!env.KEYCLOAK_TEST_USER) missing.KEYCLOAK_TEST_USER = 'rider'
  if (!env.KEYCLOAK_TEST_PASSWORD) missing.KEYCLOAK_TEST_PASSWORD = randomBytes(18).toString('base64url')
  const lines = Object.entries(missing).map(([k, v]) => `${k}=${v}`)
  if (lines.length) {
    const before = existsSync(ENV) ? readFileSync(ENV, 'utf8') : ''
    appendFileSync(ENV, (before && !before.endsWith('\n') ? '\n' : '') + lines.join('\n') + '\n')
  }
  console.log(lines.length ? `.env: added ${Object.keys(missing).join(', ')}` : '.env: the Keycloak settings are there')
}

async function waitForKeycloak() {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${KEYCLOAK}/realms/${REALM}/.well-known/oauth-authorization-server`)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`Keycloak did not answer on ${KEYCLOAK} within two minutes`)
}

async function adminToken(env: Record<string, string>): Promise<string> {
  const res = await fetch(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', username: 'admin', password: env.KEYCLOAK_ADMIN_PASSWORD }),
  })
  if (!res.ok) throw new Error(`Keycloak admin sign-in failed: ${res.status}`)
  return (await res.json()).access_token
}

async function createUser() {
  const env = readEnv()
  await waitForKeycloak()
  const auth = { authorization: `Bearer ${await adminToken(env)}`, 'content-type': 'application/json' }
  const users = `${KEYCLOAK}/admin/realms/${REALM}/users`
  const found = await (await fetch(`${users}?exact=true&username=${env.KEYCLOAK_TEST_USER}`, { headers: auth })).json()
  const credentials = [{ type: 'password', value: env.KEYCLOAK_TEST_PASSWORD, temporary: false }]
  if (found.length === 0) {
    const user = { username: env.KEYCLOAK_TEST_USER, enabled: true, emailVerified: true, firstName: 'Test', lastName: 'Rider', email: 'rider@example.com', credentials }
    const res = await fetch(users, { method: 'POST', headers: auth, body: JSON.stringify(user) })
    if (res.status !== 201) throw new Error(`creating the user failed: ${res.status} ${await res.text()}`)
    console.log(`Keycloak: user "${env.KEYCLOAK_TEST_USER}" created in realm ${REALM}; its password is in .env`)
  } else {
    const res = await fetch(`${users}/${found[0].id}/reset-password`, { method: 'PUT', headers: auth, body: JSON.stringify(credentials[0]) })
    if (res.status !== 204) throw new Error(`resetting the password failed: ${res.status}`)
    console.log(`Keycloak: user "${env.KEYCLOAK_TEST_USER}" is there; its password is the one in .env`)
  }
}

async function token(resource: string, scope = 'bookings:read'): Promise<string> {
  const env = readEnv()
  const res = await fetch(`${KEYCLOAK}/realms/${REALM}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'password', client_id: 'bikeshop-test', username: env.KEYCLOAK_TEST_USER, password: env.KEYCLOAK_TEST_PASSWORD, scope, resource }),
  })
  if (!res.ok) throw new Error(`token request failed: ${res.status} ${await res.text()}`)
  return (await res.json()).access_token
}

const [command, ...args] = process.argv.slice(2)
if (command === 'env') ensureEnv()
else if (command === 'user') await createUser()
else if (command === 'token') console.log(await token(args[0], args[1]))
else if (command === 'claims') {
  const claims = JSON.parse(Buffer.from((await token(args[0], args[1])).split('.')[1], 'base64url').toString())
  const { iss, aud, azp, scope, sub, exp } = claims
  console.log(JSON.stringify({ iss, aud, azp, scope, sub, exp }, null, 2))
} else {
  console.error('usage: node scripts/keycloak.ts env | user | token <resource> [scope] | claims <resource> [scope]')
  process.exit(1)
}
