import { useMemo, useState } from 'react'
import {
  directionsUrl, formatDuration, formatMiles, getRoute, reverseGeocode, stopsAlongRoute, tripLinks,
  type Located, type MapsApp, type Route,
} from '../lib/geo'
import { getCurrentLocation } from '../lib/location'
import { api } from '../lib/api'
import type { Place, Trip } from '../lib/data'
import { LocationSearch } from './LocationSearch'
import { MapView, type MapPin } from './MapView'
import { StarSummary } from './Reviews'
import { FeaturedAlongRoute } from './Business'
import { RouteNotes, RvPicker } from './RvProfiles'
import { useRvProfiles } from '../lib/useRvProfiles'
import { toVehicle } from '../lib/rv'
import type { Summary } from '../lib/reviews'
import { download, tripToGpx } from '../lib/exporters'
import { filterStops, moveStop, orderStops, stopTypes } from '../lib/tripStops'

const DETOURS = [5, 10, 25, 50, 100]

export function Endpoint({ label, value, onChange, allowHere }: {
  label: string; value: Located | null; onChange: (l: Located) => void; allowHere?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function here() {
    setBusy(true); setErr(null)
    try {
      const p = await getCurrentLocation()
      const r = await reverseGeocode(p).catch(() => null)
      onChange({ ...p, label: r ? `Current location (${r.address.split(',').slice(-4, -2).join(',').trim()})` : 'Current location' })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }
  return (
    <div className="endpoint">
      <div className="endpoint-head">
        <strong>{label}</strong>
        {allowHere && <button className="btn link" onClick={here} disabled={busy}>{busy ? 'Locating…' : '📍 Use my location'}</button>}
      </div>
      {value && <div className="chosen">{value.label}</div>}
      <LocationSearch
        placeholder="City, address or coordinates"
        onSelect={(l) => onChange({ ...l, label: l.label || `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}` })}
      />
      {err && <p className="error">{err}</p>}
    </div>
  )
}

export function TripPlanner({ places, trips, onTripsChanged, defaultDetour = 25, mapsFirst = 'google', summaries = {} }: {
  places: Place[]; trips: Trip[]; onTripsChanged: () => void; defaultDetour?: number; mapsFirst?: MapsApp
  summaries?: Record<string, Summary>
}) {
  const [start, setStart] = useState<Located | null>(null)
  const [end, setEnd] = useState<Located | null>(null)
  const [detour, setDetour] = useState(defaultDetour)
  const [route, setRoute] = useState<Route | null>(null)
  const [busy, setBusy] = useState(false)
  const rv = useRvProfiles()
  const [err, setErr] = useState<string | null>(null)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())

  const [types, setTypes] = useState<Set<string>>(new Set())
  const [order, setOrder] = useState<string[] | null>(null)

  const found = useMemo(
    () => (route ? stopsAlongRoute(places, route.coords, detour) : []),
    [route, places, detour],
  )
  const ordered = useMemo(() => orderStops(found, order), [found, order])
  const typeCounts = useMemo(() => stopTypes(found), [found])
  // A picked type can vanish when the detour shrinks; it mustn't hide everything else.
  const picked = useMemo(() => new Set(typeCounts.map((t) => t.type).filter((t) => types.has(t))), [typeCounts, types])
  const stops = useMemo(() => filterStops(ordered, picked), [ordered, picked])
  const stopPoints = useMemo(() => found.map((s) => ({ lat: s.place.lat, lng: s.place.lng })), [found])
  const chosen = stops.filter((s) => !skipped.has(s.place.id))
  const legsFor = (app: MapsApp) => start && end && route
    ? tripLinks(start, chosen.map((s) => ({ lat: s.place.lat, lng: s.place.lng, name: s.place.name })), end, app)
    : []
  const toggleStop = (id: string) =>
    setSkipped((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const toggleType = (t: string) =>
    setTypes((prev) => {
      const next = new Set(prev)
      if (next.has(t)) next.delete(t)
      else next.add(t)
      return next
    })

  function exportGpx() {
    if (!start || !end) return
    const name = `${start.label.split(',')[0]} to ${end.label.split(',')[0]}`
    const file = `${name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'trip'}.gpx`
    download(file, tripToGpx(name, { ...start, name: start.label }, chosen.map((s) => s.place), { ...end, name: end.label }), 'application/gpx+xml')
  }

  async function plan(s = start, e = end) {
    if (!s || !e) return
    setBusy(true); setErr(null); setOrder(null)
    try { setRoute(await getRoute(s, e, rv.current ? toVehicle(rv.current) : null)) }
    catch (x) { setErr(x instanceof Error ? x.message : 'Routing failed'); setRoute(null) }
    finally { setBusy(false) }
  }

  async function saveTrip() {
    if (!start || !end) return
    const name = prompt('Name this trip', `${start.label.split(',')[0]} → ${end.label.split(',')[0]}`)
    if (!name) return
    const { error } = await api.from('trips').insert({
      name, start_label: start.label, start_lat: start.lat, start_lng: start.lng,
      end_label: end.label, end_lat: end.lat, end_lng: end.lng, max_detour_mi: detour,
    })
    if (error) setErr(error.message)
    else onTripsChanged()
  }

  function loadTrip(t: Trip) {
    const s = { lat: t.start_lat, lng: t.start_lng, label: t.start_label }
    const e = { lat: t.end_lat, lng: t.end_lng, label: t.end_label }
    setStart(s); setEnd(e); setDetour(Number(t.max_detour_mi))
    plan(s, e)
  }

  async function deleteTrip(t: Trip) {
    if (!confirm(`Delete saved trip "${t.name}"?`)) return
    await api.from('trips').delete().eq('id', t.id)
    onTripsChanged()
  }

  const pins: MapPin[] = [
    ...(start ? [{ ...start, id: 'start', title: 'Start', subtitle: start.label, kind: 'endpoint' as const }] : []),
    ...(end ? [{ ...end, id: 'end', title: 'End', subtitle: end.label, kind: 'endpoint' as const }] : []),
    ...stops.map((s, i) => ({
      id: s.place.id, lat: s.place.lat, lng: s.place.lng, title: `${i + 1}. ${s.place.name}`,
      subtitle: `${formatMiles(s.milesFromStart)} mi in · ~${formatMiles(s.offRouteMi)} mi off route`, kind: 'stop' as const,
    })),
  ]

  return (
    <>
      {trips.length > 0 && !route && (
        <section className="card">
          <h2>Saved trips</h2>
          <ul className="trips">
            {trips.map((t) => (
              <li key={t.id}>
                <button className="grow trip-link" onClick={() => loadTrip(t)}>{t.name}</button>
                <button className="btn small danger" aria-label={`Delete ${t.name}`} onClick={() => deleteTrip(t)}>✕</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card stack">
        <h2>Plan a trip</h2>
        <Endpoint label="Starting from" value={start} onChange={setStart} allowHere />
        <Endpoint label="Heading to" value={end} onChange={setEnd} />
        <label>
          How far off the route will you go?
          <div className="chips">
            {DETOURS.map((d) => (
              <button key={d} type="button" className={d === detour ? 'chip on' : 'chip'} onClick={() => setDetour(d)}>{d} mi</button>
            ))}
          </div>
        </label>
        <RvPicker profiles={rv.profiles} value={rv.selected} onChange={rv.setSelected} />
        <button className="btn primary wide" disabled={!start || !end || busy} onClick={() => plan()}>
          {busy ? 'Routing…' : 'Find stops along the way'}
        </button>
        {err && <p className="error">{err}</p>}
      </section>

      {route && (
        <section className="card">
          <div className="trip-summary">
            <span><strong>{formatMiles(route.distanceMi)} mi</strong> · {formatDuration(route.durationMin)} driving</span>
            <button className="btn small" onClick={saveTrip}>Save trip</button>
          </div>
          <RouteNotes route={route} rvName={rv.current?.name} />
          <MapView pins={pins} route={route.coords} height={360} />
          <h3>{found.length ? `${stops.length}${picked.size ? ` of ${found.length}` : ' of your'} places along the way` : 'None of your places are near this route'}</h3>
          {typeCounts.length > 1 && (
            <div className="chips" role="group" aria-label="Show only these types">
              <button type="button" className={picked.size ? 'chip' : 'chip on'} aria-pressed={!picked.size} onClick={() => setTypes(new Set())}>All</button>
              {typeCounts.map(({ type, count }) => (
                <button key={type} type="button" className={picked.has(type) ? 'chip on' : 'chip'} aria-pressed={picked.has(type)} onClick={() => toggleType(type)}>
                  {type} ({count})
                </button>
              ))}
            </div>
          )}
          {!found.length && <p className="muted">Try a wider detour distance, or add more places to your list.</p>}
          {stops.length > 0 && (
            <p className="muted small">
              Uncheck any you'll skip this time{stops.length > 1 ? ', or use the arrows to change the order' : ''}.
              {order && <> <button className="btn link small" onClick={() => setOrder(null)}>Back to road order</button></>}
            </p>
          )}
          <ol className="stops">
            {stops.map((s, i) => (
              <li key={s.place.id} className={skipped.has(s.place.id) ? 'skipped' : ''}>
                <label className="include" aria-label={`Include ${s.place.name}`}>
                  <input type="checkbox" checked={!skipped.has(s.place.id)} onChange={() => toggleStop(s.place.id)} />
                </label>
                <div className="grow">
                  <div className="name">{s.place.name}</div>
                  <div className="muted small">
                    Mile {formatMiles(s.milesFromStart)} · about {formatMiles(s.offRouteMi)} mi off route
                    {s.place.near ? ` · ${s.place.near}` : ''}
                    {s.place.category ? ` · ${s.place.category}` : ''}
                  </div>
                  <StarSummary s={summaries[s.place.id]} small />
                  {s.place.notes && <div className="notes">{s.place.notes}</div>}
                </div>
                <a className="btn small" href={directionsUrl(s.place)} target="_blank" rel="noreferrer">{s.place.approximate ? 'Find' : 'Go'}</a>
                {stops.length > 1 && (
                  <div className="reorder">
                    <button className="btn small" disabled={i === 0} aria-label={`Move ${s.place.name} earlier`}
                      onClick={() => setOrder(moveStop(ordered, stops, s.place.id, -1))}>↑</button>
                    <button className="btn small" disabled={i === stops.length - 1} aria-label={`Move ${s.place.name} later`}
                      onClick={() => setOrder(moveStop(ordered, stops, s.place.id, 1))}>↓</button>
                  </div>
                )}
              </li>
            ))}
          </ol>

          <div className="trip-go stack">
            <strong>Open this trip in{chosen.length ? ` (${chosen.length} stop${chosen.length > 1 ? 's' : ''})` : ''}:</strong>
            {(mapsFirst === 'apple' ? ['apple', 'google'] as MapsApp[] : ['google', 'apple'] as MapsApp[]).map((app) => {
              const legs = legsFor(app)
              const appName = app === 'apple' ? 'Apple Maps' : 'Google Maps'
              return legs.length === 1 ? (
                <a key={app} className={`btn wide big ${app === mapsFirst ? 'primary' : ''}`} href={legs[0].url} target="_blank" rel="noreferrer">
                  {appName}
                </a>
              ) : (
                <div key={app} className="stack">
                  <span className="muted small">{appName} (in {legs.length} parts):</span>
                  {legs.map((l, i) => (
                    <a key={i} className={`btn wide ${app === mapsFirst ? 'primary' : ''}`} href={l.url} target="_blank" rel="noreferrer">
                      Part {i + 1}: {l.label}
                    </a>
                  ))}
                </div>
              )
            })}
            <button className="btn wide" onClick={exportGpx}>Download for a GPS (GPX)</button>
            {chosen.some((s) => s.place.approximate) && (
              <p className="muted small">
                Stops marked approximate are routed to where you saved them, not the place itself. Tap the stop's Find
                button, or fix its pin under My places.
              </p>
            )}
          </div>
          <p className="muted small">“Off route” is straight-line distance; the actual side trip by road will be a bit longer.</p>
        </section>
      )}
      {route && <FeaturedAlongRoute coords={route.coords} maxMi={detour} skipNear={stopPoints} />}
    </>
  )
}
