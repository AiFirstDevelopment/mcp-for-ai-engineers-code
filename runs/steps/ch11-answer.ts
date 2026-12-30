// What Keycloak answers to the shop's token exchange, with the access token itself removed (chapter 11).
//
//   node runs/steps/ch11-answer.ts        (with Keycloak up; the test user's token for the shop)
import { execFileSync } from 'node:child_process'
import { exchangeToken, shopSecret } from '../../src/deposits.ts'

const token = execFileSync('node', ['scripts/keycloak.ts', 'token', 'http://localhost:8000/mcp']).toString().trim()
await exchangeToken(token, shopSecret()!, async (url, init) => {
  const res = await fetch(url, init)
  console.log(`${res.status} ${JSON.stringify({ ...(await res.clone().json()), access_token: '[removed]' }, null, 2)}`)
  return res
})
