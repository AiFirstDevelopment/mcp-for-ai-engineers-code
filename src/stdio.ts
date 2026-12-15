// The server over stdio: the client starts this process and speaks JSON-RPC on its stdin and stdout.
// Logs and spans go to stderr (src/log.ts, src/telemetry.ts).
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { log } from './log.ts'
import { makeServer, openShop } from './server.ts'
import { startTelemetry } from './telemetry.ts'

const telemetry = startTelemetry()
const shop = openShop()
serveStdio(() => makeServer(shop))
log('server.start', 'serving on stdio', { telemetry: telemetry ? (process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? 'stderr') : 'off' })
