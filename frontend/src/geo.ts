import { Map as GLMap, Marker, GeoJSONSource, StyleSpecification } from 'maplibre-gl'
import type { Feature, Geometry, Polygon, Point, FeatureCollection } from 'geojson'
import type { Bounds, Row, Spot } from './model'
import Supercluster from 'supercluster'
import land from './coast.json'
import west from './blue-west.jpg'
import east from './blue-east.jpg'

export type Mode = 'Points' | 'Clusters' | 'Heatmap' | 'Hotspots'
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }
export function rect([w, s, e, n]: Bounds): Polygon {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [w, s],
        [w, n],
        [e, n],
        [e, s],
        [w, s],
      ],
    ],
  }
}
function feature<T extends Geometry>(
  geometry: T,
  properties: Record<string, number | string> = {},
): Feature<T> {
  return { type: 'Feature', geometry, properties }
}
export function fit(map: GLMap, box?: Bounds, duration = 440) {
  const [w, s, e, n] = box ?? [77, 2.5, 85.25, 11.5]
  const narrow = map.getContainer().clientWidth < 560
  map.fitBounds(
    [
      [w, s],
      [e, n],
    ],
    {
      padding: box
        ? { top: 85, left: 46, right: 60, bottom: 90 }
        : { top: narrow ? 66 : 32, bottom: narrow ? 65 : 42, left: 24, right: 30 },
      maxZoom: 10,
      duration,
    },
  )
}
export function setup(container: HTMLDivElement, region: number[][][][]) {
  const lines: number[][][] = []
  for (let x = 62; x < 100; x += 2)
    lines.push([
      [x, -6],
      [x, 22],
    ])
  for (let y = -6; y < 22; y += 2)
    lines.push([
      [62, y],
      [100, y],
    ])
  const style: StyleSpecification = {
    version: 8,
    sources: {
      west: {
        type: 'image',
        url: west,
        coordinates: [
          [67, 16],
          [81, 16],
          [81, -1],
          [67, -1],
        ],
      },
      east: {
        type: 'image',
        url: east,
        coordinates: [
          [81, 16],
          [95, 16],
          [95, -1],
          [81, -1],
        ],
      },
      grid: { type: 'geojson', data: feature({ type: 'MultiLineString', coordinates: lines }) },
      land: {
        type: 'geojson',
        data: feature({ type: 'MultiPolygon', coordinates: land.map((r) => [[...r, r[0]]]) }),
      },
      zone: { type: 'geojson', data: feature({ type: 'MultiPolygon', coordinates: region }) },
      dots: { type: 'geojson', data: empty },
      selection: { type: 'geojson', data: empty },
      cells: { type: 'geojson', data: empty },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': '#081c30' } },
      ...(['west', 'east'] as const).map((id) => ({
        type: 'raster' as const,
        id,
        source: id,
        paint: { 'raster-opacity': 0.46, 'raster-saturation': -0.56, 'raster-fade-duration': 0 },
      })),
      {
        id: 'graticule',
        type: 'line',
        source: 'grid',
        paint: { 'line-color': '#b2e2ff', 'line-opacity': 0.085 },
      },
      {
        id: 'landfill',
        source: 'land',
        type: 'fill',
        paint: { 'fill-color': '#19374c', 'fill-opacity': 0.82 },
      },
      {
        id: 'landline',
        source: 'land',
        type: 'line',
        paint: { 'line-color': '#6498b0', 'line-opacity': 0.48, 'line-width': 1 },
      },
      {
        id: 'zone',
        source: 'zone',
        type: 'line',
        paint: {
          'line-width': 1.5,
          'line-dasharray': [3, 3],
          'line-color': '#5ae7dc',
          'line-opacity': 0.78,
        },
      },
      {
        id: 'heat',
        source: 'dots',
        type: 'heatmap',
        layout: { visibility: 'none' },
        paint: {
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 10, 6, 16, 9, 25, 12, 38],
          'heatmap-intensity': [
            'interpolate',
            ['linear'],
            ['zoom'],
            4,
            0.22,
            6,
            0.44,
            8,
            0.8,
            11,
            1.45,
          ],
          'heatmap-opacity': 0.94,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(20,65,134,0)',
            0.08,
            'rgba(38,130,225,0.65)',
            0.22,
            '#14c5d6',
            0.42,
            '#5bf5b2',
            0.65,
            '#ffe081',
            0.88,
            '#ff894d',
            1,
            '#ff535b',
          ],
        },
      },
      {
        id: 'glow',
        source: 'dots',
        type: 'circle',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 5, 9, 12],
          'circle-color': '#13efd3',
          'circle-opacity': 0.22,
          'circle-blur': 0.6,
        },
      },
      {
        id: 'points',
        source: 'dots',
        type: 'circle',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 1.8, 7, 3.2, 11, 6],
          'circle-color': '#56f5dc',
          'circle-opacity': 0.85,
          'circle-stroke-color': '#0a3345',
          'circle-stroke-width': 0.35,
        },
      },
      {
        id: 'cells',
        source: 'cells',
        type: 'fill',
        paint: {
          'fill-color': [
            'interpolate',
            ['linear'],
            ['get', 'intensity'],
            0,
            '#1872af',
            0.28,
            '#16c9d9',
            0.55,
            '#4beab2',
            0.75,
            '#f6d368',
            1,
            '#ff744c',
          ],
          'fill-opacity': 0.78,
          'fill-outline-color': '#133046',
        },
      },
      {
        id: 'select',
        type: 'fill',
        source: 'selection',
        paint: { 'fill-opacity': 0.055, 'fill-color': '#ffca7b' },
      },
      {
        id: 'outline',
        type: 'line',
        source: 'selection',
        paint: { 'line-color': '#ffd089', 'line-width': 2 },
      },
    ],
  }
  const map = new GLMap({
    container,
    style,
    center: [81.1, 7],
    zoom: 4.7,
    maxZoom: 12,
    attributionControl: false,
    renderWorldCopies: false,
    dragRotate: false,
    pitchWithRotate: false,
    maxPitch: 0,
    touchPitch: false,
    maxBounds: [
      [67, -1],
      [95, 16],
    ],
    trackResize: false,
  })
  map.touchZoomRotate.disableRotation()
  map.keyboard.disableRotation()
  fit(map, undefined, 0)
  for (const [label, lon, lat] of [
    ['Sri Lanka', 80.72, 7.63],
    ['India', 77.85, 10.55],
    ['Indian Ocean', 75.8, 4.1],
    ['Bay of Bengal', 86.65, 10.15],
  ] as const) {
    const el = document.createElement('span')
    el.className =
      label.includes('Ocean') || label.startsWith('Bay') ? 'geo-label water' : 'geo-label'
    el.textContent = label
    new Marker({ element: el }).setLngLat([lon, lat]).addTo(map)
  }
  return map
}
export function setBase(map: GLMap, sat: boolean) {
  for (const id of ['west', 'east']) {
    map.setPaintProperty(id, 'raster-opacity', sat ? 1 : 0.46)
    map.setPaintProperty(id, 'raster-saturation', sat ? 0 : -0.56)
  }
  map.setPaintProperty('landfill', 'fill-opacity', sat ? 0 : 0.82)
  map.setPaintProperty('landline', 'line-opacity', sat ? 0.05 : 0.48)
  map.setPaintProperty('graticule', 'line-opacity', sat ? 0 : 0.085)
}
export function setBox(map: GLMap, box?: Bounds) {
  map.getSource<GeoJSONSource>('selection')?.setData(box ? feature(rect(box)) : empty)
}
type Pin = Feature<Point, { index: number }>
export function display(
  map: GLMap,
  rows: Row[],
  mode: Mode,
  cells: Spot[],
  order: 'hours' | 'events',
) {
  const dots = map.getSource<GeoJSONSource>('dots')!
  const smoothed = mode === 'Heatmap'
  map.setLayoutProperty('heat', 'visibility', smoothed ? 'visible' : 'none')
  for (const id of ['points', 'glow'])
    map.setLayoutProperty(id, 'visibility', smoothed || mode === 'Hotspots' ? 'none' : 'visible')
  map.setPaintProperty(
    'heat',
    'heatmap-weight',
    rows.length < 100 ? 2.5 : Math.min(1, 3500 / rows.length),
  )
  const max = cells[0]?.[order] || 1
  map.getSource<GeoJSONSource>('cells')!.setData(
    mode === 'Hotspots'
      ? {
          type: 'FeatureCollection',
          features: cells.map((c, index) =>
            feature(rect(c.box), { index, intensity: Math.sqrt(c[order] / max) }),
          ),
        }
      : empty,
  )
  const pins: Pin[] = rows.map(({ position: p }, index) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    properties: { index },
  }))
  if (mode !== 'Clusters') {
    dots.setData(mode === 'Hotspots' ? empty : { type: 'FeatureCollection', features: pins })
    return
  }
  const tree = new Supercluster<{ index: number }>({ radius: 38, extent: 512, maxZoom: 10 }).load(
    pins,
  )
  let markers: Marker[] = []
  function render() {
    markers.forEach((m) => m.remove())
    markers = []
    const z = Math.floor(map.getZoom())
    const singles: Pin[] = []
    for (const item of tree.getClusters([62, -6, 100, 22], z)) {
      const props = item.properties
      if (!('cluster' in props)) {
        singles.push(item as Pin)
        continue
      }
      const pos = item.geometry.coordinates as [number, number]
      const pt = map.project(pos)
      if (
        pt.x < -32 ||
        pt.y < -32 ||
        pt.x > map.getContainer().clientWidth + 32 ||
        pt.y > map.getContainer().clientHeight + 32
      )
        continue
      const el = document.createElement('button')
      el.className =
        'bubble ' + (props.point_count > 99 ? 'big' : props.point_count > 12 ? 'medium' : 'small')
      el.textContent = String(props.point_count)
      el.title = 'Zoom to ' + props.point_count + ' events'
      el.onclick = (e) => {
        e.stopPropagation()
        map.easeTo({
          center: pos,
          zoom: Math.min(12, tree.getClusterExpansionZoom(props.cluster_id) + 0.2),
          duration: 430,
        })
      }
      markers.push(new Marker({ element: el }).setLngLat(pos).addTo(map))
    }
    dots.setData({ type: 'FeatureCollection', features: singles })
  }
  render()
  map.on('moveend', render)
  return () => {
    map.off('moveend', render)
    markers.forEach((m) => m.remove())
  }
}
