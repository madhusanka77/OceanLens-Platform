import { useEffect, useState } from 'react'
import { Play, Download, RotateCw, ChartNoAxesCombined } from 'lucide-react'
import { request } from './loader'
import { HotMap } from './Lab'
import { Month, fmt, saveCsv, dateText } from './model'
import './optimize.css'

type Series = Record<string, number>
type Cell = { lon: number; lat: number; actual: number; estimate: number | null }
type Point = {
  date: string
  actual: number
  estimates: Series
  low: number
  high: number
  predicted: Cell[]
  observed: Cell[]
  recall: Record<string, number | null>
}
type Report = {
  start: number
  quarter: number
  dataset: string
  trained: string
  selected: string
  weights: Series
  validation: Series
  calibration: string
  days: Point[]
  test: Record<string, { mae: number; rmse: number; r2: number | null }>
  folds: { month: string; trainedThrough: string; days: number; errors: Series }[]
  coverage: number
  width: number
  spatialPick: string
  spatialCV: Series
  spatialTest: Record<string, number | null>
}
type Job = {
  state: 'ready' | 'idle' | 'running' | 'error'
  message: string
  result?: Report
  quarter?: number
  start?: number
}
const pct = (v: number | null) => (v === null ? '—' : fmt(v * 100, 1) + '%')
const baseline = 'Previous day'
const period = (q: number) => (q === 2025 ? 'Oct – Dec 2025' : 'Jan – Mar 2026')
function exportTest(r: Report) {
  const keys = Object.keys(r.test)
  saveCsv('OceanLens-optimization-' + r.start + '-' + r.days[0].date + '.csv', [
    [
      'date_utc',
      'observed_hours',
      ...keys,
      'validation_pick',
      'lower_80_h',
      'upper_80_h',
      'covered',
      'grid_pick',
      'recall',
      'week_recall',
      'training_start_year',
      'dataset',
      'credit',
    ],
    ...r.days.map((d) => [
      d.date,
      d.actual,
      ...keys.map((k) => d.estimates[k]),
      r.selected,
      d.low,
      d.high,
      d.low <= d.actual && d.actual <= d.high,
      r.spatialPick,
      d.recall[r.spatialPick] ?? '',
      d.recall['7-day mean'] ?? '',
      r.start,
      r.dataset,
      'Powered by Global Fishing Watch. https://globalfishingwatch.org/ CC BY-NC 4.0',
    ]),
  ])
}
export function Optimization({
  saved,
  syncing,
  sync,
}: {
  saved: Month[]
  syncing: boolean
  sync: () => void
}) {
  const [start, chooseStart] = useState(() =>
    sessionStorage.getItem('opt-start') === '2024' ? 2024 : 2025,
  )
  const [quarter, chooseQuarter] = useState(() =>
    sessionStorage.getItem('opt-quarter') === '2026' ? 2026 : 2025,
  )
  const [archives, load] = useState<Month[][]>()
  const [problem, fail] = useState('')
  const [rev, reload] = useState(0)
  const [job, set] = useState<Job>()
  useEffect(() => {
    const ctrl = new AbortController()
    fail('')
    Promise.all(
      [2024, 2026].map((y) => request<Month[]>('/api/months?year=' + y, { signal: ctrl.signal })),
    )
      .then((a) => {
        if (!ctrl.signal.aborted) load(a)
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) fail(e.message)
      })
    return () => ctrl.abort()
  }, [saved, rev])
  const all = [
    ...(start === 2024 ? (archives?.[0] ?? []) : []),
    ...saved,
    ...(quarter === 2026 ? (archives?.[1] ?? []) : []),
  ]
  const issue =
    problem ||
    (!archives
      ? 'Checking saved months…'
      : saved.length < 12
        ? 'Sync the remaining 2025 months first.'
        : start === 2024 && archives[0].length < 12
          ? 'Choose 2024 in Sync data and select the missing months.'
          : quarter === 2026 && archives[1].length < 3
            ? 'Choose 2026 in Sync data and download January through March.'
            : new Set(all.map((m) => m.dataset)).size > 1
              ? 'Choose months with one dataset version. Refresh older snapshots if needed.'
              : '')
  useEffect(() => {
    sessionStorage.setItem('opt-start', String(start))
    sessionStorage.setItem('opt-quarter', String(quarter))
    set(undefined)
    if (issue) return
    const c = new AbortController()
    let timer: number
    async function poll() {
      try {
        const next = await request<Job>(
          '/api/optimization?start=' + start + '&quarter=' + quarter,
          { signal: c.signal },
        )
        if (c.signal.aborted) return
        set(next)
        if (next.state === 'running') timer = window.setTimeout(poll, 900)
      } catch (e) {
        if (!c.signal.aborted) set({ state: 'error', message: (e as Error).message })
      }
    }
    poll()
    return () => {
      c.abort()
      clearTimeout(timer)
    }
  }, [start, quarter, rev, issue, saved])
  async function run() {
    set({ state: 'running', message: 'Starting validation…' })
    try {
      await request('/api/optimization/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-OceanLens': 'optimize' },
        body: JSON.stringify({ start, quarter }),
      })
      reload((n) => n + 1)
    } catch (e) {
      set({ state: 'error', message: (e as Error).message })
    }
  }
  const pending = job?.state === 'running'
  const r = job?.result
  return (
    <div className="ml opt">
      <div className="ml-top">
        <div>
          <b>Walk-forward evaluation</b>
          <small>One-day estimates · All flags and vessels · UTC</small>
        </div>
        <div>
          {r && (
            <button onClick={() => exportTest(r)}>
              <Download />
              Export CSV
            </button>
          )}
          <button
            className="primary opt-run"
            disabled={!!issue || syncing || pending || !job}
            onClick={run}
          >
            {r ? <RotateCw /> : <Play />}
            {pending ? 'Running…' : r ? 'Run again' : 'Run optimization'}
          </button>
        </div>
      </div>
      <section className="panel opt-choice">
        <label>
          Training starts
          <select
            disabled={pending}
            aria-label="Training starts"
            value={start}
            onChange={(e) => chooseStart(+e.target.value)}
          >
            <option value={2025}>January 2025</option>
            <option value={2024}>January 2024</option>
          </select>
        </label>
        <label>
          Test quarter
          <select
            aria-label="Test quarter"
            disabled={pending}
            value={quarter}
            onChange={(e) => chooseQuarter(+e.target.value)}
          >
            {[2025, 2026].map((q) => (
              <option value={q} key={q}>
                {period(q)}
              </option>
            ))}
          </select>
        </label>
        <div>
          <small>Saved months · Optional archives use API quota</small>
          <div className="opt-counts">
            {[archives?.[0], saved, archives?.[1]].map((a, i) => (
              <span key={i} className={a?.length === (i === 2 ? 3 : 12) ? 'ok' : ''}>
                {2024 + i} · {a?.length ?? '…'}/{i === 2 ? 3 : 12}
              </span>
            ))}
          </div>
        </div>
      </section>
      <div className="opt-disclosure">
        {quarter === 2025
          ? 'This quarter was already evaluated in ML lab. Use it for comparison. Reserve Jan – Mar 2026 for a separate test.'
          : 'Separate test quarter. Keep the design fixed when reviewing these results to avoid tuning on the test set.'}
      </div>
      {r && !issue ? (
        <Results r={r} />
      ) : (
        <section className="panel ml-intro">
          <ChartNoAxesCombined />
          <h2>Can the models beat yesterday’s estimate?</h2>
          <p>
            Four expanding training windows compare model settings with simple forecasts. A separate
            month sets the initial error range.
          </p>
          <div className="ml-split">
            {(quarter === 2025
              ? ['May – Aug 2025', 'September 2025', 'Oct – Dec 2025']
              : ['Aug – Nov 2025', 'December 2025', 'Jan – Mar 2026']
            ).map((t, i) => (
              <div key={t}>
                <b>{t}</b>
                <small>{['Validate', 'Calibrate', 'Test'][i]}</small>
              </div>
            ))}
          </div>
          <p role="status" className={issue || job?.state === 'error' ? 'warning' : ''}>
            {issue ||
              job?.message ||
              (syncing
                ? 'Wait for sync to finish.'
                : job
                  ? 'Ready to run locally with the selected months.'
                  : 'Checking cached results…')}
          </p>
          {issue && archives && <button onClick={sync}>Open sync settings</button>}
          {problem && <button onClick={() => reload((n) => n + 1)}>Retry</button>}
        </section>
      )}
    </div>
  )
}

