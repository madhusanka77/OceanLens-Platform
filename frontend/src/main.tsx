import { useState, useMemo, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LayoutDashboard,
  ChartColumnIncreasing,
  CloudSun,
  ChartNoAxesCombined,
  BrainCircuit,
  SlidersHorizontal,
  CloudDownload,
  Map,
  Ship,
  Table2,
  Database,
  PanelLeft,
  Download,
  CalendarDays,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  MapPin,
  ArrowUpRight,
  BookOpen,
  Menu,
  Waves,
  RefreshCw,
  ArrowUpDown,
  ArrowRight,
  Info,
  ChevronDown,
} from 'lucide-react'
import {
  daily,
  download,
  initial,
  Filter,
  fmt,
  label,
  filterRows,
  vessels,
  Row,
  Payload,
} from './model'
import { Trend, Metrics, Ranking } from './Charts'
import { OceanMap } from './Map'
import { spotName } from './model'
import { monthName, Month, monthRange, monthsIn, rangeIssue, year, monthlyCsv } from './model'
import { request, loadRange, useSync } from './loader'
import { Trends, SyncPanel } from './History'
import './style.css'
import './history.css'
import { Marine, useMarineOptions } from './Marine'

import { Optimization } from './Optimization'
import { Lab } from './Lab'
import { InsightsPanel } from './Insights'

const demo = import.meta.env.MODE === 'demo'
const project = 'https://github.com/madhusanka77/OceanLens-Platform'
const sections = [
  ['Overview', LayoutDashboard],
  ['Activity map', Map],
  ['Event explorer', Table2],
  ['Vessels', Ship],
  ['Monthly trends', ChartColumnIncreasing],
  ['Marine weather', CloudSun],
  ['Analytics', ChartNoAxesCombined],
  ['ML lab', BrainCircuit],
  ['Optimization', SlidersHorizontal],
] as const
const titles = [
  'Fishing overview',
  'Activity map',
  'Event explorer',
  'Vessel directory',
  'Monthly trends',
  'Marine weather',
  'Fishing analytics',
  'Vessel profile',
  'ML lab',
  'Optimization',
]
const time = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  })
const coords = (e: Row) =>
  Math.abs(e.position.lat).toFixed(3) +
  (e.position.lat < 0 ? '°S' : '°N') +
  '  ' +
  Math.abs(e.position.lon).toFixed(3) +
  (e.position.lon < 0 ? '°W' : '°E')
