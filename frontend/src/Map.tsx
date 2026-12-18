import KDBush from 'kdbush'
import { useEffect, useRef, useState, useMemo } from 'react'
import { Map as GLMap, MapMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  Minus,
  Plus,
  LocateFixed,
  Maximize2,
  Minimize2,
  Scan,
  SquareDashedMousePointer,
  X,
  Layers,
  ArrowUpRight,
} from 'lucide-react'
import { Row, fmt, Bounds, hotspots, spotName } from './model'
import { setup, setBase, setBox, display, Mode, fit } from './geo'
import { Fallback } from './Fallback'

type Props = {
  rows: Row[]
  region: number[][][][]
  open: (r: Row) => void
  large: boolean
  expand: () => void
  area?: Bounds
  onArea: (b?: Bounds) => void
}
const modes: Mode[] = ['Points', 'Clusters', 'Heatmap', 'Hotspots']
export function OceanMap(props: Props) {
  const { rows, region, large, area, onArea, open, expand } = props
  const container = useRef<HTMLDivElement>(null)
  const [map, ready] = useState<GLMap>(),
    [failed, fail] = useState(false)
  const [sat, base] = useState(false),
    [mode, layer] = useState<Mode>('Points')
  const [full, fullscreen] = useState(false),
    [drawing, draw] = useState(false)
  const [order, rank] = useState<'events' | 'hours'>('events')
  const cells = useMemo(
    () => (mode === 'Hotspots' ? hotspots(rows, order) : []),
    [rows, order, mode],
  )
  const spatial = useMemo(() => {
    if (mode !== 'Heatmap' || !rows.length) return
    const index = new KDBush(rows.length)
    for (const r of rows) index.add(r.position.lon, r.position.lat)
    return index.finish()
  }, [rows, mode])
  const [tip, hover] = useState<{ x: number; y: number; text: string }>()
  const [box, drag] = useState<Bounds>()
  const start = useRef<[number, number] | null>(null)
  const [mouse, at] = useState('')
  const [noImage, imageError] = useState(false)
  const focused = useRef<Bounds | undefined>(undefined)
  useEffect(() => {
    if (!container.current || failed) return
    let m: GLMap
    try {
      m = setup(container.current, region)
    } catch {
      fail(true)
      return
    }
    let narrow = container.current.clientWidth < 560
    const observer = new ResizeObserver(() => {
      const now = m.getContainer().clientWidth < 560
      m.resize()
      if (now !== narrow) fit(m, focused.current, 0)
      narrow = now
    })
    observer.observe(container.current)
    m.on('error', (e) => {
      if ('sourceId' in e && (e.sourceId === 'east' || e.sourceId === 'west')) imageError(true)
      else console.warn(e.error)
    })
    m.on('load', () => ready(m))
    return () => {
      observer.disconnect()
      m.remove()
    }
  }, [region, failed])
  useEffect(() => {
    if (map) setBase(map, sat)
  }, [map, sat])
  useEffect(() => {
    if (!map) return
    hover(undefined)
    return display(map, rows, mode, cells, order)
  }, [map, mode, rows, cells, order])
  useEffect(() => {
    if (!map) return
    setBox(map, area)
    if (area || focused.current) fit(map, area)
    focused.current = area
  }, [map, area])
  useEffect(() => {
    if (!map) return
    const id = requestAnimationFrame(() => {
      map.resize()
      fit(map, area, 0)
    })
    return () => cancelAnimationFrame(id)
  }, [large, map, full])
  useEffect(() => {
    if (!map) return
    function interact(e: MapMouseEvent, clicked: boolean) {
      if (!map || map.isMoving()) return
      const { x, y } = e.point
      const hot = mode === 'Hotspots'
      const pad = hot ? 0 : 6
      const [hit] = map.queryRenderedFeatures(
        [
          [x - pad, y - pad],
          [x + pad, y + pad],
        ],
        { layers: [hot ? 'cells' : 'points'] },
      )
      const index = hit?.properties.index
      const c = cells[index]
      let r = rows[index]
      if (spatial) {
        const sw = map.unproject([x - 14, y + 14]),
          ne = map.unproject([x + 14, y - 14])
        let best = 14
        for (const i of spatial.range(sw.lng, sw.lat, ne.lng, ne.lat)) {
          const row = rows[i]
          const pt = map.project([row.position.lon, row.position.lat])
          const distance = Math.hypot(pt.x - x, pt.y - y)
          if (distance < best) {
            r = row
            best = distance
          }
        }
      }
      const found = hot ? !!c : !!r
      map.getCanvas().style.cursor = found ? 'pointer' : ''
      if (!clicked)
        at(
          Math.abs(e.lngLat.lat).toFixed(3) +
            (e.lngLat.lat < 0 ? '°S  ' : '°N  ') +
            e.lngLat.lng.toFixed(3) +
            '°E',
        )
      if (!found) {
        hover(undefined)
        return
      }
      if (clicked) {
        hover(undefined)
        if (hot) {
          onArea(c.box)
          layer('Points')
        } else open(r)
      } else {
        const text = hot
          ? fmt(c.events) + ' events · ' + fmt(c.hours, 1) + ' h · ' + c.ships.size + ' vessels'
          : r.name + ' · ' + fmt(r.hours, 2) + ' h'
        hover({
          x: Math.max(6, Math.min(x + 10, map.getContainer().clientWidth - 209)),
          y: Math.max(7, y - 56),
          text,
        })
      }
    }
    const move = (e: MapMouseEvent) => interact(e, false),
      click = (e: MapMouseEvent) => interact(e, true)
    const clear = () => {
      hover(undefined)
      at('')
    }
    map.on('mousemove', move)
    map.on('click', click)
    map.on('mouseout', clear)
    map.on('movestart', clear)
    return () => {
      map.off('mousemove', move)
      map.off('click', click)
      map.off('mouseout', clear)
      map.off('movestart', clear)
    }
  }, [map, mode, cells, rows, open, onArea, spatial])
  function cancel() {
    draw(false)
    drag(undefined)
    start.current = null
  }
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
      if (drawing) cancel()
      else if (full) {
        fullscreen(false)
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      }
    }
    function onFull() {
      if (!document.fullscreenElement) fullscreen(false)
    }
    if (full) document.body.style.overflow = 'hidden'
    document.addEventListener('fullscreenchange', onFull)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('keydown', escape)
      document.removeEventListener('fullscreenchange', onFull)
      document.body.style.overflow = ''
    }
  }, [full, drawing])
  useEffect(
    () => () => {
      if (document.fullscreenElement === document.documentElement)
        document.exitFullscreen().catch(() => {})
    },
    [],
  )
  function toggleFull() {
    cancel()
    if (full) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      fullscreen(false)
    } else {
      fullscreen(true)
      document.documentElement.requestFullscreen?.().catch(() => {})
    }
  }
  function pointer(e: React.PointerEvent<HTMLDivElement>): [number, number] {
    const b = e.currentTarget.getBoundingClientRect()
    return [
      Math.max(0, Math.min(b.width, e.clientX - b.left)),
      Math.max(0, Math.min(b.height, e.clientY - b.top)),
    ]
  }
  if (failed)
    return (
      <div className="failedmap">
        <p>WebGL unavailable. Showing the basic map.</p>
        <Fallback {...props} />
      </div>
    )
  const hot = mode === 'Hotspots'
  return (
    <section className={'panel mapPanel geo' + (large ? ' large' : '') + (full ? ' screen' : '')}>
      <div className="panelhead">
        <h2>Activity map</h2>
        <div className="switch modes">
          {modes.map((m) => (
            <button
              key={m}
              aria-pressed={m === mode}
              className={m === mode ? 'on' : ''}
              onClick={() => {
                cancel()
                layer(m)
              }}
            >
              {m}
            </button>
          ))}
        </div>
        {!full && (
          <button
            className="bare"
            onClick={expand}
            aria-label={large ? 'Back to overview' : 'Expand map'}
            title={large ? 'Back to overview' : 'Expand map'}
          >
            {large ? <Minimize2 /> : <Maximize2 />}
          </button>
        )}
      </div>
      <div className="geobody">
        <div className="stage">
          <div className="gl" ref={container} />
          <div className="maptools">
            <button
              title={sat ? 'Switch to dark map' : 'Switch to satellite imagery'}
              aria-label={sat ? 'Use dark map' : 'Use satellite map'}
              aria-pressed={sat}
              onClick={() => base(!sat)}
            >
              <Layers />
              {sat ? 'Satellite' : 'Dark'}
            </button>
            <button
              className={drawing ? 'drawing' : ''}
              disabled={!map}
              onClick={() => (drawing ? cancel() : draw(true))}
            >
              {drawing ? <X /> : <SquareDashedMousePointer />}
              {drawing ? 'Cancel' : 'Select area'}
            </button>
            {area && (
              <button
                className="cleararea"
                aria-label="Clear selected area"
                title="Clear selected area"
                onClick={() => {
                  cancel()
                  onArea(undefined)
                }}
              >
                Clear <X />
              </button>
            )}
          </div>
          <div className="zoom">
            <button
              aria-label={full ? 'Exit fullscreen' : 'Fullscreen'}
              title={full ? 'Exit fullscreen' : 'Fullscreen'}
              onClick={toggleFull}
            >
              {full ? <Minimize2 /> : <Scan />}
            </button>
            <button aria-label="Zoom in" onClick={() => map?.zoomIn()}>
              <Plus />
            </button>
            <button aria-label="Zoom out" onClick={() => map?.zoomOut()}>
              <Minus />
            </button>
            <button
              aria-label="Reset map"
              title="Fit Sri Lanka EEZ"
              onClick={() => {
                if (map) fit(map)
              }}
            >
              <LocateFixed />
            </button>
          </div>
          {drawing && (
            <div
              className="drawbox"
              onPointerDown={(e) => {
                if (!e.isPrimary) return
                e.currentTarget.setPointerCapture(e.pointerId)
                start.current = pointer(e)
              }}
              onPointerMove={(e) => {
                if (start.current && e.isPrimary) drag([...start.current, ...pointer(e)])
              }}
              onPointerCancel={cancel}
              onPointerUp={(e) => {
                if (!e.isPrimary || !start.current || !map) return
                const end = pointer(e),
                  origin = start.current
                start.current = null
                drag(undefined)
                if (Math.abs(origin[0] - end[0]) < 6 || Math.abs(origin[1] - end[1]) < 6) return
                const a = map.unproject(origin),
                  b = map.unproject(end)
                onArea([
                  Math.min(a.lng, b.lng),
                  Math.min(a.lat, b.lat),
                  Math.max(a.lng, b.lng),
                  Math.max(a.lat, b.lat),
                ])
                cancel()
              }}
            >
              <span>Drag a rectangle to filter events</span>
              {box && (
                <i
                  style={{
                    left: Math.min(box[0], box[2]),
                    top: Math.min(box[1], box[3]),
                    width: Math.abs(box[0] - box[2]),
                    height: Math.abs(box[1] - box[3]),
                  }}
                />
              )}
            </div>
          )}
          {tip && !drawing && (
            <div className="maptip" style={{ left: tip.x, top: tip.y }}>
              {tip.text}
            </div>
          )}
          {!map && <div className="geoMsg">Loading map…</div>}
          {!rows.length && map && <div className="geoMsg">No events in this selection</div>}
          <div className="legend">
            {mode === 'Heatmap' || hot ? (
              <>
                <span>Low</span>
                <i className="ramp" />
                High
              </>
            ) : (
              <>
                <i className="dot" />
                {mode === 'Clusters' ? 'Events per cluster' : 'Event position'}
              </>
            )}
            <i className="dash" />
            EEZ
          </div>
          <div className="sourceLine">
            <span>{mouse}</span>
            {noImage
              ? 'Image unavailable'
              : sat
                ? 'NASA Blue Marble · Aug 2004'
                : 'NASA GIBS · Natural Earth'}{' '}
            ·{' '}
            <a href="https://globalfishingwatch.org/" target="_blank" rel="noreferrer">
              Powered by Global Fishing Watch.
            </a>
          </div>
        </div>
        {hot && (
          <div className="hotlist">
            <div className="hothead">
              <strong>Top 0.5° cells</strong>
              <select
                aria-label="Rank hotspots by"
                value={order}
                onChange={(e) => rank(e.target.value as 'hours' | 'events')}
              >
                <option value="events">Events</option>
                <option value="hours">Hours</option>
              </select>
            </div>
            <div className="spotrows">
              {cells.slice(0, 5).map((cell, i) => (
                <button
                  key={cell.id}
                  onClick={() => {
                    onArea(cell.box)
                    layer('Points')
                  }}
                >
                  <b>{i + 1}</b>
                  <span>
                    {spotName(cell.box)}
                    <small>
                      {fmt(cell.events)} events · {fmt(cell.hours, 1)} h
                    </small>
                  </span>
                  <ArrowUpRight />
                </button>
              ))}
            </div>
            {!cells.length && <small>No matching positions</small>}
          </div>
        )}
      </div>
    </section>
  )
}
