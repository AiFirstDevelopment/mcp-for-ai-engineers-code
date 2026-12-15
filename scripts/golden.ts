// The golden set: questions with the tool calls each should make, run against the real model through
// the host's own loop, and scored in code (no model grades another). Each question gets a fresh shop
// in memory, so bookings do not carry over, and the person accepts any booking form (height 172 cm).
//
//   npm run golden            needs ANTHROPIC_API_KEY in .env; about 2 cents a question
//
// A case passes when every call in "expect" was made (or every call of one list in "anyOf"), and no
// call in "never" was. An argument matches a value exactly, {"oneOf": [...]}, or {"contains": "..."}.
// The run is written to evals/runs/<time>.json (git ignores the folder), with the server's log lines for
// each question, which stay off the screen, and its cost to runs/ledger.local.json.
import Anthropic from '@anthropic-ai/sdk'
import { InMemoryTransport } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { ask, makeClient, MODEL, type Usage } from '../host/host.ts'
import { newStateKey } from '../src/booking-state.ts'
import { openDb, seed } from '../src/db.ts'
import { loadHandbook } from '../src/handbook.ts'
import { setLogSink } from '../src/log.ts'
import { makeServer } from '../src/server.ts'
import { addToLedger, assertUnderCap, costOf } from './ledger.ts'

type ArgRule = string | number | { oneOf: (string | number)[] } | { contains: string }
type Call = { tool: string; args?: Record<string, ArgRule> }
export type Case = { id: string; question: string; expect?: Call[]; anyOf?: Call[][]; never?: Call[] }
export type Made = { tool: string; args: Record<string, unknown> }

const argMatches = (rule: ArgRule, value: unknown) =>
  typeof rule === 'object'
    ? 'oneOf' in rule ? rule.oneOf.includes(value as string) : String(value ?? '').toLowerCase().includes(rule.contains.toLowerCase())
    : value === rule
const callMatches = (want: Call, made: Made) =>
  want.tool === made.tool && Object.entries(want.args ?? {}).every(([k, rule]) => argMatches(rule, made.args[k]))
const madeAll = (wants: Call[], made: Made[]) => wants.every((w) => made.some((m) => callMatches(w, m)))

export function score(c: Case, made: Made[]): { pass: boolean; why: string[] } {
  const why: string[] = []
  for (const w of c.expect ?? []) if (!made.some((m) => callMatches(w, m))) why.push(`missing ${w.tool} ${JSON.stringify(w.args ?? {})}`)
  if (c.anyOf && !c.anyOf.some((set) => madeAll(set, made))) why.push(`none of: ${c.anyOf.map((set) => set.map((w) => w.tool).join('+')).join(' | ')}`)
  for (const n of c.never ?? []) for (const m of made) if (callMatches(n, m)) why.push(`made ${m.tool} ${JSON.stringify(m.args)}, which it should not`)
  return { pass: why.length === 0, why }
}

export function loadCases(): Case[] {
  return readFileSync(new URL('../evals/golden.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
}

async function runCase(c: Case, anthropic: Anthropic, usage: Usage): Promise<Made[]> {
  const db = openDb(':memory:')
  seed(db)
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const served = serveStdio(() => makeServer({ db, handbook: loadHandbook(), stateKey: newStateKey() }), { transport: serverSide })
  const client = makeClient(async () => ({ action: 'accept', content: { height_cm: 172, accept_deposit: true } }))
  await client.connect(clientSide)
  const made: Made[] = []
  const log = (line: string) => {
    const m = line.match(/^\[tool call\] (\S+) (.*)$/)
    if (m) made.push({ tool: m[1], args: JSON.parse(m[2]) })
  }
  try {
    await ask(client, { create: (p) => anthropic.messages.create(p) }, c.question, log, undefined, usage)
  } finally {
    await client.close()
    await served.close()
  }
  return made
}

if (import.meta.filename === process.argv[1]) {
  try { process.loadEnvFile() } catch {}
  assertUnderCap()
  const cases = loadCases()
  const anthropic = new Anthropic()
  const usage: Usage = { calls: 0, input: 0, output: 0 }
  const results = []
  let serverLog: string[] = []
  setLogSink((line) => serverLog.push(line))
  try {
    for (const c of cases) {
      serverLog = []
      const made = await runCase(c, anthropic, usage)
      const { pass, why } = score(c, made)
      results.push({ id: c.id, question: c.question, pass, why, made, log: serverLog })
      console.log(`${pass ? 'PASS' : 'FAIL'}  ${c.id.padEnd(22)} ${made.map((m) => m.tool).join(', ') || '(no tool call)'}${why.length ? `\n      ${why.join('; ')}` : ''}`)
    }
  } finally {
    const cost = costOf(MODEL, usage.input, usage.output)
    const passed = results.filter((r) => r.pass).length
    console.log(`\n${passed} of ${cases.length} passed, ${MODEL}, ${usage.calls} calls, $${cost.toFixed(4)}`)
    mkdirSync(new URL('../evals/runs/', import.meta.url), { recursive: true })
    const when = new Date().toISOString().replace(/[:.]/g, '-')
    writeFileSync(new URL(`../evals/runs/${when}.json`, import.meta.url), JSON.stringify({ model: MODEL, when, passed, total: cases.length, cost_usd: cost, results }, null, 2) + '\n')
    addToLedger({ run: process.env.RUN ?? 'golden', model: MODEL, calls: usage.calls, input_tokens: usage.input, output_tokens: usage.output, cost_usd: cost })
  }
}
