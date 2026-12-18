import { useMemo, useState, type ReactNode } from 'react'
import {
  FileDown,
  ArrowUpRight,
  ArrowLeft,
  ChevronRight,
  ArrowLeftRight,
  CalendarDays,
} from 'lucide-react'
import {
  Bounds,
  Filter,
  Payload,
  Row,
  RankBy,
  HotBy,
  insights,
  compareSpots,
  ranked,
  fmt,
  spotName,
  monthName,
  intersectCell,
  initial,
} from './model'
import './insights.css'

const ranks = { hours: 'Hours', count: 'Events', days: 'Active days' }
const metrics = { hours: 'Hours', events: 'Events' }
function Modes<T extends string>({
  items,
  on,
  set,
}: {
  items: Record<T, string>
  on: T
  set: (t: T) => void
}) {
  return (
    <div className="switch">
      {(Object.keys(items) as T[]).map((t) => (
        <button
          key={t}
          aria-pressed={on === t}
          className={on === t ? 'on' : ''}
          onClick={() => set(t)}
        >
          {items[t]}
        </button>
      ))}
    </div>
  )
}
const width = (n: number, peak: number) => ({ width: (peak ? (100 * n) / peak : 0) + '%' })
export function InsightsPanel({
  rows,
  f,
  data,
  pick,
  profile,
  yearReady,
  apply,
  locate,
  back,
  map,
  trend,
}: {
  rows: Row[]
  f: Filter
  data: Payload
  pick: (id: string) => void
  profile: boolean
  yearReady: boolean
  apply: (f: Filter) => void
  locate: (b: Bounds) => void
  back: () => void
  map: ReactNode
  trend: ReactNode
}) {
  const info = useMemo(() => insights(rows, f), [rows, f])
  const { months, seasons, fleet, periods, active, hours } = info
  const [rank, sort] = useState<RankBy>('hours'),
    [metric, measure] = useState<HotBy>('hours')
  const [pair, setPair] = useState([0, periods.length - 1])
  const [i, j] = pair
  const [busy, working] = useState(false),
    [error, fail] = useState('')
  const leaders = useMemo(() => ranked(fleet, rank), [fleet, rank])
  const full = f.from === initial.from && f.to === '2025-12-31'
  const vessel = profile ? (rows[0] ?? data.events.find((r) => r.vessel_id === f.vessel)) : null
  const peak = Math.max(...seasons.map((s) => s.rate ?? 0))
  const maxMonth = Math.max(...months.map((m) => m.hours))
  const comparison = !data.partial && periods.length > 1
  const spots = useMemo(
    () => (comparison ? compareSpots(periods[i].rows, periods[j].rows, metric) : []),
    [comparison, periods, i, j, metric],
  )
  const d = metric === 'hours' ? 2 : 0
  const stats = [
    ['Fishing events', fmt(rows.length)],
    profile ? ['Flag', vessel?.flag || 'Unknown'] : ['Unique vessels', fmt(fleet.length)],
    ['Event hours', fmt(hours, 2)],
    ['Active days', fmt(active)],
  ]
  async function download() {
    working(true)
    fail('')
    try {
      const { createReport } = await import('./report')
      await createReport({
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
        dataset: data.dataset,
        partial: data.partial,
      })
    } catch {
      fail('Could not create the PDF. Refresh the page and try again.')
    } finally {
      working(false)
    }
  }
  return (
    <div className="insights">
      <div className="ins-head">
        {profile ? (
          <div>
            <button className="link" onClick={back}>
              <ArrowLeft />
              Vessel directory
            </button>
            <h2>{vessel?.name || 'Selected vessel'}</h2>
            <small>{f.vessel}</small>
          </div>
        ) : (
          <div>
            <h2>Activity summary</h2>
            <small>
              {data.partial ? 'Partial sample' : full ? 'Full year · 2025' : 'Selected dates'} ·
              Current filters
            </small>
          </div>
        )}
        <div className="ins-controls">
          {!full && yearReady && (
            <button onClick={() => apply({ ...f, from: initial.from, to: '2025-12-31' })}>
              <CalendarDays />
              Full year
            </button>
          )}
          <button className="primary pdf-save" disabled={busy || !rows.length} onClick={download}>
            <FileDown />
            {busy ? 'Preparing…' : 'Download PDF'}
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {!rows.length ? (
        <section className="panel message">
          <h2>No matching events</h2>
          <p>Try a wider date range or clear the search, flag and area filters.</p>
          <button onClick={() => apply({ ...f, q: '', flag: '', area: undefined })}>
            Clear filters
          </button>
        </section>
      ) : (
        <>
          <div className="panel ins-stats">
            {stats.map(([title, value]) => (
              <div key={title}>
                <small>{title}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          {profile && (
            <div className="panels">
              {map}
              <div className="analysis">
                {trend}
                <section className="panel ins-history">
                  <div className="panelhead">
                    <h2>Activity history</h2>
                    <small>Event hours</small>
                  </div>
                  <div className="ins-months">
                    {months.map((m) => (
                      <div
                        key={m.m}
                        title={
                          m.title +
                          ' · ' +
                          fmt(m.hours, 2) +
                          ' hours · ' +
                          fmt(m.rows.length) +
                          ' events'
                        }
                      >
                        <small>{fmt(m.hours, 1)}</small>
                        <div>
                          <i
                            style={{ height: (maxMonth ? (100 * m.hours) / maxMonth : 0) + '%' }}
                          />
                        </div>
                        {monthName(m.m).slice(0, 3)}
                      </div>
                    ))}
                  </div>
                  <p className="ins-note">
                    Monthly overlap in UTC · See the event log below for individual times.
                  </p>
                </section>
              </div>
            </div>
          )}
          <div className={'ins-grid' + (profile ? ' ins-single' : '')}>
            <section className="panel ins-season">
              <div className="panelhead">
                <h2>Seasonal activity</h2>
                <small>Hours per day</small>
              </div>
              {data.partial ? (
                <p className="ins-note">
                  Select Database to compare seasons using complete saved months.
                </p>
              ) : (
                <>
                  <div className="ins-seasons">
                    {seasons.map((s) => (
                      <div key={s.name} className={s.days ? '' : 'ins-missing'}>
                        <div className="between">
                          <b>{s.name}</b>
                          <strong>{s.rate === null ? '—' : fmt(s.rate, 2)}</strong>
                        </div>
                        <div className="ins-track">
                          <i style={width(s.rate ?? 0, peak)} />
                        </div>
                        <div className="between">
                          <small>{s.label}</small>
                          <small>
                            {s.days
                              ? fmt(s.hours, 1) +
                                ' h · ' +
                                s.days +
                                (s.days === 1 ? ' day' : ' days')
                              : 'Outside range'}
                          </small>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="ins-note">
                    Averages include days with no matching events. Only selected dates in 2025
                    contribute.
                  </p>
                </>
              )}
            </section>
            {!profile && (
              <section className="panel ins-ranking">
                <div className="panelhead">
                  <h2>Vessel rankings</h2>
                  <Modes items={ranks} on={rank} set={sort} />
                </div>
                {leaders.slice(0, 7).map((g, k) => (
                  <button
                    className="ins-rank"
                    key={g.entry.vessel_id}
                    title={g.entry.name + ' · ' + g.entry.vessel_id}
                    onClick={() => pick(g.entry.vessel_id!)}
                  >
                    <small>{String(k + 1).padStart(2, '0')}</small>
                    <b>{g.entry.name}</b>
                    <div className="ins-track">
                      <i style={width(g[rank], leaders[0][rank])} />
                    </div>
                    <strong>
                      {fmt(g[rank], rank === 'hours' ? 1 : 0)}
                      {rank === 'hours' ? ' h' : ''}
                    </strong>
                    <ChevronRight />
                  </button>
                ))}
                <p className="ins-note">
                  {leaders.length
                    ? 'Top ' +
                      Math.min(7, leaders.length) +
                      ' of ' +
                      fmt(leaders.length) +
                      ' known vessels · Select a vessel to open its profile.'
                    : 'No known vessel IDs in this selection.'}
                </p>
              </section>
            )}
          </div>
          <section className="panel ins-spots">
            <div className="panelhead">
              <h2>Hotspot comparison</h2>
              {comparison && (
                <>
                  <div className="ins-controls">
                    {[i, j].map((v, k) => (
                      <div className="ins-controls" key={k}>
                        {k === 1 && (
                          <button
                            className="bare"
                            aria-label="Swap periods"
                            onClick={() => setPair([j, i])}
                          >
                            <ArrowLeftRight />
                          </button>
                        )}
                        <select
                          aria-label={k ? 'Comparison period' : 'Baseline period'}
                          value={v}
                          onChange={(e) => {
                            const n = Number(e.target.value)
                            setPair(k ? [i, n] : [n, j])
                          }}
                        >
                          {periods.map((t, l) => (
                            <option key={l} value={l} disabled={l === (k ? i : j)}>
                              {t.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                  <Modes items={metrics} on={metric} set={measure} />
                </>
              )}
            </div>
            {!comparison ? (
              <p className="ins-note">
                {data.partial
                  ? 'A full database snapshot is needed to compare hotspots.'
                  : 'Choose at least two days to compare hotspots.'}
              </p>
            ) : (
              <>
                <p className="ins-note">
                  Largest absolute changes in {metric === 'hours' ? 'event hours' : 'event counts'}{' '}
                  per 0.5° cell.{' '}
                  {months.length === 1 ? 'The selected dates are split into two periods. ' : ''}
                  Select a cell to map it over the full selected range.
                </p>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Cell center</th>
                        <th>
                          {periods[i].title} · {periods[i].days}d
                        </th>
                        <th>
                          {periods[j].title} · {periods[j].days}d
                        </th>
                        <th>Change</th>
                        <th>Map</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spots.slice(0, 8).map((s) => (
                        <tr key={s.id} onClick={() => locate(intersectCell(s.box, f.area))}>
                          <td>
                            <button className="link">{spotName(s.box)}</button>
                          </td>
                          <td>{fmt(s.first, d)}</td>
                          <td>{fmt(s.second, d)}</td>
                          <td>
                            <span
                              className={s.delta < 0 ? 'ins-drop' : s.delta > 0 ? 'ins-rise' : ''}
                            >
                              {s.delta > 0 ? '+' : ''}
                              {fmt(s.delta, d)}
                            </span>
                            <div className="ins-track">
                              <i style={width(Math.abs(s.delta), Math.abs(spots[0].delta))} />
                            </div>
                          </td>
                          <td>
                            <ArrowUpRight />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!spots.length && (
                  <p className="ins-note">No activity in either period. Choose other dates.</p>
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}
