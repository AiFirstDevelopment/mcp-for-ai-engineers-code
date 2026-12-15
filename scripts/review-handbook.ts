// Record the handbook in docs/ as reviewed: a hash of each paragraph, in docs/reviewed.json.
// Run it after someone at the shop has read a change to the handbook and approved it.
import { writeFileSync } from 'node:fs'
import { loadHandbook } from '../src/handbook.ts'
import { hashOf, REVIEWED } from '../src/reviewed.ts'

const paragraphs = [...new Set(loadHandbook().sections.flatMap((s) => s.paragraphs).map(hashOf))].sort()
writeFileSync(REVIEWED, JSON.stringify({ paragraphs }, null, 2) + '\n')
console.log(`docs/reviewed.json: ${paragraphs.length} reviewed paragraphs`)
