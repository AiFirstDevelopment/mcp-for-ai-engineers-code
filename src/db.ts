// The shop's records: a dozen bikes and a week of bookings, in one SQLite file.
import { DatabaseSync } from 'node:sqlite'

export const DB_PATH = new URL('../bikeshop.db', import.meta.url).pathname

// The one week the shop takes bookings for. Monday, March 1, is a closed day.
export const WEEK = ['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06', '2027-03-07']
export const CLOSED = ['2027-03-01']

export function openDb(path = DB_PATH): DatabaseSync {
  return new DatabaseSync(path)
}

export function seed(db: DatabaseSync): void {
  db.exec(`
    DROP TABLE IF EXISTS used_nonces;
    DROP TABLE IF EXISTS bookings;
    DROP TABLE IF EXISTS bikes;
    CREATE TABLE bikes (
      id TEXT PRIMARY KEY,
      size TEXT NOT NULL CHECK (size IN ('small', 'medium', 'large')),
      min_height_cm INTEGER NOT NULL,
      max_height_cm INTEGER NOT NULL
    );
    CREATE TABLE bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bike_id TEXT NOT NULL REFERENCES bikes(id),
      day TEXT NOT NULL,
      name TEXT NOT NULL,
      UNIQUE (bike_id, day)
    );
    CREATE TABLE used_nonces (
      nonce TEXT PRIMARY KEY,
      used_at TEXT NOT NULL
    );
  `)
  const heights = { small: [150, 165], medium: [165, 180], large: [180, 200] } as const
  const addBike = db.prepare('INSERT INTO bikes (id, size, min_height_cm, max_height_cm) VALUES (?, ?, ?, ?)')
  for (const size of ['small', 'medium', 'large'] as const) {
    for (let n = 1; n <= 4; n++) addBike.run(`${size[0].toUpperCase()}-${n}`, size, ...heights[size])
  }
  const addBooking = db.prepare('INSERT INTO bookings (bike_id, day, name) VALUES (?, ?, ?)')
  const week: [string, string, string][] = [
    ['M-1', '2027-03-02', 'Ana'], ['S-1', '2027-03-03', 'Ben'], ['L-2', '2027-03-04', 'Chen'],
    ['M-2', '2027-03-05', 'Dara'], ['M-1', '2027-03-06', 'Eli'], ['M-2', '2027-03-06', 'Fay'],
    ['S-3', '2027-03-06', 'Gus'], ['L-1', '2027-03-06', 'Hana'], ['M-4', '2027-03-07', 'Ivan'],
    ['L-3', '2027-03-07', 'Jo'],
  ]
  for (const b of week) addBooking.run(...b)
}
