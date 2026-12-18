export type Reading = (number | null)[]
export type Point = { lat: number; lon: number }
export type Site = Point & {
  name: string
  days: Reading[]
  marineGrid: number[]
  windGrid: number[]
}
export type Archive = { sites: Site[]; start: string; end: string; retrieved: string }
export function average(ns: (number | null)[]) {
  const valid = ns.filter((n): n is number => n !== null && Number.isFinite(n))
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null
}
export function meanReading(days: Reading[]): Reading {
  return Array.from({ length: 8 }, (_, k) => average(days.map((d) => d[k])))
}
const rad = Math.PI / 180
export function direction(row: Reading, k: number) {
  if (k !== 2 && k !== 3) return null
  const [e, n] = row.slice(k === 2 ? 4 : 6)
  if (e == null || n == null || Math.hypot(e, n) < 0.05) return null
  return (Math.atan2(e, n) / rad + 360) % 360
}
export function compass(deg: number) {
  return (
    ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8] +
    ' ' +
    (Math.round(deg) % 360) +
    '°'
  )
}
export function distance(a: Point, b: Point) {
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lon - b.lon) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)))
}
export function ring(center: Point, km: number) {
  const d = km / 6371,
    lat = center.lat * rad
  const coords = Array.from({ length: 96 }, (_, i) => {
    const a = (i * 2 * Math.PI) / 96
    const y = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(a))
    const x = Math.atan2(
      Math.sin(a) * Math.sin(d) * Math.cos(lat),
      Math.cos(d) - Math.sin(lat) * Math.sin(y),
    )
    return [center.lon + x / rad, y / rad]
  })
  return [...coords, coords[0]]
}
export function pearson(xs: (number | null)[], ys: (number | null)[]) {
  const pairs = xs.flatMap((x, i) => {
    const y = ys[i]
    return x != null && y != null && Number.isFinite(x) && Number.isFinite(y) ? [[x, y]] : []
  })
  const n = pairs.length
  if (n < 7) return { n, r: null }
  const a = average(pairs.map((p) => p[0]))!,
    b = average(pairs.map((p) => p[1]))!
  let aa = 0,
    bb = 0,
    ab = 0
  for (const [x, y] of pairs) {
    aa += (x - a) ** 2
    bb += (y - b) ** 2
    ab += (x - a) * (y - b)
  }
  return {
    n,
    r: aa < 1e-12 || bb < 1e-12 ? null : Math.max(-1, Math.min(1, ab / Math.sqrt(aa * bb))),
  }
}
