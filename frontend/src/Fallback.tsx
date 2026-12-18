import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, LocateFixed, Maximize2, Minimize2 } from 'lucide-react'
import land from './coast.json'
import { Row, fmt } from './model'

type XY = number[]
type View = { x: number; y: number; z: number }
const home = { x: 81.08, y: 7.04, z: 1 }
function scale(w: number, h: number, v: View) {
  return Math.min(w / 9.6, h / (w < 550 ? 11.35 : 10.1)) * v.z
}
export function Fallback({
  rows,
  region,
  open,
  large,
  expand,
}: {
  rows: Row[]
  region: number[][][][]
  open: (r: Row) => void
  large: boolean
  expand: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    drag = useRef<number[] | null>(null)
  const [v, view] = useState(home),
    [density, layer] = useState(false)
  const [size, resize] = useState([0, 0]),
    [w, h] = size
  const [tip, hover] = useState<{ e: Row; x: number; y: number } | null>(null)
  const points = useRef<[number, number, Row][]>([])
  useEffect(() => {
    const ro = new ResizeObserver(([r]) => resize([r.contentRect.width, r.contentRect.height]))
    ro.observe(canvas.current!)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (!w || !h) return
    hover(null)
    const el = canvas.current!,
      c = el.getContext('2d')!,
      dpr = Math.min(devicePixelRatio, 2)
    el.width = w * dpr
    el.height = h * dpr
    c.scale(dpr, dpr)
    const s = scale(w, h, v),
      X = (a: number) => w / 2 + (a - v.x) * s * 0.993,
      Y = (b: number) => h / 2 - (w < 550 ? 10 : 0) + (v.y - b) * s
    const path = (ring: XY[]) => {
      ring.forEach(([x, y], j) => (j ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))))
      c.closePath()
    }
    const g = c.createRadialGradient(w * 0.48, h * 0.44, 0, w * 0.48, h * 0.44, w * 0.76)
    g.addColorStop(0, '#0e344a')
    g.addColorStop(1, '#061424')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    c.strokeStyle = '#74adc51b'
    c.lineWidth = 1
    c.beginPath()
    for (let i = 55; i <= 106; i += v.z > 2 ? 1 : 2) {
      c.moveTo(X(i), 0)
      c.lineTo(X(i), h)
    }
    for (let i = -8; i < 26; i += v.z > 2 ? 1 : 2) {
      c.moveTo(0, Y(i))
      c.lineTo(w, Y(i))
    }
    c.stroke()
    c.beginPath()
    region.forEach((poly) => poly.forEach(path))
    c.fillStyle = '#16c4c30b'
    c.fill('evenodd')
    c.setLineDash([5, 4])
    c.strokeStyle = '#50dfd9b8'
    c.lineWidth = 1.3
    c.stroke()
    c.setLineDash([])
    c.beginPath()
    land.forEach(path)
    c.lineJoin = 'round'
    c.strokeStyle = '#356d8518'
    for (const line of [23, 14, 7]) {
      c.lineWidth = line
      c.stroke()
    }
    c.fillStyle = '#233d50'
    c.fill('nonzero')
    c.lineWidth = 1
    c.strokeStyle = '#426078'
    c.stroke()
    c.textAlign = 'center'
    c.font = '500 10px Inter Variable, sans-serif'
    c.fillStyle = '#88a4b7'
    c.fillText('I N D I A', X(77.7), Y(10.5))
    c.fillStyle = '#acc2ce'
    c.fillText('Sri Lanka', X(80.72), Y(7.65))
    c.fillStyle = '#688da5'
    c.font = 'italic 12px Georgia'
    if (X(76.35) > 46) c.fillText('Indian Ocean', X(76.35), Y(4.1))
    points.current = rows.map((r) => [X(r.position.lon), Y(r.position.lat), r])
    if (density) {
      const scratch = document.createElement('canvas')
      scratch.width = Math.ceil(w)
      scratch.height = Math.ceil(h)
      // Sum a compact kernel per visible point before applying the color ramp.
      const a = scratch.getContext('2d')!,
        rad = Math.max(9, Math.min(22, s * 0.29))
      const W = scratch.width,
        H = scratch.height
      const heat = new Float32Array(W * H)
      let max = 0
      for (const [x, y] of points.current) {
        for (let yy = Math.max(0, Math.floor(y - rad)); yy <= Math.min(H - 1, y + rad); yy++) {
          for (let xx = Math.max(0, Math.floor(x - rad)); xx <= Math.min(W - 1, x + rad); xx++) {
            const k = Math.max(0, 1 - ((xx - x) ** 2 + (yy - y) ** 2) / (rad * rad))
            const j = yy * W + xx
            heat[j] += k * k * k
            max = Math.max(max, heat[j])
          }
        }
      }
      const im = a.createImageData(W, H),
        buf = im.data
      const ramp = [
        [25, 137, 230],
        [12, 214, 221],
        [107, 252, 182],
        [255, 221, 103],
        [255, 116, 63],
      ]
      for (let i = 0; i < buf.length; i += 4) {
        const t = Math.sqrt(heat[i / 4] / (max || 1)),
          u = Math.min(3.999, t * 4),
          j = Math.floor(u)
        for (let ch = 0; ch < 3; ch++)
          buf[i + ch] = ramp[j][ch] + (ramp[j + 1][ch] - ramp[j][ch]) * (u - j)
        buf[i + 3] = Math.min(243, t * 570)
      }
      a.putImageData(im, 0, 0)
      c.drawImage(scratch, 0, 0)
    } else {
      const r = rows.length > 350 ? 1.65 : 3.5
      for (const [x, y] of points.current) {
        c.beginPath()
        c.arc(x, y, r * 2.4, 0, Math.PI * 2)
        c.fillStyle = '#14edda18'
        c.fill()
        c.beginPath()
        c.arc(x, y, r, 0, Math.PI * 2)
        c.fillStyle = '#55f9daaf'
        c.fill()
      }
    }
  }, [w, h, v, rows, region, density])
  function nearest(x: number, y: number) {
    let best = 13,
      o = null
    for (const [a, b, r] of points.current) {
      const dist = Math.hypot(x - a, y - b)
      if (dist < best) {
        best = dist
        o = { e: r, x: a, y: b }
      }
    }
    return o
  }
  function zoom(f: number) {
    view((prev) => ({ ...prev, z: Math.max(1, Math.min(8, prev.z * f)) }))
  }
  return (
    <section className={'panel mapPanel' + (large ? ' large' : '')}>
      <div className="panelhead">
        <h2>Activity map</h2>
        <div className="switch">
          {['Points', 'Density'].map((s, i) => (
            <button key={s} className={density === !!i ? 'on' : ''} onClick={() => layer(!!i)}>
              {s}
            </button>
          ))}
        </div>
        <button
          aria-label={large ? 'Back to overview' : 'Expand map'}
          title={large ? 'Back to overview' : 'Expand map'}
          className="bare"
          onClick={expand}
        >
          {large ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div className="stage">
        <canvas
          ref={canvas}
          aria-label="Map of apparent fishing events in the Sri Lankan EEZ"
          style={{ cursor: tip ? 'pointer' : 'grab' }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = [e.clientX, e.clientY, v.x, v.y]
          }}
          onPointerLeave={() => hover(null)}
          onPointerCancel={() => {
            drag.current = null
          }}
          onPointerMove={(e) => {
            if (!drag.current) {
              hover(nearest(e.nativeEvent.offsetX, e.nativeEvent.offsetY))
              return
            }
            const [x, y, a, b] = drag.current,
              s = scale(w, h, v)
            view({
              ...v,
              x: Math.min(87, Math.max(75, a - (e.clientX - x) / (s * 0.993))),
              y: Math.min(13, Math.max(1, b + (e.clientY - y) / s)),
            })
          }}
          onPointerUp={(e) => {
            const d = drag.current
            drag.current = null
            if (d && Math.hypot(e.clientX - d[0], e.clientY - d[1]) < 5) {
              const o = nearest(e.nativeEvent.offsetX, e.nativeEvent.offsetY)
              if (o) open(o.e)
            }
          }}
        />
        <div className="zoom">
          <button aria-label="Zoom in" disabled={v.z >= 8} onClick={() => zoom(1.6)}>
            <Plus />
          </button>
          <button aria-label="Zoom out" disabled={v.z <= 1} onClick={() => zoom(1 / 1.6)}>
            <Minus />
          </button>
          <button aria-label="Reset map" title="Reset map" onClick={() => view(home)}>
            <LocateFixed />
          </button>
        </div>
        {tip && (
          <div
            className="maptip"
            style={{
              left: Math.min(w - 168, Math.max(5, tip.x + 10)),
              top: Math.max(4, tip.y - 62),
            }}
          >
            {tip.e.name}
            <br />
            {fmt(tip.e.hours, 2)} h · {tip.e.start.slice(5, 10)}
          </div>
        )}
        <div className="legend">
          {density ? (
            <>
              <span>Low</span>
              <i className="ramp" />
              High
            </>
          ) : (
            <>
              <i className="dot" />
              Event position
            </>
          )}
          <i className="dash" />
          EEZ
        </div>
      </div>
    </section>
  )
}
