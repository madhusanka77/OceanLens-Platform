// Loaded only for a PDF export. All calculations and drawing stay in the browser.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import {
  type Filter,
  type Row,
  type Insights,
  type RankBy,
  type HotBy,
  compareSpots,
  monthName,
  label,
  fmt,
  spotName,
} from './model'
type Report = {
  info: Insights
  rows: Row[]
  f: Filter
  profile: boolean
  stats: string[][]
  leaders: Insights['fleet']
  rank: RankBy
  spots: ReturnType<typeof compareSpots>
  metric: HotBy
  pair: number[]
  dataset: string
  partial: boolean
}
export async function createReport({
  info,
  rows,
  f,
  profile,
  stats,
  leaders,
  rank,
  spots,
  metric,
  pair,
  dataset,
  partial,
}: Report) {
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const ink = rgb(0.04, 0.12, 0.21),
    mint = rgb(0.21, 0.91, 0.81),
    teal = rgb(0.01, 0.44, 0.43),
    muted = rgb(0.27, 0.36, 0.44),
    pale = rgb(0.93, 0.96, 0.97),
    white = rgb(1, 1, 1)
  const title = profile ? rows[0].name : 'Fishing analytics'
  doc.setTitle('OceanLens | ' + title + ' | ' + label(f))
  doc.setAuthor('OceanLens')
  let page = doc.addPage([595, 842])
  const box = (x: number, y: number, w: number, h: number, color = pale) =>
    page.drawRectangle({ x, y: 842 - y - h, width: w, height: h, color })
  const supported = new Set(regular.getCharacterSet())
  function text(
    value: string,
    x: number,
    y: number,
    size = 10,
    color = ink,
    strong = false,
    max = 520,
  ) {
    const font = strong ? bold : regular
    let s = Array.from(value.replace(/\s+/g, ' '), (c) =>
      supported.has(c.codePointAt(0)!) ? c : '?',
    )
      .join('')
      .slice(0, 250)
    if (font.widthOfTextAtSize(s, size) > max) {
      while (s.length && font.widthOfTextAtSize(s + '...', size) > max) s = s.slice(0, -1)
      s += '...'
    }
    page.drawText(s, { x, y: 842 - y, size, color, font })
  }
  function frame(n: number) {
    box(0, 0, 595, 105, ink)
    text('OceanLens', 36, 29, 14, mint, true)
    text(
      partial ? 'PARTIAL SAMPLE' : profile ? 'VESSEL PROFILE' : 'ACTIVITY REPORT',
      390,
      29,
      9,
      white,
      true,
    )
    text(n === 1 ? title : 'Activity by month and location', 36, 62, 21, white, true)
    text('Sri Lanka EEZ  /  ' + label(f) + '  /  UTC  /  Apparent fishing', 36, 86, 10, white)
    box(36, 762, 523, 1)
    text(
      'Powered by Global Fishing Watch.  https://globalfishingwatch.org/  |  CC BY-NC 4.0',
      36,
      783,
      9,
      teal,
      true,
    )
    text(
      'Filtered and aggregated from ' +
        dataset +
        '  /  https://creativecommons.org/licenses/by-nc/4.0/',
      36,
      801,
      8,
      muted,
      false,
      464,
    )
    text(
      'Estimated event locations do not establish vessel tracks or illegal activity.',
      36,
      819,
      8,
      muted,
    )
    text(n + ' / 2', 530, 806, 10, ink, true)
  }
  function table(y: number, cols: number[], head: string[], list: string[][], height = 23) {
    box(36, y, 523, 22, ink)
    const cells = (row: string[], at: number, header: boolean) =>
      row.forEach((v, k) =>
        text(
          v,
          cols[k],
          at,
          9,
          header ? white : ink,
          header || k === 0,
          (cols[k + 1] ?? 559) - cols[k] - 7,
        ),
      )
    cells(head, y + 14, true)
    list.forEach((row, k) => {
      const top = y + 22 + k * height
      if (!(k % 2)) box(36, top, 523, height)
      cells(row, top + height / 2 + 3, false)
    })
  }
  frame(1)
  text(
    (partial ? 'Only ten sample records available.  ' : '') +
      'Flag filter: ' +
      (f.flag || 'All') +
      '   /   Search: ' +
      (f.q || 'All'),
    36,
    126,
    9,
    muted,
  )
  text(
    'Area (W, S, E, N): ' +
      (f.area ? f.area.map((v) => v.toFixed(4)).join(', ') : 'Full EEZ') +
      '    /    Vessel ID: ' +
      (f.vessel || 'All'),
    36,
    142,
    9,
    muted,
  )
  stats.forEach(([k, v], i) => {
    const x = 36 + i * 132
    box(x, 159, 127, 59)
    text(k, x + 9, 177, 9, muted)
    text(v, x + 9, 205, 16, ink, true, 112)
  })
  text('01   Seasonal activity', 36, 249, 14, ink, true)
  if (partial) {
    text('Seasonal rates are unavailable for a partial sample.', 36, 277, 10, muted)
  } else {
    table(
      264,
      [44, 191, 301, 370, 467],
      ['Season', 'Months', 'Days', 'Hours', 'Hours / day'],
      info.seasons.map((s) => [
        s.name,
        s.label,
        String(s.days),
        s.days ? fmt(s.hours, 2) : '—',
        s.rate === null ? '—' : fmt(s.rate, 2),
      ]),
    )
    text(
      'Rates use selected calendar days, including days with zero matching events. Dashes indicate no dates in range.',
      36,
      399,
      9,
      muted,
    )
    text(
      'January, February and December are grouped within 2025. One year of observations cannot establish a trend.',
      36,
      415,
      9,
      muted,
    )
  }
  const recent = [...rows].sort((a, b) => b.a - a.a).slice(0, 10)
  const by = { hours: 'event hours', count: 'events', days: 'active days' }[rank]
  text(profile ? '02   Recent events' : '02   Vessel rankings by ' + by, 36, 451, 14, ink, true)
  if (profile) {
    table(
      467,
      [44, 164, 253, 331],
      ['Start (UTC)', 'Hours', 'Latitude', 'Longitude'],
      recent.map((r) => [
        new Date(r.start).toISOString().slice(0, 16).replace('T', ' '),
        fmt(r.hours, 2),
        r.position.lat.toFixed(4) + '°',
        r.position.lon.toFixed(4) + '°',
      ]),
    )
  } else {
    table(
      467,
      [44, 234, 295, 365, 459],
      ['Vessel', 'Flag', 'Events', 'Hours', 'Active days'],
      leaders
        .slice(0, 7)
        .map((g) => [
          g.entry.name,
          g.entry.flag || '—',
          fmt(g.count),
          fmt(g.hours, 2),
          fmt(g.days),
        ]),
    )
    if (!leaders.length) text('No known vessel IDs in this selection.', 44, 510, 10, muted)
  }
  text(
    profile
      ? 'Up to ten events shown. Original starts are shown with hours clipped to the filter. Export CSV for all records.'
      : 'Up to seven known vessel IDs shown. Active days count distinct UTC dates with matching activity.',
    36,
    740,
    9,
    muted,
  )
  page = doc.addPage([595, 842])
  frame(2)
  text('03   Monthly history', 36, 136, 14, ink, true)
  const top = Math.max(...info.months.map((m) => m.hours))
  table(
    154,
    [44, 147, 220, 301, 419],
    ['Month', 'Events', 'Hours', 'Relative hours', 'Selected dates'],
    info.months.map((m) => [monthName(m.m), fmt(m.rows.length), fmt(m.hours, 2), '', m.title]),
    21,
  )
  info.months.forEach((m, i) => {
    if (top && m.hours) box(301, 183 + 21 * i, (101 * m.hours) / top, 6, teal)
  })
  text(
    'An event can overlap two months. Its hours are split at midnight UTC. The range total counts each event once.',
    36,
    450,
    9,
    muted,
  )
  const [a, b] = pair.map((k) => info.periods[k])
  text('04   Hotspot comparison', 36, 488, 14, ink, true)
  if (spots.length) {
    text(
      'Largest absolute changes in ' +
        (metric === 'events' ? 'event counts' : 'event hours') +
        ' per 0.5° cell. Periods may differ in length.',
      36,
      509,
      9,
      muted,
    )
    const d = metric === 'events' ? 0 : 2
    table(
      524,
      [44, 219, 350, 481],
      ['Cell center', a.title, b.title, 'Change'],
      spots
        .slice(0, 8)
        .map((c) => [
          spotName(c.box),
          fmt(c.first, d),
          fmt(c.second, d),
          (c.delta > 0 ? '+' : '') + fmt(c.delta, d),
        ]),
    )
  } else {
    text(
      partial
        ? 'Hotspot comparisons require complete monthly data.'
        : !a
          ? 'Select at least two calendar days to compare hotspots.'
          : 'No matching activity in ' + a.title + ' or ' + b.title + '.',
      36,
      517,
      10,
      muted,
    )
  }
  const bytes = await doc.save()
  const link = document.createElement('a')
  link.download =
    'OceanLens-' +
    (profile ? 'vessel-' + f.vessel.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12) : 'analytics') +
    '-' +
    f.from +
    '_' +
    f.to +
    '.pdf'
  link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
