export type Entry = {
  id: string
  name: string
  vessel_id: string | null
  flag: string | null
  position: { lon: number; lat: number }
  start: string
  end: string
}
export type Row = Entry & { a: number; b: number; hours: number }
export type Payload = {
  partial: boolean
  events: Entry[]
  source: 'database' | 'sample'
  synced_at: string | null
  dataset: string
  total_matching_events: number
}
export type Bounds = [number, number, number, number]
export type Filter = {
  area?: Bounds
  from: string
  to: string
  q: string
  flag: string
  vessel: string
}
export const initial: Filter = { from: '2025-01-01', to: '2025-01-31', q: '', flag: '', vessel: '' }
export const day = 86400000
export const fmt = (n: number, precision = 0) =>
  n.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision })
export const dateText = (s: string) =>
  new Date(s).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
export const label = (f: Filter) =>
  dateText(f.from) + (f.to === f.from ? '' : ' – ' + dateText(f.to)) + ', 2025'
export const vesselKey = (e: Entry) => e.vessel_id || 'missing:' + e.id
export function filterRows(events: Entry[], f: Filter) {
  const from = Date.parse(f.from),
    to = Date.parse(f.to) + day
  const q = f.q.trim().replace(/\s+/g, ' ').toLowerCase()
  const rows: Row[] = []
  for (const e of events) {
    const a = Math.max(from, Date.parse(e.start)),
      b = Math.min(to, Date.parse(e.end))
    if (
      b <= a ||
      (f.area && !contains(f.area, e.position.lon, e.position.lat)) ||
      (f.flag && f.flag !== (e.flag || 'Unknown')) ||
      (f.vessel && vesselKey(e) !== f.vessel)
    )
      continue
    if (
      q &&
      !(e.name + ' ' + (e.vessel_id ?? '') + ' ' + e.id)
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .includes(q)
    )
      continue
    rows.push({ ...e, a, b, hours: (b - a) / 3600000 })
  }
  return rows
}
export function vessels(rows: Row[]) {
  const groups = new Map<string, { entry: Row; count: number; hours: number }>()
  for (const e of rows) {
    if (!e.vessel_id) continue
    const k = vesselKey(e),
      v = groups.get(k) ?? { entry: e, count: 0, hours: 0 }
    v.count++
    v.hours += e.hours
    groups.set(k, v)
  }
  return [...groups.values()].sort((x, y) => y.hours - x.hours)
}
export function daily(rows: Row[], f: Filter) {
  const t = Date.parse(f.from)
  const bins = Array.from({ length: 1 + (Date.parse(f.to) - t) / day }, (_, i) => ({
    date: t + i * day,
    ids: new Set<string>(),
    events: 0,
    hours: 0,
  }))
  for (const r of rows) {
    for (let k = Math.floor((r.a - t) / day); k < bins.length && bins[k].date < r.b; k++) {
      const b = bins[k]
      if (r.vessel_id) b.ids.add(r.vessel_id)
      b.events++
      b.hours += (Math.min(b.date + day, r.b) - Math.max(r.a, b.date)) / 3600000
    }
  }
  return bins.map((b) => ({
    date: b.date,
    events: b.events,
    vessels: b.ids.size,
    hours: b.hours,
    avg: b.events ? b.hours / b.events : 0,
  }))
}
export function download(rows: Row[], f: Filter) {
  const lines = [
    [
      'event_id',
      'vessel',
      'vessel_id',
      'flag',
      'start_utc',
      'end_utc',
      'latitude',
      'longitude',
      'hours_in_filter',
      'source',
      'license',
    ],
    ...rows.map((r) => [
      r.id,
      r.name,
      r.vessel_id,
      r.flag,
      r.start,
      r.end,
      r.position.lat,
      r.position.lon,
      r.hours.toFixed(5),
      'Powered by Global Fishing Watch. https://globalfishingwatch.org/',
      'https://creativecommons.org/licenses/by-nc/4.0/',
    ]),
  ]
  saveCsv('OceanLens-' + f.from + '_' + f.to + '.csv', lines)
}
export function saveCsv(filename: string, lines: unknown[][]) {
  const clean = (value: unknown) => {
    const raw = String(value ?? '')
    const safe = typeof value === 'string' && /^\s*[=+@-]/.test(raw) ? "'" + raw : raw
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob(['\ufeff' + lines.map((row) => row.map(clean).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    }),
  )
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1500)
}

