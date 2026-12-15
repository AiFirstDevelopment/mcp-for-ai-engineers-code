// Test helpers for the host: a model that plays back scripted replies, and the host's client on the server in memory.
import type Anthropic from '@anthropic-ai/sdk'
import { InMemoryTransport } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { makeClient, type AskPerson, type Model } from '../host/host.ts'
import { makeServer } from '../src/server.ts'
import { memoryShop } from './connect.ts'

// A model that plays back the replies it is given and keeps every request it got.
export function scripted(replies: Partial<Anthropic.Message>[]): Model & { requests: Anthropic.MessageCreateParamsNonStreaming[] } {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = []
  return {
    requests,
    async create(params) {
      requests.push(structuredClone(params))
      const next = replies.shift()
      if (!next) throw new Error('scripted model: no reply left')
      return { usage: { input_tokens: 100, output_tokens: 20 }, stop_reason: 'end_turn', ...next } as Anthropic.Message
    },
  }
}
export const toolUse = (id: string, name: string, input: object) =>
  ({ content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use' }) as Partial<Anthropic.Message>
export const says = (text: string) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' }) as Partial<Anthropic.Message>

export async function hostOn(shop = memoryShop(), askPerson: AskPerson = async () => ({ action: 'cancel' })) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const served = serveStdio(() => makeServer(shop), { transport: serverSide })
  const client = makeClient(askPerson)
  await client.connect(clientSide)
  const close = async () => { await client.close(); await served.close() }
  return { client, shop, close }
}

