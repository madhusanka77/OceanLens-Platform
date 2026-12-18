import { useState, useMemo, useEffect } from 'react'
import {
  Waves,
  Thermometer,
  Wind,
  Navigation,
  MapPin,
  Download,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react'
import { day, daily, fmt, saveCsv, Filter, Row, dateText } from './model'
import { request } from './loader'
import { Archive, direction, compass, meanReading, distance } from './marineModel'
import { MarineMap, layers, value } from './MarineMap'
import { SeaChart } from './SeaChart'
import './marine.css'

export function useMarineOptions() {
  const [focus, choose] = useState(0),
    [radius, setRadius] = useState(100),
    [layer, setLayer] = useState(1)
  const [unit, measure] = useState<'hours' | 'events'>('hours')
  return { focus, choose, radius, setRadius, layer, setLayer, unit, measure }
}
type Props = {
  options: ReturnType<typeof useMarineOptions>
  region: number[][][][]
  rows: Row[]
  f: Filter
  partial: boolean
}
const icons = [Thermometer, Waves, Wind, Navigation]
const iso = (stamp: number) => new Date(stamp).toISOString().slice(0, 10)
let cache: Archive | undefined

export function Marine(props: Props) {
  const [archive, load] = useState(cache),
    [error, fail] = useState(''),
    [rev, reload] = useState(0)
  useEffect(() => {
    if (cache) {
      load(cache)
      return
    }
    const c = new AbortController()
    fail('')
    request<Archive>('/api/marine', { signal: c.signal })
      .then((d) => {
        if (!c.signal.aborted) {
          cache = d
          load(d)
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message)
      })
    return () => c.abort()
  }, [rev])
  if (!archive)
    return error ? (
      <div className="panel message" role="alert">
        <p>{error}</p>
        <button onClick={() => reload(rev + 1)}>Retry</button>
      </div>
    ) : (
      <p role="status">Loading ocean conditions…</p>
    )
  return <Conditions {...props} archive={archive} />
}
function Conditions({ options, archive, region, rows, f, partial }: Props & { archive: Archive }) {
  const { sites } = archive
  const { focus, choose, radius, setRadius, layer, setLayer, unit, measure } = options
  const [selected, select] = useState<number | null>(null)
  const [page, go] = useState(0)
  const site = sites[focus]
  const offset = (Date.parse(f.from) - Date.parse(archive.start)) / day
  const length = (Date.parse(f.to) - Date.parse(f.from)) / day + 1
  const index = selected == null || selected >= length ? null : selected
  const readings = useMemo(
    () =>
      sites.map((s) =>
        index == null ? meanReading(s.days.slice(offset, offset + length)) : s.days[offset + index],
      ),
    [sites, index, length, offset],
  )
  const nearby = useMemo(
    () => rows.filter((e) => distance(site, e.position) <= radius),
    [rows, site, radius],
  )
  const byDay = useMemo(() => daily(nearby, f), [nearby, f])
  const dates = byDay.map((d) => iso(d.date))
  const series = site.days.slice(offset, offset + length)
  const local = readings[focus]
  const shown = useMemo(
    () =>
      index == null
        ? nearby
        : nearby.filter((r) => r.a < byDay[index].date + day && r.b > byDay[index].date),
    [nearby, byDay, index],
  )
  const hours = index == null ? nearby.reduce((a, e) => a + e.hours, 0) : byDay[index].hours
  const p = Math.min(page, Math.ceil(length / 7) - 1)
  const pick = (d: number | null) => {
    select(d)
    go(d == null ? 0 : Math.floor(d / 7))
  }
  useEffect(() => {
    select(null)
    go(0)
  }, [f.from, f.to])
  function exportDays() {
    const headers = [
      'date_utc',
      'location',
      'latitude',
      'longitude',
      'radius_km',
      'sst_c',
      'wave_m',
      'wind_kmh',
      'wind_from_deg',
      'current_kmh',
      'current_to_deg',
      'nearby_events',
      'nearby_hours',
      'coverage',
      'weather_source',
      'fishing_source',
      'flag_filter',
      'search_filter',
      'vessel_filter',
      'area_filter_wsen',
    ]
    const lines = series.map((r, i) => [
      dates[i],
      site.name,
      site.lat,
      site.lon,
      radius,
      r[0],
      r[1],
      r[2],
      direction(r, 2)?.toFixed(1),
      r[3],
      direction(r, 3)?.toFixed(1),
      partial && !byDay[i].events ? null : byDay[i].events,
      partial && !byDay[i].events ? null : byDay[i].hours.toFixed(5),
      partial ? 'Partial sample' : 'Saved GFW events',
      'Daily means by OceanLens via https://open-meteo.com/ CC BY 4.0, Copernicus Marine, ECMWF/C3S ERA5, NOAA, DWD',
      'Powered by Global Fishing Watch. https://globalfishingwatch.org/ CC BY-NC 4.0',
      f.flag,
      f.q,
      f.vessel,
      f.area?.join(' '),
    ])
    saveCsv(
      'OceanLens-marine-' + site.name.replaceAll(' ', '-') + '-' + f.from + '_' + f.to + '.csv',
      [headers, ...lines],
    )
  }
  return (
    <div className="marine">
      <div className="sea-toolbar">
        <MapPin />
        <select
          aria-label="Marine location"
          value={focus}
          onChange={(e) => choose(+e.target.value)}
        >
          {sites.map((s, i) => (
            <option key={s.name} value={i}>
              {s.name}
            </option>
          ))}
        </select>
        <small>
          {site.lat.toFixed(2)}°N · {site.lon.toFixed(2)}°E
        </small>
        <label>
          Fishing radius
          <select
            aria-label="Fishing radius"
            value={radius}
            onChange={(e) => setRadius(+e.target.value)}
          >
            {[50, 100, 150, 200].map((v) => (
              <option key={v} value={v}>
                {v} km
              </option>
            ))}
          </select>
        </label>
        <span className="sea-time">
          {index == null ? 'Period averages' : dateText(dates[index]) + ' · Daily averages'}
        </span>
        <button className="primary" onClick={exportDays}>
          <Download />
          Daily CSV
        </button>
      </div>
      <div className="metrics sea-cards">
        {layers.map((item, k) => {
          const Icon = icons[k],
            deg = direction(local, k)
          const count = series.filter((r) => r[k] != null).length
          return (
            <button
              key={item.label}
              className="panel sea-card"
              style={{ '--tone': item.color } as React.CSSProperties}
              aria-pressed={layer === k}
              onClick={() => setLayer(k)}
            >
              <span>
                <Icon />
                {item.label}
              </span>
              <strong>
                {value(local[k], k)} <small>{item.unit}</small>
              </strong>
              <small>
                {local[k] == null
                  ? 'Missing reading'
                  : k >= 2
                    ? deg == null
                      ? 'Variable direction'
                      : (k === 2 ? 'From ' : 'Toward ') + compass(deg)
                    : index == null
                      ? count + ' / ' + length + ' days'
                      : k === 1
                        ? 'Significant wave height'
                        : 'Sea surface'}
              </small>
            </button>
          )
        })}
      </div>
      <div className="sea-grid">
        <section className="panel sea-map">
          <div className="panelhead">
            <h2>{layers[layer].label} map</h2>
            <small>{sites.length} offshore points</small>
          </div>
          <MarineMap
            region={region}
            sites={sites}
            focus={focus}
            choose={choose}
            km={radius}
            layer={layer}
            readings={readings}
            rows={shown}
          />
          <div className="sea-controls">
            <button aria-pressed={index === null} onClick={() => pick(null)}>
              Period mean
            </button>
            <button
              aria-label="Previous day"
              className="bare"
              disabled={!index}
              onClick={() => pick((index ?? 1) - 1)}
            >
              <ChevronLeft />
            </button>
            <input
              aria-label="Map day"
              type="range"
              min={0}
              max={length - 1}
              value={index ?? 0}
              onChange={(e) => pick(+e.target.value)}
              onClick={(e) => pick(+e.currentTarget.value)}
            />
            <button
              className="bare"
              aria-label="Next day"
              disabled={index === length - 1}
              onClick={() => pick((index ?? -1) + 1)}
            >
              <ChevronRight />
            </button>
            <button className="link" onClick={() => pick(index ?? 0)}>
              {index == null ? 'Daily' : dateText(dates[index])}
            </button>
          </div>
        </section>
        <div className="sea-comp">
          <section className="panel sea-counts">
            <div>
              <small>
                Within {radius} km · {index == null ? 'Selected range' : dateText(dates[index])}
              </small>
              <h2>{site.name}</h2>
            </div>
            <span>
              <b>{partial && !shown.length ? '—' : fmt(shown.length)}</b>
              <small>Events</small>
            </span>
            <span>
              <b>{partial && !shown.length ? '—' : fmt(hours, 1)} h</b>
              <small>Event hours</small>
            </span>
          </section>
          <section className="panel sea-chart">
            <div className="panelhead">
              <h2>Weather & fishing</h2>
              <div className="switch">
                {(['hours', 'events'] as const).map((u) => (
                  <button key={u} className={unit === u ? 'on' : ''} onClick={() => measure(u)}>
                    {u === 'hours' ? 'Hours' : 'Events'}
                  </button>
                ))}
              </div>
            </div>
            <SeaChart
              xs={series.map((r) => r[layer])}
              ys={byDay.map((d) => (partial && !d.events ? null : d[unit]))}
              dates={dates}
              k={layer}
              pick={pick}
              selected={index}
              unit={unit}
              partial={partial}
            />
          </section>
        </div>
      </div>
      <p className="sea-help">
        Select a card to change layers, a map value to change location, or a chart day to inspect
        it. {layer >= 2 ? 'Arrows show the direction of travel. ' : ''}Dots show filtered event
        positions in the circle. The chart always covers the date range.
      </p>
      <section className="panel daily-sea">
        <div className="panelhead">
          <h2>Daily conditions</h2>
          <small>{site.name} · UTC</small>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Date',
                  'Sea temp.',
                  'Waves',
                  'Wind · from',
                  'Current · toward',
                  'Events',
                  'Event hours',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.slice(p * 7, p * 7 + 7).map((r, j) => {
                const d = p * 7 + j,
                  b = byDay[d]
                return (
                  <tr key={d} className={index === d ? 'day-on' : ''} onClick={() => pick(d)}>
                    <td>
                      <button>{dateText(dates[d])}</button>
                    </td>
                    {layers.map((l, k) => {
                      const deg = direction(r, k)
                      return (
                        <td key={k}>
                          {r[k] == null ? '—' : value(r[k], k) + ' ' + l.unit}
                          {deg == null ? '' : ' · ' + compass(deg)}
                        </td>
                      )
                    })}
                    <td>{partial && !b.events ? '—' : fmt(b.events)}</td>
                    <td>{partial && !b.events ? '—' : fmt(b.hours, 2) + ' h'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="pager">
          <small>
            {p * 7 + 1}–{Math.min(length, (p + 1) * 7)} of {length} days
          </small>
          <button aria-label="Previous days" disabled={!p} onClick={() => go(p - 1)}>
            <ChevronLeft />
          </button>
          <button aria-label="More days" disabled={(p + 1) * 7 >= length} onClick={() => go(p + 1)}>
            <ChevronRight />
          </button>
        </div>
      </section>
      <div className="sea-notes">
        <p>
          Daily model estimates from{' '}
          <a href="https://open-meteo.com/en/docs/marine-weather-api">Open-Meteo Marine</a> and{' '}
          <a href="https://open-meteo.com/en/docs/historical-weather-api">ERA5 wind</a> ·{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a> · Aggregated by
          OceanLens. For historical analysis only.
        </p>
        <details>
          <summary>Coverage, providers and calculation</summary>
          <p>
            Requested point {site.lat}°N, {site.lon}°E. Returned grids (latitude, longitude) —
            marine {site.marineGrid.join(', ')}, wind {site.windGrid.join(', ')}. Retrieved{' '}
            {archive.retrieved}. The location names identify sampling points. Model estimates may
            differ from conditions at an event position.
          </p>
          <p>
            Daily means require 18 valid hourly values. Missing values are blank in CSV. Wind at 10
            m is reported from its source and currents toward their destination. Directions use mean
            velocity vectors. Local hours use event positions inside the chosen radius, clipped by
            UTC dates. A multi-day event counts in each active day and once in the range. Pearson r
            uses at least seven paired days with variation. Seasonality, AIS gaps and other factors
            can affect comparisons.
          </p>
          <p>
            Generated using E.U. Copernicus Marine Service Information (Météo-France), Copernicus
            Climate Change Service information (ECMWF ERA5), and Open-Meteo marine model providers
            including ECMWF, DWD and NOAA NCEP. The background uses NASA Blue Marble imagery from
            August 2004.
          </p>
        </details>
      </div>
    </div>
  )
}
