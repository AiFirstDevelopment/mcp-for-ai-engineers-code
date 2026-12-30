// The server as an OAuth protected resource (HTTP only; on stdio there is no sign-in).
// The authorization server is Keycloak on this machine, or the one the environment names
// (aws/shop.env.example): it signs the access tokens, and this file checks them on every request:
// the signature against its published keys, the issuer, the expiry and the audience, which must be
// this server's URL (the resource the client named, RFC 8707).
import {
  getOAuthProtectedResourceMetadataUrl, OAuthError, OAuthErrorCode, oauthMetadataResponse, requireBearerAuth,
  type AuthInfo, type OAuthMetadata, type OAuthTokenVerifier,
} from '@modelcontextprotocol/server'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'

export const ISSUER = process.env.ISSUER ?? 'http://localhost:8080/realms/bikeshop'
export const ISSUER_METADATA = process.env.ISSUER_METADATA ?? 'oauth-authorization-server'
export const READ = process.env.READ_SCOPE ?? 'bookings:read'
export const WRITE = process.env.WRITE_SCOPE ?? 'bookings:write'

export type Auth = { resource: URL; issuer: string; keys: JWTVerifyGetKey; oauthMetadata: OAuthMetadata }

// Checks one access token and says who it is for and what it allows.
export function jwtVerifier(auth: Auth): OAuthTokenVerifier {
  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      try {
        const { payload } = await jwtVerify(token, auth.keys, { issuer: auth.issuer })
        const aud = ([] as string[]).concat(payload.aud ?? [])
        return {
          token,
          // Keycloak names the client in azp, Amazon Cognito in client_id.
          clientId: String(payload.azp ?? payload.client_id ?? ''),
          scopes: String(payload.scope ?? '').split(' ').filter(Boolean),
          expiresAt: payload.exp,
          // Set only when aud holds this server's whole URL; the SDK refuses a token without it.
          resource: aud.includes(auth.resource.href) ? auth.resource : undefined,
          extra: { sub: payload.sub },
        }
      } catch (e) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, (e as Error).message)
      }
    },
  }
}

// The authorization server's metadata and keys, read from the server itself.
export async function issuerAuth(resource: URL, issuer = ISSUER): Promise<Auth> {
  const url = `${issuer}/.well-known/${ISSUER_METADATA}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`The issuer's metadata at ${url} answered ${res.status}; is Keycloak up (npm run keycloak:up)?`)
  const oauthMetadata = (await res.json()) as OAuthMetadata
  return { resource, issuer, oauthMetadata, keys: createRemoteJWKSet(new URL(String(oauthMetadata.jwks_uri ?? `${issuer}/protocol/openid-connect/certs`))) }
}

type App = { fetch(request: Request, options?: { authInfo?: AuthInfo }): Promise<Response> }

// Puts sign-in in front of the MCP endpoint: the two discovery documents, then a valid token on
// every request to /mcp, or a 401 that points to the protected resource metadata.
export function withAuth(app: App, auth: Auth) {
  const metadata = {
    oauthMetadata: auth.oauthMetadata,
    resourceServerUrl: auth.resource,
    resourceName: 'Bike shop',
    // Only the read scope: a client asks for what is listed here when it signs in, and book_bike's
    // 403 insufficient_scope asks for the write scope when it is needed (step-up).
    scopesSupported: [READ],
  }
  const gate = requireBearerAuth({
    verifier: jwtVerifier(auth),
    requiredScopes: [READ],
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(auth.resource),
    expectedResource: auth.resource,
  })
  return {
    async fetch(request: Request): Promise<Response> {
      const doc = oauthMetadataResponse(request, metadata)
      if (doc) return doc
      if (new URL(request.url).pathname !== auth.resource.pathname) return app.fetch(request)
      const authInfo = await gate(request)
      if (authInfo instanceof Response) return authInfo
      return app.fetch(request, { authInfo })
    },
  }
}