function Results({ r }: { r: Report }) {
  const [index, pick] = useState(0)
  const [layer, show] = useState<'predicted' | 'observed'>('predicted')
  const d = r.days[index]
  const selected = r.test[r.selected],
    prev = r.test[baseline].mae
  const delta = prev - selected.mae
  const verdict =
    r.selected === baseline
      ? 'Previous day won validation. The test uses that same baseline.'
      : Math.abs(delta) < 0.005
        ? 'Test MAE matched the previous-day baseline to two decimals.'
        : fmt(Math.abs(delta), 2) +
          ' h ' +
          (delta > 0 ? 'lower' : 'higher') +
          ' test MAE than the previous-day baseline.'
  const configs = Object.keys(r.validation).sort((a, b) => r.validation[a] - r.validation[b])
  return (
    <>
      <div className="ml-caption">
        <span>
          Validation pick · <b>{r.selected}</b> · {verdict}
        </span>
        <span>
          {r.days.length} test days · {period(r.quarter)}
        </span>
      </div>
      <div className="ml-stats">
        {[
          ['Selected model MAE', fmt(selected.mae, 2) + ' h', r.selected],
          ['Previous day MAE', fmt(prev, 2) + ' h', 'Same test dates'],
          [
            'Interval coverage',
            pct(r.coverage),
            '80% target · ' + fmt(r.width, 1) + ' h mean width',
          ],
          ['Hotspot recall', pct(r.spatialTest[r.spatialPick]), r.spatialPick],
        ].map(([name, v, note]) => (
          <div key={name} className="panel">
            <small>{name}</small>
            <strong>{v}</strong>
            <small>{note}</small>
          </div>
        ))}
      </div>
      <div className="ml-pair">
        <section className="panel">
          <div className="panelhead">
            <h2>Daily estimates</h2>
            <small>Hours · {r.selected}</small>
          </div>
          <Forecast r={r} index={index} pick={pick} />
          <div className="ml-focus">
            {[
              ['Date', dateText(d.date)],
              ['Observed', fmt(d.actual, 1) + ' h'],
              ['Estimated', fmt(d.estimates[r.selected], 1) + ' h'],
              ['80% interval', fmt(d.low, 1) + ' – ' + fmt(d.high, 1)],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
        </section>
        <section className="panel">
          <div className="panelhead">
            <h2>Test comparison</h2>
            <small>Errors in hours</small>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>MAE ↓</th>
                  <th>RMSE ↓</th>
                  <th>R²</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(r.test)
                  .sort((a, b) => a[1].mae - b[1].mae)
                  .map(([k, v]) => (
                    <tr key={k} className={k === r.selected ? 'ml-current' : ''}>
                      <td>{k}</td>
                      <td>{fmt(v.mae, 2)}</td>
                      <td>{fmt(v.rmse, 2)}</td>
                      <td>{v.r2 == null ? '—' : fmt(v.r2, 3)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p>
            The highlighted model had the lowest validation MAE. The test results do not change that
            choice.
          </p>
        </section>
      </div>
      <section className="panel">
        <div className="panelhead">
          <h2>Walk-forward validation</h2>
          <small>Mean absolute error · Hours</small>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Configuration</th>
                {r.folds.map((f) => (
                  <th key={f.month} title={'Trained through ' + f.trainedThrough}>
                    {f.month}
                  </th>
                ))}
                <th>All folds ↓</th>
              </tr>
            </thead>
            <tbody>
              {configs.map((k) => (
                <tr key={k} className={k === r.selected ? 'ml-current' : ''}>
                  <td>{k}</td>
                  {r.folds.map((f) => (
                    <td key={f.month}>{fmt(f.errors[k], 2)}</td>
                  ))}
                  <td>{fmt(r.validation[k], 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Each fold trains through the preceding month. “Change” models predict the difference from
          yesterday. Ensemble weights use the pooled validation days. Calibration starts in{' '}
          {r.calibration}.
        </p>
        <div className="opt-mix">
          {Object.entries(r.weights).map(([name, w]) => (
            <div key={name}>
              <small>
                {name} · {pct(w)}
              </small>
              <div>
                <i style={{ width: 100 * w + '%' }} />
              </div>
            </div>
          ))}
        </div>
      </section>
      <div className="ml-top">
        <div>
          <b>Hotspot comparison</b>
          <small>Validation pick · {r.spatialPick} · 0.5° cells</small>
        </div>
        <select aria-label="Map date" value={index} onChange={(e) => pick(+e.target.value)}>
          {r.days.map((p, i) => (
            <option value={i} key={i}>
              {dateText(p.date)}, {r.quarter}
            </option>
          ))}
        </select>
      </div>
      <div className="ml-pair">
        <section className="panel">
          <div className="panelhead">
            <h2>Top five cells</h2>
            <div className="switch">
              {(['predicted', 'observed'] as const).map((k) => (
                <button key={k} className={layer === k ? 'on' : ''} onClick={() => show(k)}>
                  {k === 'predicted' ? 'Predicted' : 'Observed'}
                </button>
              ))}
            </div>
          </div>
          <HotMap layer={layer} cells={d[layer]} />
          <p>
            {dateText(d.date)} · Recall {pct(d.recall[r.spatialPick])} · Colors represent relative
            event hours within the displayed group.
          </p>
        </section>
        <section className="panel">
          <div className="panelhead">
            <h2>Top-five recall</h2>
            <small>Higher is better</small>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Validation</th>
                  <th>Test</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(r.spatialCV).map((k) => (
                  <tr key={k} className={k === r.spatialPick ? 'ml-current' : ''}>
                    <td>{k}</td>
                    <td>{pct(r.spatialCV[k])}</td>
                    <td>{pct(r.spatialTest[k])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Recall measures how many observed leaders were predicted each day. Days with no activity
            are omitted. New cells count in the observed list even when they had no training
            history.
          </p>
        </section>
      </div>
      <details className="panel ml-notes">
        <summary>Methods and limitations</summary>
        <p>
          All {r.dataset} events since January {r.start}. One-day estimates use past activity and
          calendar inputs. The first 28 days supply history. This experiment omits marine features
          so each year uses the same inputs. RF means Random Forest and XGB means XGBoost.
        </p>
        <p>
          The interval uses past absolute errors from the calibration month and earlier test days,
          retaining up to 60 days. Coverage can differ from 80%. Model settings stay fixed during
          the test quarter. Historical records may be revised. These results do not predict current
          conditions.
        </p>
        <p>Run completed {new Date(r.trained).toLocaleString()}.</p>
      </details>
    </>
  )
}

function Forecast({ r, index, pick }: { r: Report; index: number; pick: (i: number) => void }) {
  const peak = 1.05 * Math.max(1, ...r.days.map((p) => Math.max(p.high, p.actual)))
  const x = (i: number) => (100 * i) / (r.days.length - 1)
  const path = (fn: (p: Point) => number) =>
    r.days.map((p, i) => x(i) + ',' + (100 - (100 * fn(p)) / peak))
  const band = [...path((p) => p.high), ...path((p) => p.low).reverse()].join(' ')
  return (
    <div className="ml-chart">
      <div>
        <span className="ml-mint">● Observed</span>
        <span className="ml-blue">● Forecast</span>
        <small>Shaded · 80% interval</small>
      </div>
      <div
        className="ml-plot"
        onPointerDown={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          pick(
            Math.round(
              Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * (r.days.length - 1),
            ),
          )
        }}
      >
        {[0, 25, 50, 75, 100].map((t) => (
          <span key={t} style={{ top: t + '%' }}>
            <small>{fmt(peak * (1 - t / 100))}</small>
          </span>
        ))}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          width="100%"
          height="100%"
          aria-hidden="true"
        >
          <polygon fill="#639efc" fillOpacity=".21" points={band} />
          <polyline
            points={path((p) => p.actual).join(' ')}
            fill="none"
            stroke="#43e2cd"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={path((p) => p.estimates[r.selected]).join(' ')}
            fill="none"
            stroke="#80b1ff"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={x(index)}
            x2={x(index)}
            y1="0"
            y2="100"
            stroke="white"
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      <div className="ml-axis">
        {[
          0,
          Math.round(r.days.length / 3),
          Math.round((2 * r.days.length) / 3),
          r.days.length - 1,
        ].map((i) => (
          <small key={i}>{dateText(r.days[i].date)}</small>
        ))}
      </div>
      <input
        type="range"
        min="0"
        max={r.days.length - 1}
        value={index}
        onChange={(e) => pick(+e.target.value)}
        aria-label="Forecast date"
      />
    </div>
  )
}
