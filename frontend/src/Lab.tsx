import { useState, useEffect, useRef } from 'react'
import {
  ArrowRight,
  BrainCircuit,
  Download,
  RefreshCw,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react'
import { GeoJSONSource, Map as GLMap } from 'maplibre-gl'
import { setup, fit, rect } from './geo'
import { Month, fmt, rangeIssue, dateText, saveCsv } from './model'
import { request } from './loader'
import './lab.css'

const models = { rf: 'Random Forest', xgb: 'XGBoost', week: '7-day average', last: 'Previous day' }
type Model = keyof typeof models
type Trees = 'rf' | 'xgb'
const keys = Object.keys(models) as Model[]
type Cell = { lon: number; lat: number; actual: number; estimate: number | null }
type Day = {
  date: string
  actual: number
  events: number
  anomaly: number
  estimates: Record<Model, number>
  predicted: Cell[]
  observed: Cell[]
  hit: number | null
  reference: number | null
}
type Score = { mae: number; rmse: number; r2: number | null }
type Report = {
  trained: string
  dataset: string
  days: Day[]
  cells: number
  total: number
  selected: Model
  validation: Record<Model, Score>
  test: Record<Model, Score>
  details: Record<Trees, { importance: { name: string; delta: number }[]; noWeather: number }>
  seasons: { name: string; mean: number; days: number }[]
  missing: Record<string, number>
}
type Job = { state: 'running' | 'error' | 'idle' | 'ready'; message: string; result?: Report }
const pct = (n: number | null) => (n === null ? '—' : fmt(n * 100, 1) + '%')
const signed = (v: number) => (v > 0 ? '+' : '') + fmt(v, 2)
function mean(days: Day[], key: 'hit' | 'reference') {
  const v = days.flatMap((d) => (d[key] === null ? [] : [d[key] as number]))
  return v.length ? v.reduce((s, n) => s + n, 0) / v.length : null
}
function download(r: Report) {
  saveCsv('OceanLens-backtest-2025-Q4.csv', [
    [
      'date_utc',
      'actual_hours',
      'events',
      'rf_hours',
      'xgb_hours',
      '7day_hours',
      'prior_hours',
      'selected_in_september',
      'unusual_day',
      'isolation_score_above_threshold',
      'cell_recall',
      'prior_week_cell_recall',
      'dataset',
      'source',
      'weather',
    ],
    ...r.days.map((d) => [
      d.date,
      d.actual,
      d.events,
      ...keys.map((k) => d.estimates[k]),
      models[r.selected],
      d.anomaly > 0,
      d.anomaly,
      d.hit ?? '',
      d.reference ?? '',
      r.dataset,
      'Powered by Global Fishing Watch. https://globalfishingwatch.org/ CC BY-NC 4.0',
      'Open-Meteo https://open-meteo.com/ CC BY 4.0',
    ]),
  ])
}
export function Lab({
  saved,
  syncing,
  sync,
}: {
  saved: Month[]
  syncing: boolean
  sync: () => void
}) {
  const [job, status] = useState<Job>()
  const [reload, refresh] = useState(0)
  const issue = rangeIssue('2025-01-01', '2025-12-31', saved)
  useEffect(() => {
    if (issue) return
    const ctrl = new AbortController()
    let timer: number
    async function poll() {
      try {
        const j = await request<Job>('/api/ml', { signal: ctrl.signal })
        if (ctrl.signal.aborted) return
        status(j)
        if (j.state === 'running') timer = window.setTimeout(poll, 950)
      } catch (e) {
        if (!ctrl.signal.aborted) status({ state: 'error', message: (e as Error).message })
      }
    }
    poll()
    return () => {
      ctrl.abort()
      clearTimeout(timer)
    }
  }, [issue, reload])
  async function train() {
    status({ state: 'running', message: 'Starting local training' })
    try {
      await request('/api/ml/train', { method: 'POST', headers: { 'X-OceanLens': 'train' } })
      refresh((n) => n + 1)
    } catch (e) {
      status({ state: 'error', message: (e as Error).message })
    }
  }
  const r = job?.result
  return (
    <div className="ml">
      <div className="ml-top">
        <div>
          <b>One-day fishing estimates</b>
          <small>2025 · All saved events · Sri Lanka EEZ · Historical test</small>
        </div>
        <div>
          {r && (
            <button onClick={() => download(r)}>
              <Download />
              Export test CSV
            </button>
          )}
          {issue ? (
            <button className="primary" onClick={sync}>
              Sync data
            </button>
          ) : (
            <button
              className="primary ml-train"
              disabled={syncing || !job || job.state === 'running'}
              onClick={train}
            >
              {r ? <RefreshCw /> : <BrainCircuit />}
              {r ? 'Retrain' : job?.state === 'running' ? 'Training…' : 'Train models'}
            </button>
          )}
        </div>
      </div>
      {r ? (
        <Results report={r} />
      ) : (
        <section className="panel ml-intro">
          <BrainCircuit />
          <h2>How well can yesterday’s data predict today’s fishing hours?</h2>
          <p>
            Compare Random Forest and XGBoost with two simple estimates. Training uses your local
            database and the bundled marine archive.
          </p>
          <div className="ml-split">
            {[
              ['Jan – Aug', 'Train models'],
              ['September', 'Choose by error'],
              ['Oct – Dec', 'Test on 92 days'],
            ].map(([month, action]) => (
              <div key={month}>
                <b>{month}</b>
                <small>{action}</small>
              </div>
            ))}
          </div>
          <p className={issue || job?.state === 'error' ? 'warning' : ''} role="status">
            {issue ||
              job?.message ||
              (!job
                ? 'Checking saved results…'
                : syncing
                  ? 'Wait for the current sync to finish.'
                  : 'Ready · All 12 months saved. Select Train models to begin.')}
          </p>
        </section>
      )}
      <p className="ml-credit">
        Historical model estimates for education. Marine inputs from{' '}
        <a href="https://open-meteo.com/">Open-Meteo</a> · ERA5 and Marine ·{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      </p>
    </div>
  )
}

function Results({ report: r }: { report: Report }) {
  const { days } = r
  const [model, select] = useState<Model>(r.selected)
  const [tree, explain] = useState<Trees>(
    r.validation.rf.mae <= r.validation.xgb.mae ? 'rf' : 'xgb',
  )
  const [idx, pick] = useState(days.length - 1)
  const [layer, setLayer] = useState<'predicted' | 'observed'>('predicted')
  const d = days[idx],
    score = r.test[model],
    details = r.details[tree]
  const lift = details.noWeather - r.test[tree].mae
  const anomalies = days.filter((day) => day.anomaly > 0).sort((a, b) => b.anomaly - a.anomaly)
  const max = Math.max(0.001, ...details.importance.map((x) => Math.abs(x.delta)))
  const peak = Math.max(1, ...r.seasons.map((s) => s.mean))
  function choose(k: Model) {
    select(k)
    if (k === 'rf' || k === 'xgb') explain(k)
  }
  return (
    <>
      <div className="ml-caption">
        <span>
          September pick · <b>{models[r.selected]}</b>
        </span>
        <span>
          {fmt(r.total, 1)} event hours in 2025 · Trained {new Date(r.trained).toLocaleString()}
        </span>
      </div>
      <div className="ml-stats">
        {[
          ['Mean absolute error', fmt(score.mae, 2) + ' h', models[model]],
          ['Root mean squared error', fmt(score.rmse, 2) + ' h', 'Oct – Dec 2025'],
          ['Hotspot recall', pct(mean(days, 'hit')), 'Top 5 · XGBoost'],
          ['Unusual days', fmt(anomalies.length), 'Isolation Forest'],
        ].map(([label, value, note]) => (
          <div className="panel" key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
            <small>{note}</small>
          </div>
        ))}
      </div>
      <div className="ml-pair">
        <section className="panel">
          <div className="panelhead">
            <h2>Forecast vs observed</h2>
            <select
              aria-label="Forecast model"
              value={model}
              onChange={(e) => choose(e.target.value as Model)}
            >
              {keys.map((k) => (
                <option key={k} value={k}>
                  {models[k]}
                </option>
              ))}
            </select>
          </div>
          <Chart days={days} model={model} idx={idx} pick={pick} />
          <div className="ml-focus">
            <div>
              <small>{dateText(d.date)} · UTC</small>
              <b>{fmt(d.events)} events</b>
            </div>
            <div>
              <small>Observed</small>
              <b className="ml-mint">{fmt(d.actual, 1)} h</b>
            </div>
            <div>
              <small>Estimated</small>
              <b className="ml-blue">{fmt(d.estimates[model], 1)} h</b>
            </div>
            <div>
              <small>Estimate − observed</small>
              <b>{signed(d.estimates[model] - d.actual)} h</b>
            </div>
          </div>
        </section>
        <section className="panel ml-scores">
          <div className="panelhead">
            <h2>Model comparison</h2>
            <small>Hours · Lower MAE is better</small>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Sep MAE</th>
                  <th>Test MAE</th>
                  <th>Test RMSE</th>
                  <th>Test R²</th>
                </tr>
              </thead>
              <tbody>
                {keys.map((k) => (
                  <tr key={k} onClick={() => choose(k)} className={model === k ? 'ml-current' : ''}>
                    <td>
                      <button>{models[k]}</button>
                    </td>
                    <td>{fmt(r.validation[k].mae, 2)}</td>
                    <td>{fmt(r.test[k].mae, 2)}</td>
                    <td>{fmt(r.test[k].rmse, 2)}</td>
                    <td>{r.test[k].r2 === null ? '—' : fmt(r.test[k].r2!, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            September MAE determines the default model. After refitting through September, each
            estimate uses recorded history through the previous day. Select any row to compare.
          </p>
        </section>
      </div>
      <div className="ml-top ml-date">
        <div>
          <b>Daily hotspot test</b>
          <small>Independent XGBoost model · {r.cells} historical cells · 0.5° grid</small>
        </div>
        <div>
          <button aria-label="Previous test day" disabled={!idx} onClick={() => pick(idx - 1)}>
            <ChevronLeft />
          </button>
          <select aria-label="Test day" value={idx} onChange={(e) => pick(Number(e.target.value))}>
            {days.map((day, i) => (
              <option key={day.date} value={i}>
                {dateText(day.date)}, 2025
              </option>
            ))}
          </select>
          <button
            aria-label="Next test day"
            disabled={idx === days.length - 1}
            onClick={() => pick(idx + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="ml-pair">
        <section className="panel">
          <div className="panelhead">
            <h2>Top offshore cells</h2>
            <div className="switch">
              {(['predicted', 'observed'] as const).map((k) => (
                <button key={k} className={layer === k ? 'on' : ''} onClick={() => setLayer(k)}>
                  {k === 'observed' ? 'Observed' : 'Predicted'}
                </button>
              ))}
            </div>
          </div>
          <HotMap cells={d[layer]} layer={layer} />
          <p>
            Color shows relative hours for the displayed cells. Only cells active before October can
            receive predictions. New cells still count in observed results.
          </p>
        </section>
        <section className="panel ml-cells">
          <div className="panelhead">
            <h2>
              {dateText(d.date)} · {layer === 'predicted' ? 'Predicted' : 'Observed'} leaders
            </h2>
            <small>Recall {pct(d.hit)}</small>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Cell center</th>
                  <th>Estimated</th>
                  <th>Observed</th>
                </tr>
              </thead>
              <tbody>
                {d[layer].map((c, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>
                      {(c.lat + 0.25).toFixed(2)}°N · {(c.lon + 0.25).toFixed(2)}°E
                    </td>
                    <td>{c.estimate === null ? 'Unseen' : fmt(c.estimate, 2) + ' h'}</td>
                    <td>{fmt(c.actual, 2)} h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!d[layer].length && <p>No positive values for this day.</p>}
          <p>
            Recall is the share of the day’s top five observed cells among the predicted leaders.
            Days without activity are excluded from the average.
          </p>
          <div className="ml-focus">
            <div>
              <small>Mean daily recall</small>
              <b className="ml-mint">{pct(mean(days, 'hit'))}</b>
            </div>
            <div>
              <small>Prior 7-day average</small>
              <b>{pct(mean(days, 'reference'))}</b>
            </div>
          </div>
        </section>
      </div>
      <div className="ml-pair">
        <section className="panel">
          <div className="panelhead">
            <h2>Feature importance</h2>
            <select
              aria-label="Analysis model"
              value={tree}
              onChange={(e) => explain(e.target.value as Trees)}
            >
              <option value="rf">Random Forest</option>
              <option value="xgb">XGBoost</option>
            </select>
          </div>
          <p>
            Change in test MAE after shuffling each input five times. Larger positive values
            indicate greater reliance. Negative values can reflect noise.
          </p>
          <div className="ml-bars">
            {details.importance.map((v) => (
              <div key={v.name}>
                <small>{v.name}</small>
                <div>
                  <i
                    style={{
                      width: (100 * Math.abs(v.delta)) / max + '%',
                      background: v.delta < 0 ? '#f2b375' : undefined,
                    }}
                  />
                </div>
                <b>{signed(v.delta)} h</b>
              </div>
            ))}
          </div>
        </section>
        <div className="ml-stack">
          <section className="panel">
            <div className="panelhead">
              <h2>Weather contribution</h2>
              <small>{models[tree]}</small>
            </div>
            <div className="ml-focus">
              <div>
                <small>Without weather</small>
                <b>{fmt(details.noWeather, 2)} h</b>
              </div>
              <div>
                <small>With weather</small>
                <b>{fmt(r.test[tree].mae, 2)} h</b>
              </div>
            </div>
            <p>
              <b>
                {Math.abs(lift) < 0.005
                  ? 'No measurable difference'
                  : fmt(Math.abs(lift), 2) + ' h ' + (lift > 0 ? 'lower' : 'higher') + ' test MAE'}
                .
              </b>{' '}
              Both fits use the same dates. Prior-day temperature, wave, wind and current means come
              from 16 sites. This comparison cannot establish causality.
            </p>
          </section>
          <section className="panel">
            <div className="panelhead">
              <h2>Seasonal activity</h2>
              <small>2025 · Observed h/day</small>
            </div>
            <div className="ml-bars">
              {r.seasons.map((s) => (
                <div key={s.name}>
                  <small>{s.name}</small>
                  <div>
                    <i style={{ width: (100 * s.mean) / peak + '%' }} />
                  </div>
                  <b>{fmt(s.mean, 1)}</b>
                </div>
              ))}
            </div>
            <p>
              Includes days without events. January, February and December form one group. A single
              year cannot establish a recurring pattern.
            </p>
          </section>
        </div>
      </div>
      <section className="panel ml-outliers">
        <div className="panelhead">
          <h2>Unusual activity days</h2>
          <small>Isolation Forest · {anomalies.length} flagged</small>
        </div>
        <p>
          Daily hours, event counts, hours per event and departure from the prior week are compared
          with January–September. Positive scores exceed the training threshold. These flags say
          nothing about legality.
        </p>
        {anomalies.length > 0 && (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Observed hours</th>
                  <th>Events</th>
                  <th>Score above threshold</th>
                  <th>Inspect</th>
                </tr>
              </thead>
              <tbody>
                {anomalies.map((a) => (
                  <tr
                    key={a.date}
                    onClick={() => {
                      pick(days.indexOf(a))
                      document.querySelector('.ml-plot')?.scrollIntoView({ block: 'center' })
                    }}
                  >
                    <td>
                      <button className="link">{dateText(a.date)}</button>
                    </td>
                    <td>{fmt(a.actual, 2)}</td>
                    <td>{a.events}</td>
                    <td>{a.anomaly.toFixed(4)}</td>
                    <td>
                      <ArrowRight />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <details className="panel ml-notes">
        <summary>Training dates, data coverage and limitations</summary>
        <p>
          All Sri Lanka EEZ events from {r.dataset}, independent of dashboard filters. The first 14
          days supply history. Jan 15 – Aug 31 is the initial training window, September is
          validation and Oct 1 – Dec 31 is the final test. Test days use earlier observed days as
          inputs. Historical event records and weather may have been revised or published later.
        </p>
        <p>
          Missing marine days use each fit’s training median. Missing daily means in 2025:{' '}
          {Object.entries(r.missing)
            .map(([k, v]) => k + ' ' + v)
            .join(' · ')}
          . MAE is average absolute error. RMSE gives more weight to large errors. Negative R² means
          worse squared error than the test mean.
        </p>
      </details>
    </>
  )
}

function Chart({
  days,
  idx,
  pick,
  model,
}: {
  days: Day[]
  idx: number
  pick: (n: number) => void
  model: Model
}) {
  const top = Math.max(1, ...days.map((d) => Math.max(d.actual, d.estimates[model]))) * 1.06
  const x = (n: number) => (100 * n) / (days.length - 1),
    y = (v: number) => 100 * (1 - v / top)
  const path = (read: (d: Day) => number) => days.map((d, i) => x(i) + ',' + y(read(d))).join(' ')
  const d = days[idx]
  return (
    <div className="ml-chart">
      <div>
        <span className="ml-mint">● Observed</span>
        <span className="ml-blue">● {models[model]}</span>
        <small>Hours · UTC</small>
      </div>
      <div
        className="ml-plot"
        onPointerDown={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          pick(
            Math.min(
              days.length - 1,
              Math.max(0, Math.round(((e.clientX - box.left) / box.width) * (days.length - 1))),
            ),
          )
        }}
      >
        {[0, 25, 50, 75, 100].map((t) => (
          <span key={t} style={{ top: t + '%' }}>
            <small>{fmt((top * (100 - t)) / 100)}</small>
          </span>
        ))}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          width="100%"
          height="100%"
          aria-hidden="true"
        >
          <polyline
            fill="none"
            stroke="#43e2cd"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            points={path((t) => t.actual)}
          />
          <polyline
            fill="none"
            stroke="#80b1ff"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            points={path((t) => t.estimates[model])}
          />
          <line
            x1={x(idx)}
            x2={x(idx)}
            y1="0"
            y2="100"
            stroke="#d2dfeb"
            strokeDasharray="3 4"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {[d.actual, d.estimates[model]].map((v, i) => (
          <i
            key={i}
            style={{ left: x(idx) + '%', top: y(v) + '%', background: i ? '#80b1ff' : '#43e2cd' }}
          />
        ))}
      </div>
      <div className="ml-axis">
        <small>Oct 1</small>
        <small>Nov 1</small>
        <small>Dec 1</small>
        <small>Dec 31</small>
      </div>
      <input
        aria-label="Explore test days"
        type="range"
        min="0"
        max={days.length - 1}
        value={idx}
        onChange={(e) => pick(Number(e.target.value))}
      />
    </div>
  )
}

export function HotMap({ cells, layer }: { cells: Cell[]; layer: 'observed' | 'predicted' }) {
  const ref = useRef<HTMLDivElement>(null)
  const [map, ready] = useState<GLMap>(),
    [failed, fail] = useState(false)
  useEffect(() => {
    const ctrl = new AbortController()
    let m: GLMap | undefined, observer: ResizeObserver | undefined
    request<{ features: { geometry: { coordinates: number[][][][] } }[] }>('/api/region', {
      signal: ctrl.signal,
    })
      .then((r) => {
        if (ctrl.signal.aborted || !ref.current) return
        const instance = (m = setup(ref.current, r.features[0].geometry.coordinates))
        observer = new ResizeObserver(() => {
          instance.resize()
          fit(instance, undefined, 0)
        })
        observer.observe(ref.current)
        instance.on('load', () => {
          if (!ctrl.signal.aborted) ready(instance)
        })
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true)
      })
    return () => {
      ctrl.abort()
      observer?.disconnect()
      m?.remove()
    }
  }, [])
  useEffect(() => {
    if (!map) return
    const metric = layer === 'observed' ? 'actual' : 'estimate'
    const peak = cells[0]?.[metric] || 1
    map.getSource<GeoJSONSource>('cells')?.setData({
      type: 'FeatureCollection',
      features: cells.map((c) => ({
        type: 'Feature',
        geometry: rect([c.lon, c.lat, c.lon + 0.5, c.lat + 0.5]),
        properties: { intensity: (c[metric] ?? 0) / peak },
      })),
    })
  }, [map, cells, layer])
  return (
    <div className="ml-map">
      <div ref={ref} className="gl" />
      {!map && (
        <p>{failed ? 'Map unavailable. Coordinates are shown in the table.' : 'Loading map…'}</p>
      )}
      {map && (
        <>
          <button onClick={() => fit(map)} aria-label="Reset hotspot map">
            Reset map
          </button>
          <small>
            Lower <i /> Higher
          </small>
        </>
      )}
    </div>
  )
}
