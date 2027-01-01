import test from 'node:test'
import assert from 'node:assert/strict'
import { drinkHistory, summary, standard } from './src/lib/drinks.ts'

test('rolling calendar windows include today and exclude future dates', () => {
  const dates = ['2026-12-10','2026-12-11','2026-12-31','2027-01-01','2027-01-07','2027-01-07','2027-01-08']
  const s = summary(dates.map(date => ({ date, grams: standard })), '2027-01-07')
  assert.equal(s.week, 3)
  assert.equal(s.blank, 5)
  assert.equal(s.average, 1.25)
  assert.equal(s.days[6].drinks, 2)
})
test('fractional servings are summed before rounding', () => {
  const s = summary(Array(2).fill({ date:'2027-03-14', grams:19.725 }), '2027-03-15')
  assert.equal(s.week.toFixed(1), '2.9')
  assert.ok(s.days[5].drinks > 2)
})

import { logForPeople } from './src/lib/drinks.ts'
test('add for everyone by default, a subset or nobody', async () => {
  const people = [{ id: 2 }, { id: 8 }]
  for (const [excluded, expected] of [[[], [2,8]], [[2], [8]], [[2,8], []]]) {
    const calls = []
    await logForPeople(people, excluded, async id => calls.push(id))
    assert.deepEqual(calls, expected)
  }
})
test('keep successful saves separate from failed recipients', async () => {
  const { saved, failed } = await logForPeople([{ id: 2 }, { id: 8 }], [], async id => {
    if (id === 2) throw new Error('offline')
    return { id: 9 }
  })
  assert.deepEqual(failed, [{ id: 2 }])
  assert.deepEqual(saved.get(8), { id: 9 })
})

test('history groups a full seven calendar days across New Year without splitting a busy day', () => {
  const dates = ['2027-01-01', ...Array(14).fill('2026-12-31'), '2026-12-30', '2026-12-26', '2026-12-25']
  const drinks = dates.map((date, id) => ({ date, id }))
  const first = drinkHistory(drinks, '2027-01-01', 0)
  assert.deepEqual(first.groups.map(g => g.label), ['Today', 'Yesterday', '30.12.', '26.12.'])
  assert.deepEqual(first.groups[1].drinks, drinks.slice(1, 15))
  assert.equal(first.hasOlder, true)
  const next = drinkHistory(drinks, '2027-01-01', 1)
  assert.deepEqual(next.groups.map(g => g.label), ['25.12.'])
  assert.equal(next.hasOlder, false)
})
