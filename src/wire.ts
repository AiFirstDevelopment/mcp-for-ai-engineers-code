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
      // Log each chunk as it passes, and pass a cancel back: a client that closes the stream
      // still cancels the server's side of it, and with it the tool call.
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      const logged = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const { done, value } = await reader.read()
          if (done) {
            write({ id, dir: 'response-end' })
            controller.close()
          } else {
            write({ id, dir: 'response-body', data: decoder.decode(value, { stream: true }) })
            controller.enqueue(value)
          }
        },
        cancel(reason) {
          write({ id, dir: 'response-cancelled', reason: String(reason) })
          return reader.cancel(reason)
        },
      })
      return new Response(logged, { status: response.status, statusText: response.statusText, headers: response.headers })
    },
  }
}
