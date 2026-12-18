// Run via npm test with Node 22.13+.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daily, filterRows, initial, vessels, hotspots, spotName, contains } from '../src/model.ts'
const row = {
  id: 'first',
  vessel_id: 'abc',
  name: 'Sample   Boat',
  flag: 'LKA',
  start: '2024-12-31T21:30:00Z',
  end: '2025-01-02T02:00:00Z',
  position: { lat: 7, lon: 81 },
}
test('clips UTC overlap, allocating hours across midnight', () => {
  const entries = filterRows([row], initial)
  assert.equal(entries[0].hours, 26)
  const bins = daily(entries, initial)
  assert.deepEqual(
    bins.slice(0, 3).map((d) => d.hours),
    [24, 2, 0],
  )
  assert.equal(bins.length, 31)
})
test('day, search, flag and id selection', () => {
  const f = { ...initial, from: '2025-01-02', to: '2025-01-02', q: 'sample boat', flag: 'LKA' }
  assert.equal(filterRows([row], f)[0].hours, 2)
  assert.equal(filterRows([row], { ...f, flag: 'IND' }).length, 0)
  assert.equal(filterRows([row], { ...f, vessel: 'abc', q: 'abc' }).length, 1)
  assert.equal(filterRows([row], { ...f, vessel: 'def' }).length, 0)
})
test('unique vessel totals, empty dates and missing IDs', () => {
  const rows = filterRows(
    [row, { ...row, id: 'second' }, { ...row, id: 'third', vessel_id: null }],
    initial,
  )
  assert.equal(vessels(rows).length, 1)
  assert.equal(vessels(rows)[0].count, 2)
  assert.equal(daily([], initial)[0].avg, 0)
})

test('geographic filters include south and west edges only and compose with time and vessel', () => {
  const area = [81, 7, 81.5, 7.5]
  assert.equal(contains(area, 81, 7), true)
  assert.equal(contains(area, 81.5, 7), false)
  assert.equal(contains(area, 81, 7.5), false)
  assert.equal(contains(area, 80.99999, 7), false)
  assert.equal(spotName(area), '7.25°N 81.25°E')
  const events = [
    row,
    { ...row, id: 'outside', position: { lon: 81.5, lat: 7 } },
    { ...row, id: 'other', vessel_id: 'def' },
  ]
  const records = filterRows(events, { ...initial, from: '2025-01-02', area, vessel: 'abc' })
  assert.deepEqual(
    records.map((e) => [e.id, e.hours]),
    [['first', 2]],
  )
})
test('hotspots rank by event count and time, using each known vessel once per cell', () => {
  const short = { ...row, end: '2025-01-01T01:00:00Z', position: { lat: 7, lon: 81.5 } }
  const entries = filterRows(
    [row, { ...short, id: '2' }, { ...short, id: '3' }, { ...short, id: '4', vessel_id: null }],
    initial,
  )
  const byCount = hotspots(entries, 'events')
  assert.equal(byCount.length, 2)
  assert.deepEqual(byCount[0].box, [81.5, 7, 82, 7.5])
  assert.deepEqual([byCount[0].events, byCount[0].hours, byCount[0].ships.size], [3, 3, 1])
  assert.equal(hotspots(entries, 'hours')[0].hours, 26)
  assert.deepEqual(hotspots([], 'events'), [])
})
test('every grid cell reproduces its totals when used as an area filter', () => {
  const data = [0, 0.49, 0.5, 0.51, 1, 1.5].map((d, i) => ({
    ...row,
    id: String(i),
    position: { lon: 81 + d, lat: 7 + d },
  }))
  const cells = hotspots(filterRows(data, initial), 'hours')
  assert.equal(
    cells.reduce((n, c) => n + c.events, 0),
    data.length,
  )
  for (const c of cells) {
    const entries = filterRows(data, { ...initial, area: c.box })
    assert.equal(entries.length, c.events)
    assert.equal(
      entries.reduce((n, e) => n + e.hours, 0),
      c.hours,
    )
  }
})

import { monthRange, monthsIn, year, rangeIssue, mergeMonths, change } from '../src/model.ts'
const history = year.map((month) => ({ month, dataset: 'v5', synced_at: '2026-01-01' }))
test('UTC months include December, February and a year of 365 days', () => {
  assert.deepEqual(monthRange(2), { from: '2025-02-01', to: '2025-02-28' })
  assert.equal(monthRange(12).to, '2025-12-31')
  assert.equal(daily([], { ...initial, to: '2025-12-31' }).length, 365)
  assert.deepEqual(monthsIn('2025-07-31', '2025-09-01'), [7, 8, 9])
})
test('missing snapshots and mixed versions block incomplete date ranges', () => {
  assert.equal(rangeIssue(initial.from, '2025-12-31', history), '')
  assert.match(rangeIssue(initial.from, '2025-03-31', [history[0], history[2]]), /Feb/)
  assert.match(
    rangeIssue(initial.from, '2025-02-01', [history[0], { ...history[1], dataset: 'v4' }]),
    /versions/,
  )
  assert.match(rangeIssue('2025-02-01', '2025-01-31', history), /valid/)
})
test('a multi-month event contributes one event and its overlapping hours exactly once', () => {
  const event = { ...row, start: '2025-01-31T23:00:00Z', end: '2025-02-01T03:00:00Z' }
  const pages = history.slice(0, 2).map((m) => ({ ...m, events: [event] }))
  const merged = mergeMonths(pages)
  assert.equal(merged.events.length, 1)
  const f = { ...initial, to: '2025-02-01' }
  const rows = filterRows(merged.events, f)
  assert.equal(rows[0].hours, 4)
  assert.deepEqual(
    daily(rows, f)
      .slice(-2)
      .map((d) => d.hours),
    [1, 3],
  )
  assert.throws(
    () => mergeMonths([pages[0], { ...pages[1], events: [{ ...event, vessel_id: 'other' }] }]),
    /Conflicting/,
  )
})
test('baseline zero avoids infinite percentage change', () => {
  assert.equal(change(5, 0), 'No baseline')
  assert.equal(change(0, 0), '0.0%')
  assert.equal(change(8, 10), '-20.0%')
  assert.equal(change(12, 8), '+50.0%')
})

