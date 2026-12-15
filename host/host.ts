// A host of your own: it starts the bike shop's server, hands its tools to Claude, runs each
// call Claude makes through the MCP client, and stops when Claude answers.
//
//   node host/host.ts "Book a medium bike for Saturday for Sam, and tell me the refund rule."
//   node host/host.ts --url http://localhost:8000/mcp "..."     (the server over Streamable HTTP)
import Anthropic from '@anthropic-ai/sdk'
import { Client, StreamableHTTPClientTransport, type CallToolResult, type ElicitRequestFormParams, type ElicitResult } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { createInterface } from 'node:readline/promises'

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

export async function ask(client: Client, model: Model, question: string, log = console.log): Promise<{ answer: string; usage: Usage }> {
  const { tools } = await client.listTools()
  const claudeTools: Anthropic.Tool[] = tools.map((t) => ({
    name: t.name,
    description: t.description ?? '',
    input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
  }))
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: question }]
  const usage: Usage = { calls: 0, input: 0, output: 0 }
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
      const result = (await client.callTool({ name: block.name, arguments: block.input as Record<string, unknown> })) as CallToolResult
      log(`[tool result${result.isError ? ' (error)' : ''}] ${forClaude(result)}`)
      results.push({ type: 'tool_result', tool_use_id: block.id, content: forClaude(result), is_error: result.isError === true })
    }
    messages.push({ role: 'user', content: results })
  }
  throw new Error('host: no answer after 10 turns')
}

// Ask the person each field of a form at the terminal.
export const askAtTerminal: AskPerson = async (form) => {
  const rl = createInterface({ input: process.stdin, output: process.stderr })
  console.error(`\n[the server asks] ${form.message}`)
  const content: Record<string, string | number | boolean> = {}
  for (const [key, field] of Object.entries(form.requestedSchema.properties)) {
    const answer = (await rl.question(`  ${field.description ?? key} (${field.type === 'boolean' ? 'yes/no' : field.type}, empty to decline): `)).trim()
    if (answer === '') {
      rl.close()
      return { action: 'decline' }
    }
    content[key] = field.type === 'boolean' ? /^(y|yes|true)$/i.test(answer) : field.type === 'number' || field.type === 'integer' ? Number(answer) : answer
  }
  rl.close()
  return { action: 'accept', content }
}

if (import.meta.filename === process.argv[1]) {
  const { addToLedger, assertUnderCap, costOf } = await import('../scripts/ledger.ts')
  try { process.loadEnvFile() } catch {}
  assertUnderCap()
  const args = process.argv.slice(2)
  const url = args[0] === '--url' ? args.splice(0, 2)[1] : undefined
  const client = makeClient(askAtTerminal)
  const server = ['--disable-warning=ExperimentalWarning', new URL('../src/stdio.ts', import.meta.url).pathname]
  await client.connect(url ? new StreamableHTTPClientTransport(new URL(url)) : new StdioClientTransport({ command: process.execPath, args: server }))
  const anthropic = new Anthropic()
  const { answer, usage } = await ask(client, { create: (p) => anthropic.messages.create(p) }, args[0])
  console.log(answer)
  await client.close()
  const cost = costOf(MODEL, usage.input, usage.output)
  addToLedger({ run: process.env.RUN ?? 'host', model: MODEL, calls: usage.calls, input_tokens: usage.input, output_tokens: usage.output, cost_usd: cost })
  console.error(`[${usage.calls} calls to ${MODEL}, ${usage.input} in, ${usage.output} out, $${cost.toFixed(4)}]`)
}
