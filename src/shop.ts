// What the tools ask of the shop's records: which bikes are free, and booking one.
import type { DatabaseSync } from 'node:sqlite'
import { CLOSED, WEEK } from './db.ts'

export type Size = 'small' | 'medium' | 'large'
export type Bike = { id: string; size: Size; min_height_cm: number; max_height_cm: number }
export type Booking = { id: number; bike_id: string; day: string; name: string }

// Why a day cannot be booked, or undefined when it can.
export function closedReason(day: string): string | undefined {
  if (!WEEK.includes(day)) return `The shop takes bookings only from ${WEEK[0]} to ${WEEK[WEEK.length - 1]}; ${day} is outside that week.`
  if (CLOSED.includes(day)) return `The shop is closed on ${day} (a Monday).`
  return undefined
}

export function freeBikes(db: DatabaseSync, day: string, size: Size): Bike[] {
  return db.prepare(`
    SELECT id, size, min_height_cm, max_height_cm FROM bikes
    WHERE size = ? AND id NOT IN (SELECT bike_id FROM bookings WHERE day = ?)
    ORDER BY id`).all(size, day) as Bike[]
}

export function findBike(db: DatabaseSync, id: string): Bike | undefined {
  return db.prepare('SELECT id, size, min_height_cm, max_height_cm FROM bikes WHERE id = ?').get(id) as Bike | undefined
}

export function bookingsOn(db: DatabaseSync, day: string): Booking[] {
  return db.prepare('SELECT id, bike_id, day, name FROM bookings WHERE day = ? ORDER BY bike_id').all(day) as Booking[]
}

export function isBooked(db: DatabaseSync, bikeId: string, day: string): boolean {
  return db.prepare('SELECT 1 FROM bookings WHERE bike_id = ? AND day = ?').get(bikeId, day) !== undefined
}

export function book(db: DatabaseSync, bikeId: string, day: string, name: string): Booking {
  const { lastInsertRowid } = db.prepare('INSERT INTO bookings (bike_id, day, name) VALUES (?, ?, ?)').run(bikeId, day, name)
  return { id: Number(lastInsertRowid), bike_id: bikeId, day, name }
}