import { distance, ring, meanReading, direction, compass, pearson } from '../src/marineModel.ts'
test('sampling radius is geodesic and closes the polygon', () => {
  const point = { lat: 5.5, lon: 80.5 }
  assert.equal(distance(point, point), 0)
  for (const km of [50, 100, 150, 200]) {
    const circle = ring(point, km)
    assert.deepEqual(circle[0], circle.at(-1))
    for (const [lon, lat] of circle) assert(Math.abs(distance(point, { lon, lat }) - km) < 1e-6)
  }
})
test('temperature gaps are excluded separately from wave and wind data', () => {
  const mean = meanReading([
    [null, 1, 2, 3, 0, 2, 3, 0],
    [28, 3, 2, 3, 0, 2, 3, 0],
  ])
  assert.deepEqual(mean, [28, 2, 2, 3, 0, 2, 3, 0])
  assert.equal(compass(direction(mean, 2)), 'N 0°')
  assert.equal(compass(direction(mean, 3)), 'E 90°')
  assert.equal(direction([0, 0, 0, 0, 0, 0, 0, 0], 2), null)
  assert.equal(meanReading([[null, 1, 1, 1, 0, 1, 1, 0]])[0], null)
})
test('correlation keeps pairs and excludes gaps, short series and constants', () => {
  const xs = [0, 1, 2, 3, null, 5, 6, 7]
  const ys = [7, 6, 5, 4, 99, 2, 1, 0]
  assert.deepEqual(pearson(xs, ys), { n: 7, r: -1 })
  assert.equal(pearson(xs, xs).r, 1)
  assert.equal(pearson(xs, ys.slice(0, 7)).r, null)
  assert.equal(
    pearson(
      xs,
      ys.map(() => 2),
    ).r,
    null,
  )
})

import { insights, ranked, compareSpots, intersectCell } from '../src/model.ts'
test('calendar year, inactive days and disjoint northeast months', () => {
  const full = { ...initial, to: '2025-12-31' }
  const entries = filterRows(
    [row, { ...row, id: 'winter', start: '2025-12-31T23:00:00Z', end: '2026-01-01T01:00:00Z' }],
    full,
  )
  const a = insights(entries, full)
  assert.deepEqual(
    a.seasons.map((s) => s.days),
    [90, 61, 153, 61],
  )
  assert.equal(a.seasons[0].rate, 27 / 90)
  assert.equal(a.active, 3)
  assert.equal(a.months[11].hours, 1)
  assert.equal(a.periods.length, 12)
})
test('clip a crossing event for a two-month comparison and preserve total duration', () => {
  const f = { ...initial, from: '2025-04-30', to: '2025-05-01' }
  const a = insights(
    filterRows([{ ...row, start: '2025-04-30T23:00Z', end: '2025-05-01T04:00Z' }], f),
    f,
  )
  assert.deepEqual(
    a.seasons.map((s) => s.rate),
    [null, 1, 4, null],
  )
  const [x, y] = a.periods
  assert.equal(x.hours + y.hours, a.hours)
  assert.equal(a.fleet[0].count, 1)
  assert.equal(compareSpots(x.rows, y.rows, 'hours')[0].delta, 3)
  assert.equal(compareSpots(x.rows, y.rows, 'events')[0].delta, 0)
})
test('rank by active days, exclude unknown IDs and avoid counting midnight twice', () => {
  const rows = filterRows(
    [
      row,
      { ...row, id: 'new', vessel_id: 'zzz', start: '2025-01-01', end: '2025-01-02' },
      { ...row, id: 'x', vessel_id: null },
    ],
    initial,
  )
  const a = insights(rows, initial)
  assert.deepEqual(
    ranked(a.fleet, 'days').map((r) => r.days),
    [2, 1],
  )
  assert.equal(a.periods[0].days, 16)
  assert.equal(a.periods[1].days, 15)
  assert.equal(insights([], { ...initial, to: initial.from }).periods.length, 0)
})
test('include disappeared and newly active cells and preserve selected bounds', () => {
  const a = filterRows([row], initial),
    b = filterRows([{ ...row, position: { lat: 6, lon: 80 } }], initial)
  assert.deepEqual(
    compareSpots(a, b, 'events').map((x) => x.delta),
    [1, -1],
  )
  assert.deepEqual(intersectCell([80, 6, 80.5, 6.5], [79, 6.1, 80.3, 7]), [80, 6.1, 80.3, 6.5])
})
