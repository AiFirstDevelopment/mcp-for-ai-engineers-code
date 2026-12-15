// The staff handbook: six Markdown files, searched by keyword with BM25 (no embeddings).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const HANDBOOK_DIR = new URL('../docs', import.meta.url).pathname

// paragraphs keeps the section's paragraphs apart, so one can be withheld (src/quarantine.ts).
export type Section = { file: string; section: string; text: string; paragraphs: string[] }
export type Handbook = { files: Map<string, string>; sections: Section[] }

export function loadHandbook(dir = HANDBOOK_DIR): Handbook {
  const files = new Map<string, string>()
  const sections: Section[] = []
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const file = name.replace(/\.md$/, '')
    const text = readFileSync(join(dir, name), 'utf8')
    files.set(file, text)
    for (const part of text.split(/^## /m).slice(1)) {
      const [heading, ...body] = part.split('\n')
      const paragraphs = body.join('\n').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
      sections.push({ file, section: heading.trim(), text: paragraphs.join(' '), paragraphs })
    }
  }
  return { files, sections }
}

const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? []
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '')

// BM25 over the sections, with each section's file name and heading counted as its words too.
export function search(handbook: Handbook, query: string, limit = 2): Section[] {
  const docs = handbook.sections.map((s) => words(`${s.file} ${s.section} ${s.text}`).map(stem))
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length
  const terms = [...new Set(words(query).map(stem))]
  const k1 = 1.2, b = 0.75
  const scored = docs.map((doc, i) => {
    let score = 0
    for (const t of terms) {
      const tf = doc.filter((w) => w === t).length
      if (tf === 0) continue
      const df = docs.filter((d) => d.includes(t)).length
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5))
      score += idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * doc.length / avg))
    }
    return { section: handbook.sections[i], score }
  })
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.section)
}
