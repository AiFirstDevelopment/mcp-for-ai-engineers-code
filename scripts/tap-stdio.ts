// Sit between a stdio client and the server and log every JSON-RPC line both ways.
//
//   node scripts/tap-stdio.ts <log.jsonl> <command> [args...]
//
// A client (Claude Code, the host) starts this in place of the server; it starts the
// server, passes every line through unchanged, and appends each one to the log.
import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const [log, cmd, ...args] = process.argv.slice(2)
const write = (dir: string, line: string) => {
  let msg: unknown = line
  try {
    msg = JSON.parse(line)
  } catch {}
  appendFileSync(log, JSON.stringify({ t: new Date().toISOString(), dir, msg }) + '\n')
}
const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'inherit'] })
createInterface({ input: process.stdin })
  .on('line', (l) => {
    write('client->server', l)
    child.stdin.write(l + '\n')
  })
  .on('close', () => child.stdin.end())
createInterface({ input: child.stdout }).on('line', (l) => {
  write('server->client', l)
  process.stdout.write(l + '\n')
})
child.on('exit', (code) => process.exit(code ?? 0))
