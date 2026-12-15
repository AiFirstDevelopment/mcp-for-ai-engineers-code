// Make bikeshop.db: the shop's bikes and its week of bookings. Run it again to start over.
import { DB_PATH, openDb, seed } from '../src/db.ts'

const db = openDb()
seed(db)
const bikes = db.prepare('SELECT size, COUNT(*) AS n FROM bikes GROUP BY size ORDER BY min_height_cm').all()
const bookings = db.prepare('SELECT COUNT(*) AS n FROM bookings').get() as { n: number }
console.log(`${DB_PATH.split('/').pop()}: ${bikes.map((b) => `${b.n} ${b.size}`).join(', ')} bikes; ${bookings.n} bookings`)
