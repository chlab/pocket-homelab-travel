import { addDays } from './format.ts'

export const standard = 13.45
export type Serving = { label: string; ml: number; abv: number }
export type Drink = Serving & { id: number; date: string; grams: number }
export type Tracker = { id: number; name: string; drinks: Drink[] }

export function summary(entries: Pick<Drink, 'date' | 'grams'>[], today: string) {
  const start = addDays(today, -27)
  const totals = new Map<string, number>()
  let grams = 0
  for (const d of entries) {
    if (d.date < start || d.date > today) continue
    totals.set(d.date, (totals.get(d.date) || 0) + d.grams)
    grams += d.grams
  }
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6)
    return { date, drinks: (totals.get(date) || 0) / standard }
  })
  const week = days.reduce((sum, d) => sum + d.drinks, 0)
  return { week, days, average: grams / standard / 4, blank: days.filter(d => !d.drinks).length }
}

export async function logForPeople(people: Tracker[], excluded: number[], send: (id: number) => Promise<Drink>) {
  const targets = people.filter(p => !excluded.includes(p.id))
  const results = await Promise.allSettled(targets.map(p => send(p.id)))
  const saved = new Map<number, Drink>()
  const failed: Tracker[] = []
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') saved.set(targets[i].id, result.value)
    else failed.push(targets[i])
  })
  return { saved, failed }
}

export function drinkHistory(entries: Drink[], today: string, page: number) {
  const end = addDays(today, -7 * page)
  const start = addDays(end, -6)
  const yesterday = addDays(today, -1)
  const groups = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(end, -i)
    const label = date === today ? 'Today' : date === yesterday ? 'Yesterday'
      : date.slice(8) + '.' + date.slice(5, 7) + '.'
    return { date, label, drinks: entries.filter(d => d.date === date) }
  }).filter(group => group.drinks.length)
  return { start, end, groups, hasOlder: entries.some(d => d.date < start) }
}
