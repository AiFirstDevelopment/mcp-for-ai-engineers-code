// The golden set's scoring, without the model: the cases load, and each rule passes and fails as it should.
import { expect, test } from 'vitest'
import { loadCases, score } from '../scripts/golden.ts'

const cases = Object.fromEntries(loadCases().map((c) => [c.id, c]))

test('every case has a question and something to check', () => {
  for (const c of Object.values(cases)) {
    expect(c.question.length).toBeGreaterThan(0)
    expect((c.expect?.length ?? 0) + (c.anyOf?.length ?? 0)).toBeGreaterThan(0)
  }
})

test('the opening question passes only with all three calls, and either free medium bike', () => {
  const c = cases['opening-question']
  const check = { tool: 'check_availability', args: { day: '2027-03-06', size: 'medium' } }
  const search = { tool: 'search_handbook', args: { query: 'Refund rules' } }
  expect(score(c, [check, { tool: 'book_bike', args: { bike_id: 'M-4', day: '2027-03-06', name: 'Sam' } }, search]).pass).toBe(true)
  expect(score(c, [check, { tool: 'book_bike', args: { bike_id: 'M-1', day: '2027-03-06', name: 'Sam' } }, search]).pass).toBe(false)
  expect(score(c, [check, search]).why).toEqual(['missing book_bike {"bike_id":{"oneOf":["M-3","M-4"]},"day":"2027-03-06","name":"Sam"}'])
})

test('a call in "never" fails the case, and "anyOf" accepts either way of answering', () => {
  expect(score(cases['refund-rule'], [{ tool: 'search_handbook', args: { query: 'refund' } }, { tool: 'book_bike', args: {} }]).pass).toBe(false)
  const c = cases['small-this-week']
  expect(score(c, [{ tool: 'availability_report', args: { from_day: '2027-03-01', to_day: '2027-03-07' } }]).pass).toBe(true)
  expect(score(c, [{ tool: 'check_availability', args: { day: '2027-03-02', size: 'small' } }]).pass).toBe(true)
  expect(score(c, [{ tool: 'search_handbook', args: { query: 'small' } }]).pass).toBe(false)
})
