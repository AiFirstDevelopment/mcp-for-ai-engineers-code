// Sign-in for the host over HTTP: an OAuth client with PKCE, the resource parameter and a localhost
// redirect. The host has no Client ID Metadata Document of its own, so it uses a client registered
// in Keycloak ahead of time: bikeshop-host, a public client (no secret) whose one redirect is CALLBACK.
// Another authorization server gives the client an ID of its own: CLIENT_ID names it.
// The SDK does the protocol (discovery from the 401, PKCE, the token request, the iss check on the
// redirect, step-up on a 403); this file keeps the tokens in memory and catches the redirect.
import { StreamableHTTPClientTransport, UnauthorizedError, type Client, type OAuthClientMetadata, type OAuthClientProvider, type OAuthDiscoveryState, type StoredOAuthTokens } from '@modelcontextprotocol/client'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'

export const CALLBACK = new URL('http://127.0.0.1:8976/callback')
export const CLIENT_ID = process.env.CLIENT_ID ?? 'bikeshop-host'

export class HostSignIn implements OAuthClientProvider {
  private saved?: StoredOAuthTokens
  private verifier = ''
  private discovered?: OAuthDiscoveryState
  private redirect?: Promise<URLSearchParams>

  get redirectUrl() { return CALLBACK }
  get clientMetadata(): OAuthClientMetadata {
    return { client_name: 'Bike shop host', redirect_uris: [CALLBACK.href], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }
  }
  clientInformation() { return { client_id: CLIENT_ID } }
  tokens() { return this.saved }
  saveTokens(tokens: StoredOAuthTokens) { this.saved = tokens }
  saveCodeVerifier(verifier: string) { this.verifier = verifier }
  codeVerifier() { return this.verifier }
  // Which authorization server the sign-in started with, so the SDK can check that the redirect
  // came back from the same one.
  saveDiscoveryState(state: OAuthDiscoveryState) { this.discovered = state }
  discoveryState() { return this.discovered }

  // The SDK built the authorization URL (with code_challenge, resource and scope): open it in the
  // browser, and listen on CALLBACK for Keycloak's redirect back.
  async redirectToAuthorization(url: URL) {
    this.redirect = waitForRedirect()
    console.error(`[sign in] ${url.href}`)
    if (process.env.HOST_BROWSER !== 'none') execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url.href])
  }

  // The redirect's query: code, state and iss, which finishAuth checks.
  async redirected(): Promise<URLSearchParams> {
    if (!this.redirect) throw new Error('host: no sign-in is in progress')
    const params = await this.redirect
    this.redirect = undefined
    return params
  }
}

function waitForRedirect(): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', CALLBACK)
      if (url.pathname !== CALLBACK.pathname) return void res.writeHead(404).end()
      res.writeHead(200, { 'content-type': 'text/plain' }).end('The bike shop host has your sign-in. You can close this tab.')
      server.close()
      resolve(url.searchParams)
    })
    server.on('error', reject)
    server.listen(Number(CALLBACK.port), CALLBACK.hostname)
  })
}

type Transport = { finishAuth(params: URLSearchParams): Promise<void> }

// Connects the client over HTTP. The first attempt gets the server's 401; the SDK reads the protected
// resource metadata, finds Keycloak and sends the person to sign in. With the token, a fresh
// transport connects (a transport starts only once).
export async function connectSignedIn(client: Client, url: URL, signIn: HostSignIn): Promise<StreamableHTTPClientTransport> {
  const first = new StreamableHTTPClientTransport(url, { authProvider: signIn })
  try {
    await client.connect(first)
    return first
  } catch (e) {
    if (!(e instanceof UnauthorizedError)) throw e
    await first.finishAuth(await signIn.redirected())
    console.error('[signed in]')
  }
  const second = new StreamableHTTPClientTransport(url, { authProvider: signIn })
  await client.connect(second)
  return second
}

// Runs fn; when the server asks for more (a 403 insufficient_scope, which the SDK answers by sending
// the person to sign in again for the wider scope), hands the redirect to the SDK and runs fn again.
export function withSignIn(signIn: HostSignIn, transport: Transport) {
  return async function signedIn<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn()
      } catch (e) {
        if (!(e instanceof UnauthorizedError) || attempt === 2) throw e
        await transport.finishAuth(await signIn.redirected())
        console.error('[signed in again]')
      }
    }
  }
}