// A fixed, half-open grid ensures a boundary event belongs to only one cell.
export function contains([w, s, e, n]: Bounds, lon: number, lat: number) {
  return lon >= w && lon < e && lat >= s && lat < n
}
export function spotName([w, s, e, n]: Bounds) {
  const coord = (a: number, x: string, y: string) => Math.abs(a).toFixed(2) + '°' + (a >= 0 ? x : y)
  return coord((s + n) / 2, 'N', 'S') + ' ' + coord((w + e) / 2, 'E', 'W')
}
export type Spot = { id: string; box: Bounds; events: number; hours: number; ships: Set<string> }
export function hotspots(rows: Row[], order: 'events' | 'hours') {
  const grid = new Map<string, Spot>()
  for (const r of rows) {
    const w = Math.floor(r.position.lon * 2) / 2,
      s = Math.floor(r.position.lat * 2) / 2,
      id = w + ',' + s
    const cell: Spot = grid.get(id) ?? {
      id,
      box: [w, s, w + 0.5, s + 0.5],
      events: 0,
      hours: 0,
      ships: new Set(),
    }
    cell.events++
    cell.hours += r.hours
    if (r.vessel_id) cell.ships.add(r.vessel_id)
    grid.set(id, cell)
  }
  return [...grid.values()].sort(
    (a, b) =>
      b[order] - a[order] || b.events - a.events || b.hours - a.hours || a.id.localeCompare(b.id),
  )
}

export type Month = {
  month: number
  dataset: string
  synced_at: string
  events: number
  vessels: number
  hours: number
  stored: number
}
export const names = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
export const year = names.map((_, i) => i + 1)
export const monthName = (m: number) => names[m - 1]
export const monthRange = (m: number) => ({
  from: new Date(Date.UTC(2025, m - 1, 1)).toISOString().slice(0, 10),
  to: new Date(Date.UTC(2025, m, 0)).toISOString().slice(0, 10),
})
export function monthsIn(from: string, to: string) {
  return year.filter((m) => m >= Number(from.slice(5, 7)) && m <= Number(to.slice(5, 7)))
}
export function rangeIssue(from: string, to: string, saved: Month[]) {
  if (!from || !to || from > to || from < '2025-01-01' || to > '2025-12-31')
    return 'Choose a valid date range within 2025.'
  const requested = monthsIn(from, to)
  const available = saved.filter((r) => requested.includes(r.month))
  const gaps = requested.filter((m) => !available.some((r) => m === r.month))
  if (gaps.length)
    return 'Sync these months first — ' + gaps.map((m) => monthName(m).slice(0, 3)).join(', ') + '.'
  if (new Set(available.map((m) => m.dataset)).size > 1)
    return 'These months use different data versions. Refresh them before combining.'
  return ''
}
export function mergeMonths(pages: Payload[]): Payload {
  if (!pages.length) throw Error('No saved months for these dates.')
  if (pages.length === 1) return pages[0]
  if (new Set(pages.map((p) => p.dataset)).size !== 1)
    throw Error('Refresh these months to use one dataset version.')
  const unique = new Map<string, Entry>()
  for (const page of pages) {
    for (const event of page.events) {
      const old = unique.get(event.id)
      if (
        old &&
        (old.vessel_id !== event.vessel_id ||
          Date.parse(old.start) !== Date.parse(event.start) ||
          Date.parse(old.end) !== Date.parse(event.end))
      )
        throw Error('Conflicting event versions. Refresh the selected months.')
      if (!old) unique.set(event.id, event)
    }
  }
  return {
    ...pages[0],
    events: Array.from(unique.values()),
    synced_at: pages.map((p) => p.synced_at!).sort()[0],
    total_matching_events: unique.size,
  }
}
export function change(current: number, base: number) {
  if (!base) return current ? 'No baseline' : '0.0%'
  const n = (100 * (current - base)) / base
  return (n > 0 ? '+' : '') + fmt(n, 1) + '%'
}
export function monthlyCsv(saved: Month[]) {
  saveCsv('OceanLens-2025-months.csv', [
    [
      'month',
      'events',
      'unique_vessels',
      'event_hours',
      'avg_hours',
      'dataset',
      'saved_utc',
      'source',
      'license',
    ],
    ...saved.map((m) => [
      monthRange(m.month).from.slice(0, 7),
      m.events,
      m.vessels,
      m.hours.toFixed(5),
      m.events ? (m.hours / m.events).toFixed(5) : '',
      m.dataset,
      m.synced_at,
      'Powered by Global Fishing Watch. https://globalfishingwatch.org/',
      'https://creativecommons.org/licenses/by-nc/4.0/',
    ]),
  ])
}

