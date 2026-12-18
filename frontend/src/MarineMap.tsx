import { useRef, useState, useEffect } from 'react'
import { Map as GLMap, Marker, GeoJSONSource } from 'maplibre-gl'
import { LocateFixed, Plus, Minus } from 'lucide-react'
import { fit, setup } from './geo'
import { Site, Reading, ring, direction, compass } from './marineModel'
import type { Row } from './model'

export const layers = [
  { label: 'Sea temperature', unit: '°C', color: '#ffad78', digits: 1 },
  { label: 'Wave height', unit: 'm', color: '#42e1d3', digits: 2 },
  { label: 'Wind speed', unit: 'km/h', color: '#77b8ff', digits: 1 },
  { label: 'Ocean current', unit: 'km/h', color: '#b59aff', digits: 2 },
]
export function value(n: number | null, k: number) {
  return n == null ? '—' : n.toFixed(layers[k].digits)
}
const palette = ['#689bff', '#59c8fd', '#46e0cb', '#addd8d', '#ffcd75', '#ff926b']
type Props = {
  region: number[][][][]
  sites: Site[]
  focus: number
  choose: (i: number) => void
  km: number
  layer: number
  readings: Reading[]
  rows: Row[]
}
export function MarineMap({ region, sites, focus, choose, km, layer, readings, rows }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [map, ready] = useState<GLMap>(),
    [failed, fail] = useState(false)
  const available = readings.map((r) => r[layer]).filter((v): v is number => v != null)
  const min = Math.min(...available),
    max = Math.max(...available)
  const current = layers[layer]
  useEffect(() => {
    if (!ref.current) return
    let m: GLMap
    try {
      m = setup(ref.current, region)
    } catch {
      fail(true)
      return
    }
    const resize = new ResizeObserver(() => {
      m.resize()
      fit(m, undefined, 0)
    })
    resize.observe(ref.current)
    m.on('load', () => {
      m.addSource('radius', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({
        id: 'disk',
        source: 'radius',
        type: 'fill',
        paint: { 'fill-color': '#57e4d0', 'fill-opacity': 0.1 },
      })
      m.addLayer({
        id: 'rim',
        source: 'radius',
        type: 'line',
        paint: { 'line-color': '#f3ffff', 'line-width': 1.35, 'line-dasharray': [4, 2] },
      })
      m.setLayoutProperty('glow', 'visibility', 'none')
      m.setPaintProperty('points', 'circle-radius', 2)
      m.setPaintProperty('points', 'circle-opacity', 0.65)
      ready(m)
    })
    return () => {
      resize.disconnect()
      m.remove()
    }
  }, [region])
  useEffect(() => {
    if (!map) return
    map.getSource<GeoJSONSource>('radius')?.setData({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [ring(sites[focus], km)] },
    })
    map.getSource<GeoJSONSource>('dots')?.setData({
      type: 'FeatureCollection',
      features: rows.map(({ position: p }) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      })),
    })
  }, [map, sites, focus, km, rows])
  useEffect(() => {
    if (!map) return
    const markers = sites.map((s, i) => {
      const el = document.createElement('button'),
        v = readings[i][layer]
      const deg = direction(readings[i], layer)
      const color =
        v == null ? '#8b9eb1' : palette[max === min ? 2 : Math.round(((v - min) / (max - min)) * 5)]
      el.className = 'sea-pin' + (i === focus ? ' selected' : '')
      el.style.setProperty('--pin', color)
      el.title =
        s.name +
        ' · ' +
        (v == null ? 'Missing' : value(v, layer) + ' ' + current.unit) +
        (deg == null ? '' : (layer === 2 ? ' from ' : ' toward ') + compass(deg))
      el.setAttribute('aria-label', el.title)
      el.setAttribute('aria-pressed', String(i === focus))
      el.textContent = value(v, layer)
      if (deg != null) {
        const arrow = document.createElement('span')
        arrow.textContent = '↑'
        arrow.style.transform = 'rotate(' + (deg + (layer === 2 ? 180 : 0)) + 'deg)'
        el.prepend(arrow)
      }
      el.onclick = () => choose(i)
      return new Marker({ element: el, subpixelPositioning: true })
        .setLngLat([s.lon, s.lat])
        .addTo(map)
    })
    return () => markers.forEach((m) => m.remove())
  }, [map, sites, focus, choose, readings, layer, min, max])
  return (
    <div className="sea-stage">
      <div ref={ref} className="gl" />
      {!map && (
        <div className="geoMsg">
          {failed ? 'WebGL unavailable. Use the location menu above.' : 'Loading marine map…'}
        </div>
      )}
      <div className="sea-zoom">
        <button aria-label="Zoom in" onClick={() => map?.zoomIn()}>
          <Plus />
        </button>
        <button aria-label="Zoom out" onClick={() => map?.zoomOut()}>
          <Minus />
        </button>
        <button aria-label="Fit marine map" onClick={() => map && fit(map)}>
          <LocateFixed />
        </button>
      </div>
      <div className="sea-scale">
        {available.length ? (
          <>
            {value(min, layer)}
            <i />
            {value(max, layer)} {current.unit}
          </>
        ) : (
          'No readings'
        )}
      </div>
      <div className="sea-credit">
        NASA GIBS · Natural Earth · <a href="https://open-meteo.com/">Open-Meteo</a>
      </div>
    </div>
  )
}
