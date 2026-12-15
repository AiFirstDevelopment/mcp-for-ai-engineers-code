// Only reviewed text reaches a model. docs/reviewed.json lists a hash of every paragraph of the
// handbook as someone at the shop last reviewed it (npm run handbook:review writes it). A paragraph
// whose hash is not on the list was added or changed since: the server withholds it and logs it,
// whatever it says. The quarantine (src/quarantine.ts) looks for text that reads as an instruction;
// this list does not read the text at all, so it also stops a false fact written as policy.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import type { Handbook, Section } from './handbook.ts'

export const REVIEWED = new URL('../docs/reviewed.json', import.meta.url).pathname
export const UNREVIEWED = 'A paragraph was withheld here: it is not in the reviewed handbook.'

export const hashOf = (paragraph: string) => createHash('sha256').update(paragraph.replace(/\s+/g, ' ').trim()).digest('hex')

export function reviewedHashes(path = REVIEWED): Set<string> {
  return new Set(existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { paragraphs: string[] }).paragraphs : [])
}

export function onlyReviewed(handbook: Handbook, hashes = reviewedHashes()): { handbook: Handbook; withheld: { file: string; section: string; text: string }[] } {
  const withheld: { file: string; section: string; text: string }[] = []
  const sections: Section[] = handbook.sections.map((s) => {
    const kept = s.paragraphs.map((p) => {
      if (hashes.has(hashOf(p)) || p.startsWith('[A paragraph was withheld')) return p
      withheld.push({ file: s.file, section: s.section, text: p })
      return `[${UNREVIEWED}]`
    })
    return { ...s, paragraphs: kept, text: kept.join(' ') }
  })
  const files = new Map([...handbook.files].map(([file, text]) => [file, text
    .split(/(\n\s*\n)/)
    .map((part) => (part.trim() === '' || part.startsWith('#') || part.startsWith('_[A paragraph was withheld') || hashes.has(hashOf(part)) ? part : `_[${UNREVIEWED}]_`))
    .join('')]))
  return { handbook: { files, sections }, withheld }
}
