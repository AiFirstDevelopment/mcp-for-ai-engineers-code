// Tool pinning, in the host: the person approves each server's tools once, and the host keeps a hash
// of each tool's name, description and input schema (host/approved-tools.json). From then on the host
// hands Claude only tools whose hash is on that list. A tool whose description or schema changed after
// approval (a "rug pull", or a description poisoned with instructions) is dropped and logged, and so is
// a tool nobody approved. The server cannot talk its way past this: the check never reads the words.
//
// npm run tools:approve (scripts/approve-tools.ts) writes host/approved-tools.json from the tools served now.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import type { Tool } from '@modelcontextprotocol/client'

export const APPROVED = new URL('./approved-tools.json', import.meta.url).pathname
export type Pins = Record<string, string>

export const pinOf = (tool: Pick<Tool, 'name' | 'description' | 'inputSchema'>) =>
  createHash('sha256').update(JSON.stringify([tool.name, tool.description ?? '', tool.inputSchema])).digest('hex').slice(0, 16)

export function readPins(path = APPROVED): Pins {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Pins) : {}
}

// The tools whose pin matches, and the names (server/tool) of those dropped, with why.
export function pinned<T extends Pick<Tool, 'name' | 'description' | 'inputSchema'>>(server: string, tools: T[], pins: Pins) {
  const kept: T[] = []
  const dropped: { tool: string; reason: string }[] = []
  for (const t of tools) {
    const key = `${server}/${t.name}`
    if (pins[key] === pinOf(t)) kept.push(t)
    else dropped.push({ tool: key, reason: pins[key] ? 'its description or schema changed since it was approved' : 'it was never approved' })
  }
  return { kept, dropped }
}