function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inner">
        <div className="between">
          <h2>{title}</h2>
          <button aria-label="Close" className="bare" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Dates({
  f,
  apply,
  close,
  saved,
  sync,
  sample,
}: {
  f: Filter
  apply: (f: Filter) => void
  close: () => void
  saved: Month[]
  sync: () => void
  sample: boolean
}) {
  const [from, setFrom] = useState(f.from),
    [to, setTo] = useState(f.to)
  const last = sample ? initial.to : '2025-12-31'
  const issue = sample ? '' : rangeIssue(from, to, saved)
  function select(m: number) {
    const r = monthRange(m)
    setFrom(r.from)
    setTo(r.to)
  }
  return (
    <Modal title="Date range" close={close}>
      <p>
        {sample ? 'January sample' : '2025 · ' + saved.length + ' of 12 months saved'} · UTC,
        including both dates
      </p>
      {!sample && (
        <div className="month-grid">
          {year.map((m) => {
            const ready = saved.some((t) => t.month === m)
            return (
              <button
                key={m}
                disabled={!ready}
                aria-pressed={monthsIn(from, to).includes(m)}
                onClick={() => select(m)}
              >
                {monthName(m).slice(0, 3)}
              </button>
            )
          })}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!issue) {
            apply({ ...f, from, to })
            close()
          }
        }}
      >
        <div className="between dates">
          <label>
            From
            <input
              required
              type="date"
              min={initial.from}
              max={last}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            Through
            <input
              required
              type="date"
              min={from || initial.from}
              max={last}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
        {issue && <p role="alert">{issue}</p>}
        <div className="between date-end">
          <button
            type="button"
            onClick={() => {
              setFrom(initial.from)
              setTo(last)
            }}
          >
            {sample ? 'Full month' : 'Full year'}
          </button>
          {!sample && (
            <button type="button" className="link" onClick={sync}>
              Sync data
            </button>
          )}
          <button disabled={!!issue} className="primary">
            Apply dates
          </button>
        </div>
      </form>
    </Modal>
  )
}
function Results({
  rows,
  groups,
  overview,
  directory,
  pick,
  open,
  more,
}: {
  rows: Row[]
  groups: ReturnType<typeof vessels>
  overview: boolean
  directory: boolean
  pick: (id: string) => void
  open: (r: Row) => void
  more: () => void
}) {
  const [page, setPage] = useState(0),
    [sort, sortBy] = useState({ key: directory ? 'hours' : 'a', dir: -1 })
  const list = directory
    ? groups.map((g) => ({ ...g.entry, hours: g.hours, count: g.count }))
    : rows.map((r) => ({ ...r, count: 1 }))
  const get = (e: (typeof list)[number]) =>
    sort.key === 'name'
      ? e.name
      : sort.key === 'hours'
        ? e.hours
        : sort.key === 'count'
          ? e.count
          : e.a
  list.sort((a, b) => sort.dir * (get(a) > get(b) ? 1 : get(a) < get(b) ? -1 : 0))
  const len = overview ? 6 : 12,
    p = Math.min(page, Math.max(0, Math.ceil(list.length / len) - 1)),
    start = p * len
  const cols = directory
    ? [
        ['Vessel', 'name'],
        ['Flag', ''],
        ['Events', 'count'],
        ['Event hours', 'hours'],
      ]
    : [
        ['Vessel', 'name'],
        ['Flag', ''],
        ['Start (UTC)', 'a'],
        ['Position', ''],
        ['Hours', 'hours'],
      ]
  return (
    <section className="panel results">
      <div className="panelhead">
        <h2>
          {directory ? 'Vessels' : 'Fishing events'} <small>{fmt(list.length)}</small>
        </h2>
        {overview && (
          <button className="link" onClick={more}>
            View all events <ArrowRight />
          </button>
        )}
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {cols.map(([t, k]) => (
                <th key={t}>
                  {k ? (
                    <button
                      onClick={() => {
                        sortBy({ key: k, dir: k === sort.key ? -sort.dir : k === 'name' ? 1 : -1 })
                        setPage(0)
                      }}
                    >
                      {t} {sort.key === k ? sort.dir === 1 ? '↑' : '↓' : <ArrowUpDown />}
                    </button>
                  ) : (
                    t
                  )}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {list.slice(start, start + len).map((e) => (
              <tr key={e.id} onClick={() => (directory ? pick(e.vessel_id!) : open(e))}>
                <td>
                  <button className="vessel">
                    <Ship />
                    {e.name}
                  </button>
                </td>
                <td>{e.flag || '—'}</td>
                {directory ? (
                  <td>{e.count}</td>
                ) : (
                  <>
                    <td>{time(e.start)}</td>
                    <td>{coords(e)}</td>
                  </>
                )}
                <td>{e.hours > 0 && e.hours < 0.005 ? '<0.01' : fmt(e.hours, 2)} h</td>
                <td>
                  <ChevronRight />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.length ? (
        <p>No matches. Adjust your filters.</p>
      ) : (
        !overview && (
          <div className="pager">
            <small>
              {start + 1}–{Math.min(start + len, list.length)} of {fmt(list.length)}
            </small>
            <button disabled={!p} aria-label="Previous page" onClick={() => setPage(p - 1)}>
              <ChevronLeft />
            </button>
            <button
              disabled={start + len >= list.length}
              aria-label="Next page"
              onClick={() => setPage(p + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        )
      )}
    </section>
  )
}
function Dashboard() {
  const marineOptions = useMarineOptions()
  const [source, setSource] = useState(demo || location.hash === '#sample' ? 'sample' : 'database')
  const [data, update] = useState<Payload>(),
    [region, setRegion] = useState<number[][][][]>([])
  const [error, fail] = useState(''),
    [rev, reload] = useState(0)
  const [page, setPage] = useState(0),
    [slim, collapse] = useState(false),
    [menu, toggle] = useState(false)
  const [f, set] = useState(initial),
    [modal, show] = useState(''),
    [detail, open] = useState<Row>()
  const [saved, save] = useState<Month[]>([])
  const [loadError, setLoadError] = useState('')
  const isDB = source === 'database',
    lab = page === 8 || page === 9,
    trends = page === 4 || lab
  const sync = useSync(isDB, () => reload((n) => n + 1))
  const [inventory, checked] = useState(-1)
  const period = monthsIn(f.from, f.to).join(',')
  useEffect(() => {
    const ctrl = new AbortController()
    checked(-1)
    fail('')
    if (!isDB) {
      if (!demo) save([])
      return
    }
    request<Month[]>('/api/months', { signal: ctrl.signal })
      .then((months) => {
        if (!ctrl.signal.aborted) {
          save(months)
          checked(rev)
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) fail(e.message)
      })
    return () => ctrl.abort()
  }, [isDB, rev])
  useEffect(() => {
    const ctrl = new AbortController()
    const signal = ctrl.signal
    setLoadError('')
    update(undefined)
    if (trends || (isDB && inventory !== rev)) return
    Promise.all([
      isDB
        ? loadRange(f.from, f.to, saved, signal)
        : request<Payload>('/api/dashboard?source=sample', { signal }),
      request<{ features: { geometry: { coordinates: number[][][][] } }[] }>('/api/region', {
        signal,
      }),
    ])
      .then(([d, r]) => {
        if (!signal.aborted) {
          setRegion(r.features[0].geometry.coordinates)
          update(d)
        }
      })
      .catch((e) => {
        if (!signal.aborted) setLoadError(e.message)
      })
    return () => ctrl.abort()
  }, [isDB, rev, inventory, period, trends, saved])
  const flags = useMemo(
    () => Array.from(new Set(data?.events.map((e) => e.flag || 'Unknown'))).sort(),
    [data],
  )
  const rows = useMemo(() => filterRows(data?.events ?? [], f), [data, f])
  const days = useMemo(() => daily(rows, f), [rows, f]),
    groups = useMemo(() => vessels(rows), [rows])
  function go(n: number) {
    setPage(n)
    toggle(false)
    window.scrollTo(0, 0)
  }
  function pick(id: string) {
    set({ ...f, vessel: id })
    open(undefined)
    go(7)
  }
  function switchTo(value: string) {
    if (page === 7) go(3)
    if (value === 'sample' && trends) go(0)
    location.hash = value
    setSource(value)
    toggle(false)
    set(initial)
  }
  const close = () => show('')
  const results = (
    <Results
      key={JSON.stringify([page, f, source])}
      overview={page === 0}
      directory={page === 3}
      rows={rows}
      groups={groups}
      pick={pick}
      open={open}
      more={() => go(2)}
    />
  )
  const map = (
    <OceanMap
      rows={rows}
      area={f.area}
      onArea={(area) => set({ ...f, area })}
      region={region}
      open={open}
      large={page === 1}
      expand={() => go(page === 1 ? 0 : 1)}
    />
  )
  return (
    <div className={'shell' + (slim ? ' slim' : '') + (menu ? ' menu' : '')}>
      {menu && <button aria-label="Close menu" className="scrim" onClick={() => toggle(false)} />}
      <aside>
        <div className="brand">
          <div>
            <Waves />
          </div>
          <strong>
            Ocean<span>Lens</span>
          </strong>
        </div>
        <nav>
          {sections.map(([title, Icon], i) =>
            (i === 4 || i >= 7) && !isDB ? null : (
              <button
                title={title}
                key={title}
                className={i === (page === 7 ? 3 : lab ? page - 1 : page) ? 'active' : ''}
                onClick={() => {
                  if (i === 3 || page === 7) set({ ...f, vessel: '' })
                  go(i >= 7 ? i + 1 : i)
                }}
              >
                <Icon />
                <span>{title}</span>
              </button>
            ),
          )}
        </nav>
        <div className="bottom">
          {demo ? (
            <a href={project} title="View on GitHub" target="_blank" rel="noreferrer">
              <BookOpen />
              <span>View on GitHub</span>
              <ArrowUpRight />
            </a>
          ) : (
            <div className="store">
              <Database />
              <select
                value={source}
                aria-label="Data source"
                onChange={(e) => switchTo(e.target.value)}
              >
                <option value="database">Database</option>
                <option value="sample">Saved sample</option>
              </select>
            </div>
          )}
          <button
            title="Data notes"
            onClick={() => {
              show('notes')
              toggle(false)
            }}
          >
            <Info />
            <span>Data notes</span>
          </button>
          <a
            href={demo ? project + '/blob/main/docs/api.md' : '/docs'}
            title="API docs"
            target="_blank"
            rel="noreferrer"
          >
            <BookOpen />
            <span>API docs</span>
            <ArrowUpRight />
          </a>
          <button title="Toggle sidebar" className="collapse" onClick={() => collapse(!slim)}>
            <PanelLeft />
            <span>Collapse</span>
          </button>
        </div>
      </aside>
      <main>
        <div className="wrap">
          <header>
            <button aria-label="Menu" className="bare burger" onClick={() => toggle(true)}>
              <Menu />
            </button>
            <div>
              <h1>{titles[page]}</h1>
              <div className="region">
                <MapPin />
                Sri Lanka EEZ <i /> UTC
              </div>
            </div>
            <div className={trends ? 'actions annual' : 'actions'}>
              {!trends && (
                <button onClick={() => show('dates')}>
                  <CalendarDays />
                  {label(f)}
                  <ChevronDown />
                </button>
              )}
              {isDB && (
                <button
                  className={'syncbtn ' + (sync.running ? 'busy' : '')}
                  onClick={() => show('sync')}
                  aria-label="Sync data"
                >
                  <CloudDownload />
                  <span>{sync.running ? 'Syncing…' : 'Sync data'}</span>
                </button>
              )}
              {page !== 5 && !lab && (
                <button
                  className="primary"
                  disabled={trends ? !saved.length : !data || !rows.length}
                  onClick={() => (trends ? monthlyCsv(saved) : download(rows, f))}
                >
                  <Download />
                  Export CSV
                </button>
              )}
            </div>
          </header>
          {isDB && sync.running && (
            <button className="running" onClick={() => show('sync')}>
              <RefreshCw />
              Syncing {sync.job.month ? monthName(sync.job.month) : ''} {sync.job.year ?? 2025} ·{' '}
              {sync.job.completed.length + sync.job.skipped.length}/{sync.job.months.length} months
              · View progress
            </button>
          )}
          {isDB && !sync.running && sync.job?.status === 'error' && (
            <button className="running problem" onClick={() => show('sync')}>
              Sync interrupted · View details
            </button>
          )}
          {error || (!trends && loadError) ? (
            <div className="panel message">
              <h2>Data unavailable</h2>
              <p>{error || loadError}</p>
              <button onClick={() => reload(rev + 1)}>
                <RefreshCw />
                Retry
              </button>{' '}
              <button onClick={() => switchTo('sample')}>Use saved sample</button>
            </div>
          ) : page === 9 && inventory === rev ? (
            <Optimization saved={saved} syncing={sync.running} sync={() => show('sync')} />
          ) : lab && inventory === rev ? (
            <Lab key={rev} saved={saved} syncing={sync.running} sync={() => show('sync')} />
          ) : trends && inventory === rev ? (
            <Trends
              saved={saved}
              key={saved.map((m) => m.month).join(',')}
              open={(m) => {
                set({ ...initial, ...monthRange(m) })
                go(0)
              }}
              sync={() => show('sync')}
            />
          ) : !data || trends ? (
            <p role="status">Loading fishing activity…</p>
          ) : (
            <>
              <div className="tools">
                <label className="search">
                  <Search />
                  <input
                    type="search"
                    placeholder="Search vessel name, ID or event ID"
                    aria-label="Search"
                    value={f.q}
                    onChange={(e) => set({ ...f, q: e.target.value })}
                  />
                </label>
                <select
                  aria-label="Filter by flag"
                  value={f.flag}
                  onChange={(e) => set({ ...f, flag: e.target.value })}
                >
                  <option value="">All flags</option>
                  {flags.map((flag) => (
                    <option key={flag}>{flag}</option>
                  ))}
                </select>
                {f.area && (
                  <button title="Clear area filter" onClick={() => set({ ...f, area: undefined })}>
                    Area · {spotName(f.area)}
                    <X />
                  </button>
                )}
                {f.vessel && (
                  <button
                    onClick={() => {
                      set({ ...f, vessel: '' })
                      if (page === 7) go(3)
                    }}
                  >
                    {data.events.find((e) => e.vessel_id === f.vessel)?.name || 'Vessel'}
                    <X />
                  </button>
                )}
                {(f.q ||
                  f.vessel ||
                  f.flag ||
                  f.from !== initial.from ||
                  f.to !== initial.to ||
                  f.area) && (
                  <button
                    className="link"
                    onClick={() => {
                      set(initial)
                      if (page === 7) go(3)
                    }}
                  >
                    Reset
                  </button>
                )}
                <span className="status">
                  <i className="dot" />
                  {data.partial
                    ? 'Sample · 10 records only'
                    : 'Database · ' +
                      fmt(rows.length) +
                      (rows.length !== data.events.length ? ' of ' + fmt(data.events.length) : '') +
                      ' events'}
                </span>
                <button
                  className="bare"
                  title="Reload saved data"
                  aria-label="Reload saved data"
                  onClick={() => reload(rev + 1)}
                >
                  <RefreshCw />
                </button>
              </div>
              {data.partial && (
                <p className="warning">
                  {demo
                    ? 'Interactive demo · Explore 10 sample events. Days without records have no coverage.'
                    : 'Partial sample · Only the first 10 events are included. Dates without sample rows have no coverage.'}
                </p>
              )}
              {page === 0 && (
                <Metrics
                  days={days}
                  n={rows.length}
                  ships={groups.length}
                  hours={rows.reduce((a, r) => a + r.hours, 0)}
                />
              )}
              {page <= 1 && (
                <div className={page === 0 ? 'panels' : 'mapview'}>
                  {map}
                  {page === 0 && (
                    <div className="analysis">
                      <Trend days={days} />
                      <Ranking groups={groups} pick={pick} />
                    </div>
                  )}
                </div>
              )}
              {page >= 6 && (
                <InsightsPanel
                  key={JSON.stringify([page, source, f.from, f.to, f.vessel])}
                  rows={rows}
                  f={f}
                  data={data}
                  pick={pick}
                  profile={page === 7}
                  yearReady={isDB && !rangeIssue(initial.from, '2025-12-31', saved)}
                  apply={set}
                  locate={(area) => {
                    set({ ...f, area })
                    go(1)
                  }}
                  back={() => {
                    set({ ...f, vessel: '' })
                    go(3)
                  }}
                  map={map}
                  trend={<Trend days={days} />}
                />
              )}
              {page === 5 ? (
                <Marine
                  options={marineOptions}
                  region={region}
                  rows={rows}
                  f={f}
                  partial={data.partial}
                />
              ) : (
                page !== 1 && page !== 6 && results
              )}
            </>
          )}
          <footer>
            <a href="https://globalfishingwatch.org/" target="_blank" rel="noreferrer">
              Powered by Global Fishing Watch.
            </a>
            <span>
              Apparent fishing ·{' '}
              <a href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>
            </span>
          </footer>
        </div>
      </main>
      {modal === 'sync' && (
        <Modal title="Sync fishing data" close={close}>
          <SyncPanel key={saved.map((m) => m.synced_at).join(',')} saved={saved} sync={sync} />
        </Modal>
      )}
      {modal === 'dates' && (
        <Dates
          f={f}
          apply={set}
          close={close}
          saved={saved}
          sample={!isDB}
          sync={() => show('sync')}
        />
      )}
      {modal === 'notes' && (
        <Modal title="About this data" close={close}>
          <p>
            Sri Lankan EEZ · 8346 ·{' '}
            {page === 9 ? 'Optimization archives' : trends ? '2025' : label(f)} (UTC)
          </p>
          <p>{data?.dataset}</p>
          <p>
            {trends
              ? '2025 saved months: ' + saved.length + '/12'
              : data?.synced_at
                ? 'Oldest selected snapshot saved ' + new Date(data.synced_at).toLocaleString()
                : 'No full database snapshot selected.'}
          </p>
          <p>
            Each dot is a reported position for an inferred event. Positions are estimates, not
            tracks. Heat reflects nearby event positions at the current zoom. A hotspot is a 0.5°
            cell ranked by events or event hours. These are descriptive totals, not evidence of
            illegal activity.
          </p>
          <p>
            Across months, a shared event ID counts once for the selected range. Events overlapping
            a day count once on that day. Hours are clipped to the selected UTC dates. Unique
            vessels count distinct known vessel IDs. Sparklines show daily values.
          </p>
          <p>
            The area filter uses the reported point, including the west and south edges and
            excluding the north and east edges. Hours are clipped by time, not by track.
          </p>
          <p>
            Seasonal rates divide apparent fishing hours by all selected calendar days in each
            group. January, February and December belong to the same 2025 group. These periods
            describe one calendar year. Active days count distinct UTC dates touched by a vessel’s
            events.
          </p>
          <p>
            NASA Earth Observatory · MODIS Blue Marble, August 2004, with shaded relief and
            bathymetry. Static background from{' '}
            <a href="https://www.earthdata.nasa.gov/gibs">NASA GIBS</a>. Coastlines from Natural
            Earth via world-atlas. {demo ? (
              <a href="/THIRD-PARTY.txt" target="_blank" rel="noreferrer">Credits and licenses</a>
            ) : (
              <a href="/classic">Open Phase 02 with Live API</a>
            )}
          </p>
        </Modal>
      )}
      {detail && (
        <Modal title={detail.name} close={() => open(undefined)}>
          <dl>
            {[
              ['Flag', detail.flag || 'Unknown'],
              ['Start (UTC)', time(detail.start)],
              ['End (UTC)', time(detail.end)],
              [
                'In selected range',
                (detail.hours < 0.005 ? '<0.01' : fmt(detail.hours, 2)) + ' hours',
              ],
              ['Position', coords(detail)],
              ['Vessel ID', detail.vessel_id || 'Unknown'],
              ['Event ID', detail.id],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {detail.vessel_id && (
            <button className="primary" onClick={() => pick(detail.vessel_id!)}>
              View vessel profile <ArrowRight />
            </button>
          )}
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Dashboard />)
