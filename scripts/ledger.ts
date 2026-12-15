// Your spend on Claude for this repository's runs, in runs/ledger.local.json, with a cap. Git ignores
// the file, so a run never leaves a change that stops `git checkout chNN`, and it starts at $0 in your
// clone. What the book's own runs cost is in runs/author-ledger.json, a record nothing writes to.
//
//   node scripts/ledger.ts <run> --model <id> --input <tokens> --output <tokens> [--note "..."]
//   node scripts/ledger.ts <run> --usd <dollars> --note "Claude Code's own total_cost_usd"
//   node scripts/ledger.ts            (prints the total)
//
// The host and the golden set call addToLedger() themselves after each run, and
// assertUnderCap() before it, so no run starts once the cap is reached.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

export const LEDGER = new URL('../runs/ledger.local.json', import.meta.url).pathname
export const AUTHOR_LEDGER = new URL('../runs/author-ledger.json', import.meta.url).pathname
export const CAP_USD = 10

// Dollars per million tokens, from Anthropic's price list.
const PRICES: Record<string, { input: number; output: number }> = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
}

type Entry = {
  run: string
  date: string
  model?: string
  calls?: number
  input_tokens?: number
  output_tokens?: number
  cost_usd: number
  note?: string
}
type Ledger = { cap_usd: number; total_usd: number; runs: Entry[] }

export function readLedger(): Ledger {
  return existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : { cap_usd: CAP_USD, total_usd: 0, runs: [] }
}

export function costOf(model: string, input: number, output: number): number {
  const price = PRICES[model]
  if (!price) throw new Error(`ledger: no price for ${model}`)
  return (input * price.input + output * price.output) / 1e6
}

export function addToLedger(entry: Omit<Entry, 'date'>): Ledger {
  const ledger = readLedger()
  const cost_usd = Math.round(entry.cost_usd * 1e6) / 1e6
  ledger.runs.push({ ...entry, date: new Date().toISOString().slice(0, 10), cost_usd })
  ledger.total_usd = Math.round(ledger.runs.reduce((n, r) => n + r.cost_usd, 0) * 1e6) / 1e6
  writeFileSync(LEDGER, JSON.stringify(ledger, null, 2) + '\n')
  return ledger
}

export function assertUnderCap(): void {
  const { total_usd } = readLedger()
  if (total_usd >= CAP_USD) throw new Error(`ledger: $${total_usd} spent of the $${CAP_USD} cap; no more runs`)
}

if (import.meta.filename === process.argv[1]) {
  const [run, ...rest] = process.argv.slice(2)
  const opt = (name: string) => {
    const i = rest.indexOf(`--${name}`)
    return i < 0 ? undefined : rest[i + 1]
  }
  if (!run) {
    const l = readLedger()
    console.log(`$${l.total_usd.toFixed(4)} of $${l.cap_usd} in ${l.runs.length} runs`)
  } else {
    const model = opt('model')
    const input = Number(opt('input') ?? 0)
    const output = Number(opt('output') ?? 0)
    const usd = opt('usd') !== undefined ? Number(opt('usd')) : costOf(model ?? '', input, output)
    const tokens = model ? { model, input_tokens: input, output_tokens: output } : {}
    const l = addToLedger({ run, ...tokens, cost_usd: usd, note: opt('note') })
    console.log(`${run}: $${usd.toFixed(4)}; total $${l.total_usd.toFixed(4)} of $${l.cap_usd}`)
  }
}
