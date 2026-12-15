// Speak raw JSON-RPC to a stdio server and print every line both ways: the wire as it is.
//
//   node scripts/rpc-stdio.ts <steps.json> <command> [args...]
//
// steps.json is a list of messages to send in order: {"method", "params"} for a request
// (an id is added, and the next step waits for its answer), {"notify": true, ...} for a
// notification, {"sleep": ms} to wait. Every request gets the 2026-07-28 _meta envelope
// unless the step says "noMeta": true. What the server writes to stderr is printed after "!! ".
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

type Step = { method?: string; params?: Record<string, unknown>; notify?: boolean; sleep?: number; noMeta?: boolean; id?: number; nowait?: boolean; meta?: Record<string, unknown> }

const [stepsFile, cmd, ...args] = process.argv.slice(2)
const steps: Step[] = JSON.parse(readFileSync(stepsFile, 'utf8'))
const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] })
createInterface({ input: child.stderr }).on('line', (line) => console.log(`!! ${line}`))
const waiting = new Map<number, () => void>()

createInterface({ input: child.stdout }).on('line', (line) => {
  console.log(`<- ${line}`)
  const id = JSON.parse(line).id
  waiting.get(id)?.()
  waiting.delete(id)
})

const envelope = (extra: Record<string, unknown> = {}) => ({
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'rpc-stdio', version: '1.0.0' },
  'io.modelcontextprotocol/clientCapabilities': {},
  ...extra,
})

let nextId = 1
for (const step of steps) {
  if (step.sleep) {
    await new Promise((r) => setTimeout(r, step.sleep))
    continue
  }
  const id = step.notify ? undefined : step.id ?? nextId++
  const params = { ...step.params, ...(step.noMeta ? {} : { _meta: { ...(step.params?._meta as object), ...envelope(step.meta) } }) }
  const message = { jsonrpc: '2.0', ...(id === undefined ? {} : { id }), method: step.method, params }
  console.log(`-> ${JSON.stringify(message)}`)
  child.stdin.write(JSON.stringify(message) + '\n')
  if (id !== undefined && !step.nowait) {
    await Promise.race([new Promise<void>((r) => waiting.set(id, r)), new Promise((r) => setTimeout(r, 10_000))])
  }
}
await new Promise((r) => setTimeout(r, 300))
child.kill()
