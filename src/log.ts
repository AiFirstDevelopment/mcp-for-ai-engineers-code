// The server's log: one JSON object a line, on stderr. On stdio, stdout carries the protocol and
// nothing else, so a log never goes there. The protocol's own logging (notifications/message) is
// deprecated in 2026-07-28; a server logs where its operator reads, and traces with OpenTelemetry
// (src/telemetry.ts).
// sink is where each line goes: stderr, unless a caller that runs the server in its own process (the
// golden set) collects the lines itself.
let sink = (line: string) => console.error(line)
export const setLogSink = (fn: (line: string) => void) => { sink = fn }

export function log(event: string, msg: string, fields: Record<string, unknown> = {}) {
  sink(JSON.stringify({ t: new Date().toISOString(), level: 'info', event, msg, ...fields }))
}
