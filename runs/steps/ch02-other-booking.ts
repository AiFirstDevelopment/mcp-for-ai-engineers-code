// Another customer books M-3 for Saturday while a Claude Code session is open (runs/ch02-recover.txt).
// Run from a checkout of tag ch02: node --disable-warning=ExperimentalWarning runs/steps/ch02-other-booking.ts
import { openDb } from '../../src/db.ts'
import { book } from '../../src/shop.ts'
console.log(book(openDb(), 'M-3', '2027-03-06', 'Kim'))
