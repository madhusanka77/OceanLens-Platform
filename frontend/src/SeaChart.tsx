import { useState } from 'react'
import { fmt, dateText } from './model'
import { layers, value } from './MarineMap'
import { pearson } from './marineModel'
type Props = {
  xs: (number | null)[]
  ys: (number | null)[]
  dates: string[]
  k: number
  partial: boolean
  unit: string
  pick: (d: number) => void
  selected: number | null
}
export function SeaChart({ xs, ys, dates, k, unit, partial, pick, selected }: Props) {
  const [hover, over] = useState<number | null>(null)
  const index = hover ?? selected
  const layer = layers[k]
  const { r, n } = pearson(xs, ys)
  const m = xs.length
  const vals = xs.filter((x): x is number => x != null)
  const lo = vals.length ? Math.min(...vals) : 0,
    hi = vals.length ? Math.max(...vals) : 1
  const pad = Math.max((hi - lo) * 0.12, 0.05)
  const floor = Math.max(0, lo - pad),
    ceil = hi + pad
  const top = Math.max(4, 4 * Math.ceil((Math.max(...ys.map((y) => y ?? 0)) * 1.08) / 4))
  const pos = (i: number) => (100 * (i + 0.5)) / m
  const height = (v: number) => ((v - floor) / (ceil - floor)) * 100
  const ticks = Array.from({ length: Math.min(5, m) }, (_, i) =>
    Math.round(((m - 1) * i) / Math.max(1, Math.min(4, m - 1))),
  )
  const lines = xs
    .map((x, i) =>
      x == null
        ? ''
        : (i === 0 || xs[i - 1] == null ? 'M' : 'L') + pos(i) + ',' + (100 - height(x)),
    )
    .join(' ')
  const cursor = index != null && index < m ? index : null
  return (
    <>
      <div className="sea-key">
        <span style={{ color: layer.color }}>
          ━ {layer.label} ({layer.unit})
        </span>
        <span>▮ Fishing {unit}</span>
      </div>
      <div
        className="sea-plot"
        role="slider"
        aria-label="Inspect daily marine conditions"
        aria-valuemin={1}
        aria-valuemax={m}
        aria-valuenow={(cursor ?? 0) + 1}
        aria-valuetext={dates[cursor ?? 0]}
        tabIndex={0}
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          over(Math.max(0, Math.min(m - 1, Math.floor(((e.clientX - b.left) / b.width) * m))))
        }}
        onClick={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          pick(Math.max(0, Math.min(m - 1, Math.floor(((e.clientX - b.left) / b.width) * m))))
        }}
        onPointerLeave={() => over(null)}
        onKeyDown={(e) => {
          if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
            e.preventDefault()
            const i = Math.min(m - 1, Math.max(0, (cursor ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1)))
            over(i)
            pick(i)
          }
        }}
        onBlur={() => over(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((j) => (
          <div key={j} className="sea-line" style={{ bottom: j * 100 + '%' }}>
            <span>{vals.length ? value(floor + j * (ceil - floor), k) : '—'}</span>
            <span>{fmt(top * j, top < 5 ? 1 : 0)}</span>
          </div>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {ys.map((v, i) =>
            v == null ? null : (
              <rect
                key={i}
                x={pos(i) - 35 / m}
                width={70 / m}
                height={(100 * v) / top}
                y={100 - (100 * v) / top}
                rx={m < 55 ? 0.35 : 0}
                fill={cursor === i ? '#b4d4ff' : '#4879a9'}
                opacity={cursor === i ? 1 : 0.67}
              />
            ),
          )}
          <path
            d={lines}
            fill="none"
            stroke={layer.color}
            strokeWidth="2.4"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {xs.map((v, i) =>
          v !== null && ((xs[i - 1] == null && xs[i + 1] == null) || i === cursor) ? (
            <i
              className="sea-point"
              key={i}
              style={{ left: pos(i) + '%', bottom: height(v) + '%', background: layer.color }}
            />
          ) : null,
        )}
        {ticks.map((i) => (
          <small key={i} style={{ left: pos(i) + '%' }}>
            {dateText(dates[i])}
          </small>
        ))}
        {cursor != null && (
          <>
            <div className="sea-line-x" style={{ left: pos(cursor) + '%' }} />
            <div
              className="sea-tip"
              style={{ left: 'clamp(0px, ' + pos(cursor) + '% - 64px, 100% - 129px)' }}
            >
              <strong>{dateText(dates[cursor])}</strong>
              <span>
                {xs[cursor] == null ? 'No reading' : value(xs[cursor], k) + ' ' + layer.unit}
              </span>
              <span>
                {ys[cursor] == null
                  ? 'No coverage'
                  : fmt(ys[cursor]!, unit === 'hours' ? 2 : 0) + ' ' + unit}
              </span>
            </div>
          </>
        )}
      </div>
      <div className="sea-stat">
        <div>
          <small>Pearson correlation</small>
          <b>{partial || r == null ? '—' : r.toFixed(2)}</b>
        </div>
        <p>
          {partial
            ? 'The sample covers only ten events. Switch to Database to compare daily activity.'
            : n < 7
              ? 'At least 7 paired days are needed.'
              : r == null
                ? 'One series has no variation.'
                : n + ' paired days · An association does not establish cause.'}{' '}
          {n < m && !partial && ' ' + (m - n) + ' missing days excluded.'}
        </p>
      </div>
    </>
  )
}
