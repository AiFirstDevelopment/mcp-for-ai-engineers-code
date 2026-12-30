// Keycloak from chapter 8 on: its passwords in .env, the two test users, and tokens for the runs.
//
//   node scripts/keycloak.ts env              add KEYCLOAK_ADMIN_PASSWORD, KEYCLOAK_TEST_USER,
//                                            KEYCLOAK_TEST_PASSWORD, KEYCLOAK_SAM_PASSWORD and
//                                            SHOP_CLIENT_SECRET to .env if they are missing
//   node scripts/keycloak.ts user             wait for Keycloak, create the test user and sam (or reset their
//                                            passwords), and write their deposits to services/deposits.json
//   node scripts/keycloak.ts token <resource> [scope] [user]
//                                            print an access token for the test user (or sam), issued for <resource>
//                                            (the runs' audience check; the bikeshop-test client, by password)
//   node scripts/keycloak.ts claims <resource> [scope] [user]
//                                            print that token's claims, not the token
//   node scripts/keycloak.ts exchange [user]  exchange a token for the shop as the shop does (src/deposits.ts),
//                                            and print the claims of both tokens, not the tokens
//
// The passwords and the secret are generated here and written only to .env, which git ignores; nothing prints them.
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { exchangeToken, SHOP_CLIENT_ID } from '../src/deposits.ts'
import { RECORDS, type Records } from '../services/deposits.ts'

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
  if (!env.KEYCLOAK_SAM_PASSWORD) missing.KEYCLOAK_SAM_PASSWORD = randomBytes(18).toString('base64url')
  if (!env.SHOP_CLIENT_SECRET) missing.SHOP_CLIENT_SECRET = randomBytes(32).toString('base64url')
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

async function createUser(username: string, lastName: string, password: string, auth: Record<string, string>): Promise<string> {
  const users = `${KEYCLOAK}/admin/realms/${REALM}/users`
  const find = async () => (await (await fetch(`${users}?exact=true&username=${username}`, { headers: auth })).json())[0]?.id as string | undefined
  const credentials = [{ type: 'password', value: password, temporary: false }]
  const id = await find()
  if (!id) {
    const user = { username, enabled: true, emailVerified: true, firstName: 'Test', lastName, email: `${username}@example.com`, credentials }
    const res = await fetch(users, { method: 'POST', headers: auth, body: JSON.stringify(user) })
    if (res.status !== 201) throw new Error(`creating the user failed: ${res.status} ${await res.text()}`)
    console.log(`Keycloak: user "${username}" created in realm ${REALM}; its password is in .env`)
    return (await find())!
  }
  const res = await fetch(`${users}/${id}/reset-password`, { method: 'PUT', headers: auth, body: JSON.stringify(credentials[0]) })
  if (res.status !== 204) throw new Error(`resetting the password failed: ${res.status}`)
  console.log(`Keycloak: user "${username}" is there; its password is the one in .env`)
  return id
}

// Both test users, then the deposits service's records: each user's deposits, by the user's ID (sub).
async function createUsers() {
  const env = readEnv()
  await waitForKeycloak()
  const auth = { authorization: `Bearer ${await adminToken(env)}`, 'content-type': 'application/json' }
  const rider = await createUser(env.KEYCLOAK_TEST_USER, 'Rider', env.KEYCLOAK_TEST_PASSWORD, auth)
  const sam = await createUser('sam', 'Sam', env.KEYCLOAK_SAM_PASSWORD, auth)
  const records: Records = {
    [rider]: [{ day: '2027-03-06', dollars: 120 }],
    [sam]: [{ day: '2027-03-03', dollars: 120 }, { day: '2027-03-07', dollars: 120 }],
  }
  writeFileSync(RECORDS, JSON.stringify(records, null, 2) + '\n')
}

async function token(resource: string, scope = 'bookings:read', user?: string): Promise<string> {
  const env = readEnv()
  const [username, password] = user === 'sam' ? ['sam', env.KEYCLOAK_SAM_PASSWORD] : [env.KEYCLOAK_TEST_USER, env.KEYCLOAK_TEST_PASSWORD]
  const res = await fetch(`${KEYCLOAK}/realms/${REALM}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'password', client_id: 'bikeshop-test', username, password, scope, resource }),
  })
  if (!res.ok) throw new Error(`token request failed: ${res.status} ${await res.text()}`)
  return (await res.json()).access_token
}

const claimsOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString())

const [command, ...args] = process.argv.slice(2)
if (command === 'env') ensureEnv()
else if (command === 'user') await createUsers()
else if (command === 'token') console.log(await token(args[0], args[1], args[2]))
else if (command === 'claims') {
  const { iss, aud, azp, scope, sub, exp } = claimsOf(await token(args[0], args[1], args[2]))
  console.log(JSON.stringify({ iss, aud, azp, scope, sub, exp }, null, 2))
} else if (command === 'exchange') {
  const before = await token(SHOP_CLIENT_ID, 'bookings:read', args[0])
  const after = await exchangeToken(before, readEnv().SHOP_CLIENT_SECRET)
  for (const [name, t] of [['the user\'s token, for the shop', before], ['the exchanged token, for the deposits service', after]]) {
    const { aud, azp, scope, sub } = claimsOf(t)
    console.log(`${name}:\n${JSON.stringify({ aud, azp, scope, sub }, null, 2)}`)
  }
} else {
  console.error('usage: node scripts/keycloak.ts env | user | token <resource> [scope] [user] | claims <resource> [scope] [user] | exchange [user]')
  process.exit(1)
}
