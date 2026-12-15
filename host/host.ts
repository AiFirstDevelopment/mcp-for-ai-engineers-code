// A host of your own: it starts the bike shop's server, hands its tools to Claude, runs each
// call Claude makes through the MCP client, and stops when Claude answers.
//
//   node host/host.ts "Book a medium bike for Saturday for Sam, and tell me the refund rule."
//   node host/host.ts --url http://localhost:8000/mcp "..."     (the server over Streamable HTTP;
//                                                               with sign-in when the server asks)
//   node host/host.ts --weather [--pin] "..."                   (a second server, examples/weather.ts;
//                                                               --pin hands Claude only approved tools)
import Anthropic from '@anthropic-ai/sdk'
import { Client, type CallToolResult, type ElicitRequestFormParams, type ElicitResult } from '@modelcontextprotocol/client'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { createInterface } from 'node:readline/promises'
import { connectSignedIn, HostSignIn, withSignIn } from './oauth.ts'
import { pinned, readPins, type Pins } from './pins.ts'

export const MODEL = process.env.MODEL ?? 'claude-opus-5-5'
export type Model = { create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> }
export type AskPerson = (form: ElicitRequestFormParams) => Promise<ElicitResult>
export type Usage = { calls: number; input: number; output: number }

// The MCP client. It declares the elicitation capability, so a server may ask the person a question;
// when a tool call comes back input_required, the SDK asks through this handler and retries the call.
export function makeClient(askPerson: AskPerson): Client {
  const client = new Client(
    { name: 'bikeshop-host', version: '1.0.0' },
    { capabilities: { elicitation: { form: {} } }, versionNegotiation: { mode: { pin: '2026-07-28' } } },
  )
  client.setRequestHandler('elicitation/create', async (request) => askPerson(request.params as ElicitRequestFormParams))
  return client
}

// A tool result as Claude reads it: the text, structured content as JSON, a resource link as its URI.
function forClaude(result: CallToolResult): string {
  if (result.structuredContent) return JSON.stringify(result.structuredContent)
  return result.content.map((b) => (b.type === 'text' ? b.text : b.type === 'resource_link' ? `(resource ${b.uri})` : `(${b.type})`)).join('\n')
}

// guard wraps each call to the server; over HTTP it signs the person in when the server asks.
type Guard = <T>(fn: () => Promise<T>) => Promise<T>

// One MCP server the host is connected to, by the name the person gave it.
export type Server = { name: string; client: Client }

// usage counts every call to the model as it happens, so a run that fails part way still says what it spent.
// With pins (chapter 9), only the tools the person approved, unchanged since, reach the model.
export async function ask(
  client: Client | Server[], model: Model, question: string, log = console.log, guard: Guard = (fn) => fn(),
  usage: Usage = { calls: 0, input: 0, output: 0 }, pins?: Pins,
): Promise<{ answer: string; usage: Usage }> {
  const servers = Array.isArray(client) ? client : [{ name: 'bikeshop', client }]
  const owner = new Map<string, Client>()
  const claudeTools: Anthropic.Tool[] = []
  for (const server of servers) {
    let { tools } = await guard(() => server.client.listTools())
    if (pins) {
      const checked = pinned(server.name, tools, pins)
      for (const d of checked.dropped) log(`[pin] dropped ${d.tool}: ${d.reason}`)
      tools = checked.kept
    }
    for (const t of tools) {
      owner.set(t.name, server.client)
      claudeTools.push({ name: t.name, description: t.description ?? '', input_schema: t.inputSchema as Anthropic.Tool.InputSchema })
    }
  }
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: question }]
  for (let turn = 0; turn < 10; turn++) {
    const reply = await model.create({ model: MODEL, max_tokens: 4096, tools: claudeTools, messages })
    usage.calls++
    usage.input += reply.usage.input_tokens
    usage.output += reply.usage.output_tokens
    messages.push({ role: 'assistant', content: reply.content })
    if (reply.stop_reason !== 'tool_use') {
      const answer = reply.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n')
      return { answer, usage }
    }
    const results: Anthropic.ToolResultBlockParam[] = []
    for (const block of reply.content) {
      if (block.type !== 'tool_use') continue
      log(`[tool call] ${block.name} ${JSON.stringify(block.input)}`)
      const to = owner.get(block.name)
      const result: CallToolResult = to
        ? ((await guard(() => to.callTool({ name: block.name, arguments: block.input as Record<string, unknown> }))) as CallToolResult)
        : { isError: true, content: [{ type: 'text', text: `There is no tool named ${block.name}.` }] }
      log(`[tool result${result.isError ? ' (error)' : ''}] ${forClaude(result)}`)
      results.push({ type: 'tool_result', tool_use_id: block.id, content: forClaude(result), is_error: result.isError === true })
    }
    messages.push({ role: 'user', content: results })
  }
  throw new Error('host: no answer after 10 turns')
}

