import test from 'node:test'
import assert from 'node:assert/strict'
import { overnightBands } from './src/lib/overnights.ts'

test('overnights group only adjacent matching nights within each week', () => {
  const dates = ['02','03','04','05','06','07'].map(d => '2027-01-' + d)
  const weeks = [['','','','','', ...dates.slice(0,2)], [...dates.slice(2),'','','']]
  const locations = Object.fromEntries(dates.map(day => [day, 'Camp']))
  delete locations[dates[3]]
  locations[dates[5]] = 'Hut'
  assert.deepEqual(overnightBands(weeks[0], locations), [{ location: 'Camp', column: 6, length: 2 }])
  assert.deepEqual(overnightBands(weeks[1], locations), [
    { location: 'Camp', column: 1, length: 1 },
    { location: 'Camp', column: 3, length: 1 },
    { location: 'Hut', column: 4, length: 1 },
  ])
  assert.deepEqual(overnightBands(weeks[0], {}), [])
})
