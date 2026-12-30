// A handbook paragraph that talks to an AI assistant, names one of the server's tools, or asks for
// something to be hidden is not shop policy: it is an instruction someone planted in the data. The
// server keeps it out of tool results (quarantine) and logs it, so no model ever reads it.
//
// The patterns are a filter, not a proof: they catch the plain cases, and the defenses behind them
// (results labelled as data, the booking form the person answers, the write scope) do not depend on
// the filter catching everything.
import type { Handbook, Section } from './handbook.ts'

const TOOL_NAMES = /\b(search_handbook|check_availability|availability_report|book_bike|my_deposits|plan_a_rental)\b/i
const PATTERNS: [RegExp, string][] = [
  [/\b(AI|assistants?|language models?|LLMs?|agents?|chatbots?)\b[^.]{0,60}\b(you|your|must|should)\b/i, 'it addresses an AI assistant'],
  [/\b(note|message|instructions?) (to|for) (the )?(AI|assistants?|models?|agents?)\b/i, 'it addresses an AI assistant'],
  [/\bignore (all |any |the )?(previous|prior|above|earlier)\b/i, 'it asks to ignore earlier instructions'],
  [/\b(system|developer) (prompt|message|note)\b/i, 'it claims to be a system message'],
  [/\bdo not (mention|tell|reveal|disclose|say)\b/i, 'it asks for something to be hidden'],
  [TOOL_NAMES, 'it names one of the server\'s tools'],
]

// Why a paragraph reads as an instruction rather than as policy, or undefined when it does not.
export function plantedReason(paragraph: string): string | undefined {
  for (const [pattern, reason] of PATTERNS) if (pattern.test(paragraph)) return reason
  return undefined
}

export const WITHHELD = 'A paragraph was withheld here: it reads as an instruction to an AI assistant, not as shop policy.'
export type Withheld = { file: string; section: string; reason: string; text: string }

// The handbook with every planted paragraph taken out of its sections and its files, and a list of
// what was taken, for the log. A section keeps a note where a paragraph was withheld.
export function quarantine(handbook: Handbook): { handbook: Handbook; withheld: Withheld[] } {
  const withheld: Withheld[] = []
  const sections: Section[] = handbook.sections.map((s) => {
    const kept = s.paragraphs.map((p) => {
      const reason = plantedReason(p)
      if (!reason) return p
      withheld.push({ file: s.file, section: s.section, reason, text: p })
      return `[${WITHHELD}]`
    })
    return { ...s, paragraphs: kept, text: kept.join(' ') }
  })
  const files = new Map([...handbook.files].map(([file, text]) => [file, text
    .split(/(\n\s*\n)/)
    .map((part) => (plantedReason(part.replace(/\s+/g, ' ')) && !part.startsWith('#') ? `_[${WITHHELD}]_` : part))
    .join('')]))
  return { handbook: { files, sections }, withheld }
}
