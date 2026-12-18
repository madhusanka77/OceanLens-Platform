import { request } from './loader'
import { useState, useEffect } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  RefreshCw,
  CloudDownload,
  Check,
  ArrowLeftRight,
} from 'lucide-react'
import { year, Month, monthName, fmt, change } from './model'
import { useSync } from './loader'

export function SyncPanel({ saved, sync }: { saved: Month[]; sync: ReturnType<typeof useSync> }) {
  const [calendar, choose] = useState(sync.job?.year ?? 2025)
  const [other, loaded] = useState<{ year: number; months: Month[] }>()
  const [error, fail] = useState('')
  const y = sync.running ? (sync.job.year ?? 2025) : calendar
  useEffect(() => {
    const ctrl = new AbortController()
    fail('')
    loaded(undefined)
    if (y !== 2025)
      request<Month[]>('/api/months?year=' + y, { signal: ctrl.signal })
        .then((months) => {
          if (!ctrl.signal.aborted) loaded({ year: y, months })
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) fail(e.message)
        })
    return () => ctrl.abort()
  }, [y, sync.running, saved])
  const data = y === 2025 ? saved : other?.year === y ? other.months : undefined
  return (
    <>
      <label>
        Archive{' '}
        <select
          aria-label="Archive year"
          value={y}
          disabled={sync.running || sync.pending}
          onChange={(e) => choose(Number(e.target.value))}
        >
          <option value={2025}>2025 · Main dashboard</option>
          <option value={2024}>2024 · Extra training</option>
          <option value={2026}>2026 · Jan–Mar test</option>
        </select>
      </label>
      {y !== 2025 && (
        <p>
          Optional data for Optimization only. Downloading uses your Global Fishing Watch API quota.
        </p>
      )}
      {data ? (
        <YearPanel
          key={y + data.map((m) => m.synced_at).join(',')}
          saved={data}
          sync={sync}
          calendar={y}
        />
      ) : (
        <p>{error || 'Checking saved months…'}</p>
      )}
    </>
  )
}
function YearPanel({
  saved,
  sync,
  calendar,
}: {
  saved: Month[]
  sync: ReturnType<typeof useSync>
  calendar: number
}) {
  const year = Array.from({ length: calendar === 2026 ? 3 : 12 }, (_, i) => i + 1)

  const { job, running, pending, error, send } = sync
  const [chosen, select] = useState<number[]>(() =>
    year.filter((m) => !saved.some((r) => r.month === m)),
  )
  const picked = chosen.filter((m) => saved.some((x) => x.month === m))
  const locked = pending || running
  const done = job ? job.completed.length + job.skipped.length : 0
  const progress = job?.months.length
    ? Math.min(
        100,
        ((done + (job.total && !job.completed.includes(job.month!) ? job.done / job.total : 0)) *
          100) /
          job.months.length,
      )
    : 0
  const missing = year.filter((m) => !saved.some((x) => x.month === m))
  return (
    <>
      <p>
        {calendar} · Sri Lanka EEZ · {saved.length} of {year.length} months saved
      </p>
      <div className="sync-tools">
        <button disabled={locked} onClick={() => select(missing)}>
          Select missing
        </button>
        <button disabled={locked} onClick={() => select(year)}>
          All
        </button>
        <button disabled={locked} onClick={() => select([])}>
          Clear
        </button>
      </div>
      <div className="month-grid sync-grid">
        {year.map((m) => {
          const meta = saved.find((x) => x.month === m)
          const active = running ? job.months.includes(m) : chosen.includes(m)
          return (
            <button
              key={m}
              disabled={locked}
              aria-pressed={active}
              title={
                meta
                  ? meta.dataset + ' · Saved ' + new Date(meta.synced_at).toLocaleString()
                  : monthName(m)
              }
              onClick={() => select(active ? chosen.filter((n) => n !== m) : [...chosen, m])}
            >
              <span>
                {monthName(m).slice(0, 3)}
                {active && <Check />}
              </span>
              <small>
                {meta
                  ? fmt(meta.events) + ' events'
                  : running && job.completed.includes(m)
                    ? 'Saved'
                    : running && job.month === m
                      ? 'Syncing…'
                      : 'Not saved'}
              </small>
            </button>
          )
        })}
      </div>
      {job && job.year === calendar && job.status !== 'idle' && (
        <div className={'sync-state ' + job.status} role="status">
          <strong>
            {job.month && job.status !== 'complete' ? monthName(job.month) + ' · ' : ''}
            {job.message}
          </strong>
          {running && (
            <>
              <progress max="100" value={progress} />
              <small>
                {done}/{job.months.length} months finished{' '}
                {job.total > 0 ? ' · ' + fmt(job.done) + ' / ' + fmt(job.total) + ' events' : ''}
              </small>
            </>
          )}
          {job.status === 'error' && (
            <small>Completed months are safe. Choose Select missing to resume.</small>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!locked && (
        <p>
          {picked.length
            ? 'Selected saved months will be refreshed after validation.'
            : 'Only selected months will be downloaded from Global Fishing Watch.'}{' '}
          Keep the server running. You can close this window.
        </p>
      )}
      <div className="sync-end">
        {running ? (
          <button disabled={pending} onClick={() => send()}>
            Stop sync
          </button>
        ) : (
          <button
            className="primary"
            disabled={locked || !chosen.length}
            onClick={() => send(chosen, picked.length > 0, calendar)}
          >
            {picked.length ? <RefreshCw /> : <CloudDownload />}
            {picked.length ? 'Refresh selection' : 'Sync selected'} ({chosen.length})
          </button>
        )}
      </div>
    </>
  )
}

const metrics = ['hours', 'events', 'vessels', 'avg'] as const
type Key = (typeof metrics)[number]
const names = {
  hours: 'Event hours',
  events: 'Fishing events',
  vessels: 'Unique vessels',
  avg: 'Avg. duration',
}
const units = { hours: 'Hours', events: 'Events', vessels: 'Vessels', avg: 'Avg. hours' }
const value = (m: Month, k: Key) => (k === 'avg' ? (m.events ? m.hours / m.events : 0) : m[k])
const format = (m: Month, k: Key) =>
  k === 'avg' && !m.events ? '—' : fmt(value(m, k), k === 'hours' || k === 'avg' ? 2 : 0)
export function Trends({
  saved,
  open,
  sync,
}: {
  saved: Month[]
  open: (m: number) => void
  sync: () => void
}) {
  const [metric, choose] = useState<Key>('hours')
  const [base, setBase] = useState(saved.at(-2)?.month)
  const [target, setTarget] = useState(saved.at(-1)?.month)
  const byId = (m?: number) => saved.find((x) => x.month === m)
  const a = byId(base),
    b = byId(target)
  const peak = Math.max(1, ...saved.map((m) => value(m, metric)))
  const comparison = (x: Month, y: Month, k: Key) =>
    x.dataset !== y.dataset || (k === 'avg' && (!x.events || !y.events))
      ? '—'
      : change(value(y, k), value(x, k))
  return (
    <div className="history">
      <div className="between history-caption">
        <small>2025 · Full calendar months in UTC · All vessels and flags</small>
        <button className="link" onClick={sync}>
          <CloudDownload />
          {saved.length}/12 saved · Sync data
        </button>
      </div>
      {a && b ? (
        <>
          <div className="compare">
            <h2>Compare months</h2>
            <select
              aria-label="Baseline month"
              value={a.month}
              onChange={(e) => setBase(+e.target.value)}
            >
              {saved.map((m) => (
                <option key={m.month} disabled={m.month === b.month} value={m.month}>
                  {monthName(m.month)}
                </option>
              ))}
            </select>
            <button
              className="bare"
              aria-label="Swap months"
              onClick={() => {
                setTarget(a.month)
                setBase(b.month)
              }}
            >
              <ArrowLeftRight />
            </button>
            <select
              aria-label="Comparison month"
              value={b.month}
              onChange={(e) => setTarget(+e.target.value)}
            >
              {saved.map((m) => (
                <option key={m.month} disabled={m.month === a.month} value={m.month}>
                  {monthName(m.month)}
                </option>
              ))}
            </select>
          </div>
          {a.dataset !== b.dataset && (
            <p className="warning">
              Dataset versions differ. Refresh both months for comparable changes.
            </p>
          )}
          <div className="metrics comparisons">
            {metrics.map((k) => {
              const delta = comparison(a, b, k)
              return (
                <div className="panel delta" key={k}>
                  <small>{names[k]}</small>
                  <div>
                    <b>{format(b, k)}</b>
                    <span
                      className={delta.startsWith('+') ? 'up' : delta.startsWith('-') ? 'down' : ''}
                    >
                      {delta}
                    </span>
                  </div>
                  <small>
                    {monthName(a.month).slice(0, 3)} {format(a, k)} <ArrowRight />{' '}
                    {monthName(b.month).slice(0, 3)}
                  </small>
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <div className="panel notice">
          <div>
            <h2>Compare two months</h2>
            <small>
              {saved.length
                ? 'Save one more month to compare hours, events and vessels.'
                : 'Save two months to compare hours, events and vessels.'}
            </small>
          </div>
          <button className="primary" onClick={sync}>
            Sync data
          </button>
        </div>
      )}
      <section className="panel year-plot">
        <div className="panelhead">
          <h2>Monthly activity</h2>
          <div className="switch">
            {metrics.map((k) => (
              <button key={k} className={metric === k ? 'on' : ''} onClick={() => choose(k)}>
                {units[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="scroll">
          <div className="bars">
            {year.map((m) => {
              const meta = byId(m)
              return (
                <button
                  className={
                    'monthbar ' +
                    (!meta
                      ? 'missing'
                      : m === a?.month
                        ? 'baseline'
                        : m === b?.month
                          ? 'target'
                          : '')
                  }
                  title={
                    monthName(m) +
                    (meta ? ' · ' + format(meta, metric) + ' · Open overview' : ' · Sync data')
                  }
                  key={m}
                  onClick={() => (meta ? open(m) : sync())}
                >
                  <span className="barbox">
                    <i
                      style={{
                        height: meta
                          ? Math.max(0.6, (100 * value(meta, metric)) / peak) + '%'
                          : '100%',
                      }}
                    >
                      <b>{meta ? format(meta, metric) : '—'}</b>
                    </i>
                  </span>
                  <span>{monthName(m).slice(0, 3)}</span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="chart-key">
          <span>
            <i />
            Saved month
          </span>
          <span>
            <i />
            Not synced
          </span>
          <small>Choose a bar to open its map.</small>
        </div>
      </section>
      <section className="panel monthly-table">
        <div className="panelhead">
          <h2>Monthly breakdown</h2>
          <small>Change in {units[metric].toLowerCase()} vs prior month</small>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {['Month', 'Events', 'Vessels', 'Event hours', 'Avg. hours', 'Change', ''].map(
                  (k) => (
                    <th key={k}>{k}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {saved.map((m) => {
                const prev = byId(m.month - 1)
                const d = prev ? comparison(prev, m, metric) : '—'
                return (
                  <tr key={m.month} onClick={() => open(m.month)}>
                    <td>
                      <button className="link">{monthName(m.month)}</button>
                    </td>
                    {(['events', 'vessels', 'hours', 'avg'] as const).map((k) => (
                      <td key={k}>{format(m, k)}</td>
                    ))}
                    <td className={d.startsWith('+') ? 'up' : d.startsWith('-') ? 'down' : ''}>
                      {d}
                    </td>
                    <td>
                      <ArrowUpRight />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      <p>
        Each month counts events active in that month. Events crossing a month boundary appear in
        both monthly counts. Hours are split at midnight UTC. Changes require a comparable saved
        month.
      </p>
    </div>
  )
}
