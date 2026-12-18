import { useEffect, useState } from 'react'
import { Activity, Ship, Clock3, Timer, ChevronRight } from 'lucide-react'
import { daily, fmt, vessels, dateText } from './model'
type Days = ReturnType<typeof daily>
function Count({ n, d }: { n: number; d: number }) {
  const [val, set] = useState(n)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      set(n)
      return
    }
    let frame = 0
    const t = performance.now(),
      tick = (now: number) => {
        const f = Math.min(1, (now - t) / 680)
        set(n * (1 - Math.pow(1 - f, 3)))
        if (f < 1) frame = requestAnimationFrame(tick)
      }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [n])
  return <>{fmt(val, d)}</>
}
function pts(ys: number[], max: number, w: number, h: number) {
  if (ys.length === 1)
    return '0,' + (h - (h * ys[0]) / max) + ' ' + w + ',' + (h - (h * ys[0]) / max)
  return ys.map((y, i) => (i * w) / (ys.length - 1) + ',' + (h - (h * y) / max)).join(' ')
}
export function Metrics({
  days,
  n,
  ships,
  hours,
}: {
  days: Days
  n: number
  ships: number
  hours: number
}) {
  const boxes = [
    { icon: Activity, title: 'Fishing events', n, k: 'events', color: '#35dfce' },
    { icon: Ship, title: 'Unique vessels', n: ships, k: 'vessels', color: '#64aeff' },
    { icon: Clock3, title: 'Event hours', n: hours, k: 'hours', color: '#ae98ff' },
    { icon: Timer, title: 'Avg. duration', n: n ? hours / n : 0, k: 'avg', color: '#f6b663' },
  ] as const
  return (
    <div className="metrics">
      {boxes.map(({ icon: Icon, title, n, k, color }, i) => {
        const ys = days.map((b) => b[k]),
          max = Math.max(1, ...ys),
          line = pts(ys, max, 100, 30)
        return (
          <section key={k} className="panel metric">
            <div>
              <span style={{ color, background: color + '15' }}>
                <Icon />
              </span>
              {title}
            </div>
            <b>
              <Count n={n} d={i > 1 ? 2 : 0} />
              {i === 3 && <small> h</small>}
            </b>
            <svg viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id={k} x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor={color} stopOpacity=".28" />
                  <stop offset="1" stopColor={color} stopOpacity="0" />
                </linearGradient>
              </defs>
              <polygon fill={'url(#' + k + ')'} points={'0,34 ' + line + ' 100,34'} />
              <polyline
                fill="none"
                stroke={color}
                strokeWidth="1.6"
                strokeLinejoin="round"
                points={line}
              />
            </svg>
          </section>
        )
      })}
    </div>
  )
}
export function Trend({ days }: { days: Days }) {
  const [metric, change] = useState<'hours' | 'events'>('hours'),
    [index, over] = useState<number | null>(null)
  const ys = days.map((b) => b[metric]),
    max = Math.max(3, ...ys),
    step = Math.pow(10, Math.floor(Math.log10(max / 3)))
  const top = Math.ceil(max / 3 / step) * 3 * step,
    i = index === null ? null : Math.min(index, ys.length - 1)
  const line = pts(ys, top, 400, 120),
    x = (n: number) => (ys.length < 2 ? 50 : (100 * n) / (ys.length - 1))
  const ticks = [
    ...new Set(
      Array.from({ length: Math.min(5, ys.length) }, (_, k) =>
        Math.round((k * (ys.length - 1)) / Math.min(4, Math.max(1, ys.length - 1))),
      ),
    ),
  ]
  return (
    <section className="panel trend">
      <div className="panelhead">
        <h2>Daily activity</h2>
        <div className="switch">
          <button className={metric === 'hours' ? 'on' : ''} onClick={() => change('hours')}>
            Hours
          </button>
          <button className={metric === 'events' ? 'on' : ''} onClick={() => change('events')}>
            Events
          </button>
        </div>
      </div>
      <div
        className="plot"
        tabIndex={0}
        aria-label="Daily values. Use left and right arrows to inspect."
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            over(Math.min(ys.length - 1, Math.max(0, (i ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))))
          }
        }}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          over(Math.max(0, Math.round(((ys.length - 1) * (e.clientX - rect.left)) / rect.width)))
        }}
        onPointerLeave={() => over(null)}
        onBlur={() => over(null)}
      >
        {[0, 1, 2, 3].map((j) => (
          <div key={j} className="gridLine" style={{ bottom: (j * 100) / 3 + '%' }}>
            <span>{fmt((top * j) / 3)}</span>
          </div>
        ))}
        <svg viewBox="0 0 400 120" preserveAspectRatio="none">
          <defs>
            <linearGradient id="area" x2="0" y2="1">
              <stop stopColor="#1de8cf" stopOpacity=".32" />
              <stop offset="1" stopColor="#1de8cf" stopOpacity=".02" />
            </linearGradient>
          </defs>
          <polygon points={'0,120 ' + line + ' 400,120'} fill="url(#area)" />
          <polyline
            fill="none"
            stroke="#36e1cb"
            strokeWidth="2.3"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            points={line}
          />
        </svg>
        {ticks.map((k) => (
          <span key={k} className="date" style={{ left: x(k) + '%' }}>
            {dateText(new Date(days[k].date).toISOString())}
          </span>
        ))}
        {i !== null && (
          <>
            <div className="cursor" style={{ left: x(i) + '%' }}>
              <i style={{ bottom: (100 * ys[i]) / top + '%' }} />
            </div>
            <div
              className="charttip"
              style={{ left: 'clamp(0px, ' + x(i) + '% - 68px, 100% - 136px)' }}
            >
              {dateText(new Date(days[i].date).toISOString())} ·{' '}
              {fmt(ys[i], metric === 'events' ? 0 : 2)} {metric === 'events' ? 'events' : 'h'}
            </div>
          </>
        )}
      </div>
    </section>
  )
}
export function Ranking({
  groups,
  pick,
}: {
  groups: ReturnType<typeof vessels>
  pick: (id: string) => void
}) {
  return (
    <section className="panel ranking">
      <div className="panelhead">
        <h2>Top vessels</h2>
        <small>Event hours</small>
      </div>
      <div className="rankrows">
        {!groups.length && <small>No matching vessels</small>}
        {groups.slice(0, 4).map(({ entry: e, hours }) => (
          <button key={e.vessel_id} onClick={() => pick(e.vessel_id!)}>
            <span>{e.name}</span>
            <i>
              <u style={{ width: (100 * hours) / groups[0].hours + '%' }} />
            </i>
            <b>{fmt(hours, 1)} h</b>
            <ChevronRight />
          </button>
        ))}
      </div>
    </section>
  )
}