// All inputs have already been deduplicated, filtered and clipped in UTC.
export type RankBy = 'hours' | 'count' | 'days'
export type HotBy = 'events' | 'hours'
export function segment(rows: Row[], a: number, b: number) {
  const subset: Row[] = []
  let hours = 0
  for (const row of rows) {
    if (row.b <= a || row.a >= b) continue
    const start = Math.max(a, row.a),
      end = Math.min(b, row.b)
    const h = (end - start) / 3600000
    hours += h
    subset.push(start === row.a && end === row.b ? row : { ...row, a: start, b: end, hours: h })
  }
  const start = new Date(a).toISOString().slice(0, 10),
    end = new Date(b - day).toISOString().slice(0, 10)
  return {
    rows: subset,
    days: (b - a) / day,
    hours,
    title: dateText(start) + (start === end ? '' : ' – ' + dateText(end)),
  }
}
export function insights(rows: Row[], f: Filter) {
  const start = Date.parse(f.from),
    end = Date.parse(f.to) + day
  const months = monthsIn(f.from, f.to).map((m) => ({
    m,
    ...segment(
      rows,
      Math.max(start, Date.UTC(2025, m - 1, 1)),
      Math.min(end, Date.UTC(2025, m, 1)),
    ),
  }))
  const seasons = [
    { name: 'Northeast monsoon', label: 'Jan–Feb + Dec', ids: [1, 2, 12] },
    { name: 'First inter-monsoon', label: 'Mar–Apr', ids: [3, 4] },
    { name: 'Southwest monsoon', label: 'May–Sep', ids: [5, 6, 7, 8, 9] },
    { name: 'Second inter-monsoon', label: 'Oct–Nov', ids: [10, 11] },
  ].map((s) => {
    const ms = months.filter((m) => s.ids.includes(m.m))
    const days = ms.reduce((n, m) => n + m.days, 0)
    const hours = ms.reduce((n, m) => n + m.hours, 0)
    return { ...s, days, hours, rate: days ? hours / days : null }
  })
  const active = new Map<string, Set<number>>()
  const dates = new Set<number>()
  for (const r of rows) {
    const d = r.vessel_id ? (active.get(r.vessel_id) ?? new Set<number>()) : undefined
    if (d && r.vessel_id) active.set(r.vessel_id, d)
    for (let k = Math.floor(r.a / day); k * day < r.b; k++) {
      d?.add(k)
      dates.add(k)
    }
  }
  const fleet = vessels(rows).map((g) => ({ ...g, days: active.get(g.entry.vessel_id!)!.size }))
  const split = start + Math.ceil((end - start) / (2 * day)) * day
  const periods =
    months.length > 1
      ? months
      : split < end
        ? [segment(rows, start, split), segment(rows, split, end)]
        : []
  return {
    months,
    seasons,
    fleet,
    periods,
    active: dates.size,
    hours: rows.reduce((n, r) => n + r.hours, 0),
  }
}
export type Insights = ReturnType<typeof insights>
export function ranked(fleet: Insights['fleet'], metric: RankBy) {
  return [...fleet].sort(
    (a, b) =>
      b[metric] - a[metric] ||
      b.hours - a.hours ||
      a.entry.vessel_id!.localeCompare(b.entry.vessel_id!),
  )
}
export function compareSpots(a: Row[], b: Row[], metric: HotBy) {
  const cells = new Map<string, { id: string; box: Bounds; first: number; second: number }>()
  for (const [field, rows] of [
    ['first', a],
    ['second', b],
  ] as const) {
    for (const spot of hotspots(rows, metric)) {
      const point = cells.get(spot.id) ?? { id: spot.id, box: spot.box, first: 0, second: 0 }
      point[field] = spot[metric]
      cells.set(spot.id, point)
    }
  }
  return [...cells.values()]
    .map((s) => ({ ...s, delta: s.second - s.first }))
    .sort(
      (a, b) =>
        Math.abs(b.delta) - Math.abs(a.delta) || b.second - a.second || a.id.localeCompare(b.id),
    )
}
export function intersectCell(box: Bounds, area?: Bounds): Bounds {
  if (!area) return box
  return [
    Math.max(box[0], area[0]),
    Math.max(box[1], area[1]),
    Math.min(box[2], area[2]),
    Math.min(box[3], area[3]),
  ]
}
