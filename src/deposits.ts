// The shop's client for the deposits service (services/deposits.ts), which has its own audience.
// The shop never sends the user's access token to that service. It sends the token to Keycloak and gets
// back another access token, issued for the deposits service and naming the same user (RFC 8693).
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import type { OAuthMetadata } from '@modelcontextprotocol/server'
import { ISSUER } from './auth.ts'
import { log } from './log.ts'

export const DEPOSITS_URL = 'http://localhost:8001/deposits'
export const SHOP_CLIENT_ID = 'http://localhost:8000/mcp'
export type Deposit = { day: string; dollars: number }
export type DepositsClient = (userToken: string) => Promise<Deposit[]>

// Its message is for the model: which service refused, the status and the error code. Never a token or the secret.
export class DepositsError extends Error {}

const TOKEN_EXCHANGE = 'urn:ietf:params:oauth:grant-type:token-exchange'

// Whether the authorization server's token endpoint takes a token exchange. Without one, the shop has no my_deposits.
export const exchangesTokens = (metadata: OAuthMetadata) => !!metadata.grant_types_supported?.includes(TOKEN_EXCHANGE)

export async function exchangeToken(userToken: string, secret: string, send: typeof fetch = fetch): Promise<string> {
  const res = await send(`${ISSUER}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: TOKEN_EXCHANGE,
      subject_token: userToken,
      subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      audience: DEPOSITS_URL,
      scope: 'deposits:read',
      client_id: SHOP_CLIENT_ID,
      client_secret: secret,
    }),
  })
  const reply = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string }
  if (!res.ok || !reply.access_token) throw new DepositsError(`Keycloak refused the token exchange (${res.status} ${reply.error}); the deposits service got no request.`)
  return reply.access_token
}

export function depositsClient(secret: string, send: typeof fetch = fetch): DepositsClient {
  return async (userToken) => {
    const token = await exchangeToken(userToken, secret, send)
    const res = await send(DEPOSITS_URL, { headers: { authorization: `Bearer ${token}` } })
    if (!res.ok) throw new DepositsError(`The deposits service refused the request (${res.status}).`)
    return ((await res.json()) as { deposits: Deposit[] }).deposits
  }
}

// What my_deposits tells the model when the call fails. Any other error (a service that is down) goes to
// the log, and the model reads one fixed sentence.
export function depositsFailure(e: unknown): string {
  log('deposits.failed', (e as Error).message, { level: 'error' })
  return e instanceof DepositsError ? e.message : 'The shop could not reach Keycloak or the deposits service.'
}

// The shop's client secret at Keycloak: from the environment, or from .env, where npm run keycloak:up writes it.
export function shopSecret(file = '.env'): string | undefined {
  return process.env.SHOP_CLIENT_SECRET ?? (existsSync(file) ? parseEnv(readFileSync(file, 'utf8')).SHOP_CLIENT_SECRET : undefined)
}