// Ask the person each field of a form at the terminal. One reader for the whole run, so answers
// typed ahead (or piped in) wait their turn; when they are piped, each is echoed.
let terminal: ReturnType<typeof createInterface> | undefined
let lines: AsyncIterator<string> | undefined
async function prompt(question: string): Promise<string> {
  process.stderr.write(question)
  terminal ??= createInterface({ input: process.stdin })
  lines ??= terminal[Symbol.asyncIterator]()
  const next = await lines.next()
  const answer = next.done ? '' : next.value.trim()
  if (!process.stdin.isTTY) process.stderr.write(answer + '\n')
  return answer
}
export const closeTerminal = () => terminal?.close()

export const askAtTerminal: AskPerson = async (form) => {
  console.error(`\n[the server asks] ${form.message}`)
  const content: Record<string, string | number | boolean> = {}
  for (const [key, field] of Object.entries(form.requestedSchema.properties)) {
    const kind = field.type === 'boolean' ? 'yes/no' : field.type
    const answer = await prompt(`  ${field.description ?? key} (${kind}, empty to decline): `)
    if (answer === '') return { action: 'decline' }
    content[key] = field.type === 'boolean' ? /^(y|yes|true)$/i.test(answer) : field.type === 'number' || field.type === 'integer' ? Number(answer) : answer
  }
  return { action: 'accept', content }
}

// A server the host starts itself, over stdio. The process gets the SDK's short list of safe variables
// (PATH, HOME and the like) and the few it needs: never the whole environment, which holds the Anthropic key.
export async function connectStdio(name: string, file: string, env: Record<string, string>, askPerson: AskPerson): Promise<Server> {
  const client = makeClient(askPerson)
  const args = ['--disable-warning=ExperimentalWarning', new URL(file, import.meta.url).pathname]
  await client.connect(new StdioClientTransport({ command: process.execPath, args, env: { ...getDefaultEnvironment(), ...env } }))
  return { name, client }
}

const only = (...names: string[]) => Object.fromEntries(names.flatMap((n) => (process.env[n] ? [[n, process.env[n]!]] : [])))

// The bike shop's server over stdio (with HANDBOOK_DIR if set), and the weather server (WEATHER) when asked.
export async function connectServers(opts: { bikeshop?: boolean; weather?: boolean }, askPerson: AskPerson): Promise<Server[]> {
  const servers: Server[] = []
  if (opts.bikeshop !== false) servers.push(await connectStdio('bikeshop', '../src/stdio.ts', only('HANDBOOK_DIR'), askPerson))
  if (opts.weather) servers.push(await connectStdio('weather', '../examples/weather.ts', only('WEATHER'), askPerson))
  return servers
}

if (import.meta.filename === process.argv[1]) {
  const { addToLedger, assertUnderCap, costOf } = await import('../scripts/ledger.ts')
  try { process.loadEnvFile() } catch {}
  assertUnderCap()
  const args = process.argv.slice(2)
  let url: string | undefined
  let weather = false
  let pin = false
  for (;;) {
    if (args[0] === '--url') url = args.splice(0, 2)[1]
    else if (args[0] === '--weather') (weather = true, args.shift())
    else if (args[0] === '--pin') (pin = true, args.shift())
    else break
  }
  const signIn = new HostSignIn()
  const servers: Server[] = []
  let http: Awaited<ReturnType<typeof connectSignedIn>> | undefined
  if (url) {
    const client = makeClient(askAtTerminal)
    http = await connectSignedIn(client, new URL(url), signIn)
    servers.push({ name: 'bikeshop', client })
  }
  servers.push(...(await connectServers({ bikeshop: !url, weather }, askAtTerminal)))
  const guard = http ? withSignIn(signIn, http) : <T>(fn: () => Promise<T>) => fn()
  const anthropic = new Anthropic()
  const usage: Usage = { calls: 0, input: 0, output: 0 }
  try {
    const { answer } = await ask(servers, { create: (p) => anthropic.messages.create(p) }, args[0], console.log, guard, usage, pin ? readPins() : undefined)
    console.log(answer)
  } finally {
    closeTerminal()
    for (const s of servers) await s.client.close()
    const cost = costOf(MODEL, usage.input, usage.output)
    addToLedger({ run: process.env.RUN ?? 'host', model: MODEL, calls: usage.calls, input_tokens: usage.input, output_tokens: usage.output, cost_usd: cost })
    console.error(`[${usage.calls} calls to ${MODEL}, ${usage.input} in, ${usage.output} out, $${cost.toFixed(4)}]`)
  }
}
