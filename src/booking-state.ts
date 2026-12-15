// The requestState of book_bike's form. It comes back from the client, so the server treats it as
// attacker-controlled: the SDK's codec signs it with an HMAC, binds it to the method and expires it
// after five minutes, and with sign-in to the token's subject, so one person's form cannot be
// finished with another person's token; the payload binds it to a digest of the call's arguments; and a nonce, kept
// in the database once used, makes it good for one booking. The codec signs but does not encrypt:
// the client can read the payload, so it holds nothing secret.
import { createRequestStateCodec, type ServerContext } from '@modelcontextprotocol/server'
import { createHash, randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

export type BookingState = { args: string; nonce: string }

export function makeStateCodec(key: string) {
  return createRequestStateCodec<BookingState>({
    key,
    ttlSeconds: 300,
    bind: (ctx: ServerContext) => `${ctx.mcpReq.method}\0${(ctx.http?.authInfo?.extra?.sub as string | undefined) ?? ''}`,
  })
}

export const newStateKey = () => randomBytes(32).toString('hex')

// The same arguments always give the same digest; any change gives another.
export function digest(args: Record<string, unknown>): string {
  const sorted = Object.fromEntries(Object.entries(args).sort(([a], [b]) => a.localeCompare(b)))
  return createHash('sha256').update(JSON.stringify(sorted)).digest('base64url')
}

export const newNonce = () => randomBytes(12).toString('base64url')

// True the first time a nonce is used, false every time after.
export function useNonce(db: DatabaseSync, nonce: string): boolean {
  const { changes } = db.prepare('INSERT OR IGNORE INTO used_nonces (nonce, used_at) VALUES (?, ?)').run(nonce, new Date().toISOString())
  return changes === 1
}
