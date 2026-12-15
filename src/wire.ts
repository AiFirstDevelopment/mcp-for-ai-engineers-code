// A wire log for the HTTP server: every request and response, one JSON line each, with any
// Authorization header redacted. Turned on by WIRE_LOG=<file>; used to make the book's runs.
import { appendFileSync } from 'node:fs'

type FetchApp = { fetch(request: Request): Promise<Response> }

export function withWireLog(app: FetchApp, file: string): FetchApp {
  let n = 0
  const write = (entry: object) => appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), ...entry }) + '\n')
  const headers = (h: Headers) =>
    Object.fromEntries([...h].map(([k, v]) => [k, k === 'authorization' ? `${v.split(' ')[0]} [redacted]` : v]))
  return {
    async fetch(request) {
      const id = ++n
      const body = await request.clone().text()
      write({ id, dir: 'request', method: request.method, url: request.url, headers: headers(request.headers), body })
      const response = await app.fetch(request)
      write({ id, dir: 'response', status: response.status, headers: headers(response.headers) })
      if (!response.body) return response
      const [toClient, toLog] = response.body.tee()
      ;(async () => {
        const decoder = new TextDecoder()
        try {
          for await (const chunk of toLog) write({ id, dir: 'response-body', data: decoder.decode(chunk, { stream: true }) })
          write({ id, dir: 'response-end' })
        } catch (e) {
          write({ id, dir: 'response-aborted', reason: String(e) })
        }
      })()
      return new Response(toClient, { status: response.status, statusText: response.statusText, headers: response.headers })
    },
  }
}
