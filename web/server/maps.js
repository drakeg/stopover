// Search and routing. Stadia Maps when STADIA_API_KEY is set, free services otherwise.
// Signed-in users only, limited per user, and every call is logged for the admin health panel.
import {
  CREDITS_PER_CALL, RATE_LIMIT_PER_MIN, bbox, parseOsrm, parsePelias, parseValhalla, restrictionsOnRoute, validateVehicle, valhallaRequest,
} from '../shared/routing.js'
import { getPool } from './db.js'
import { ApiError } from './error.js'
import { sendQueued } from './outbox.js'

const STADIA = 'https://api.stadiamaps.com'
const OSRM = 'https://router.project-osrm.org'
const db = (sql, params) => getPool().query(sql, params)

async function checkLimit(userId, fn, message) {
  const { rows } = await db("select count(*)::int n from public.routing_calls where user_id = $1 and fn = $2 and created_at > now() - interval '1 minute'", [userId, fn])
  if (rows[0].n >= RATE_LIMIT_PER_MIN[fn]) throw new ApiError(429, 'rate_limited', message)
}

// Monitoring must never break a search or a route.
async function logCall(c) {
  try {
    await db(`insert into public.routing_calls (user_id, fn, provider, ok, status, latency_ms, fallback, credits, error)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [c.userId, c.fn, c.provider, c.ok, c.status ?? null, Math.max(0, Math.round(performance.now() - c.started)), Boolean(c.fallback),
      c.ok && c.provider === 'stadia' ? CREDITS_PER_CALL : 0, c.error?.slice(0, 300) ?? null])
    if ((await db('select private.run_upkeep() ran')).rows[0].ran) await sendQueued()
  } catch (e) { console.error('routing log:', e.message) }
}

// A timeout, so a slow provider falls back instead of hanging the app.
const get = (url, init = {}, ms = 8000) => fetch(url, { ...init, signal: AbortSignal.timeout(ms) })
const failed = (who, status) => Object.assign(new Error(`${who} ${status}`), { status })

const isLatLng = (p) => typeof p?.lat === 'number' && typeof p?.lng === 'number' && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180

// { q, near? } → { results, provider }; { reverse: { lat, lng } } → { result, provider }.
// { fallback: true } tells the app to use its free OpenStreetMap search.
export async function geocode(userId, body) {
  const fn = body.reverse ? 'reverse' : 'geocode'
  const started = performance.now()
  if (fn === 'reverse' && !isLatLng(body.reverse)) throw new ApiError(400, 'bad_request', 'Bad location')
  const q = typeof body.q === 'string' ? body.q.trim().slice(0, 200) : ''
  if (fn === 'geocode' && !q) throw new ApiError(400, 'bad_request', 'Missing query')
  await checkLimit(userId, fn, 'Too many searches — wait a minute and try again.')

  const key = process.env.STADIA_API_KEY
  if (!key) {
    await logCall({ userId, fn, provider: 'none', ok: true, started, fallback: true, error: 'no key' })
    return { fallback: true }
  }
  const params = new URLSearchParams({ api_key: key })
  if (fn === 'reverse') {
    params.set('point.lat', body.reverse.lat); params.set('point.lon', body.reverse.lng); params.set('size', '1')
  } else {
    params.set('text', q); params.set('size', '8'); params.set('boundary.country', 'USA,CAN')
    if (isLatLng(body.near)) { params.set('focus.point.lat', body.near.lat); params.set('focus.point.lon', body.near.lng) }
  }
  try {
    const res = await get(`${STADIA}/geocoding/v1/${fn === 'reverse' ? 'reverse' : 'search'}?${params}`, { headers: { Accept: 'application/json' } }, 6000)
    if (!res.ok) throw failed('Stadia', res.status)
    const results = parsePelias(await res.json())
    await logCall({ userId, fn, provider: 'stadia', ok: true, status: res.status, started })
    if (fn === 'geocode') return { provider: 'stadia', results }
    return { provider: 'stadia', result: results[0] ? { name: results[0].label.split(',')[0], address: results[0].label } : null }
  } catch (e) {
    await logCall({ userId, fn, provider: 'stadia', ok: false, status: e.status, started, fallback: true, error: e.message })
    return { fallback: true }
  }
}

async function viaStadia(points, vehicle, key) {
  const res = await get(`${STADIA}/route/v1?api_key=${encodeURIComponent(key)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(valhallaRequest(points, vehicle)),
  }, 10_000)
  if (res.status === 400) {
    // Valhalla answers 400 when no route fits the vehicle; that's an answer, not an outage.
    const d = await res.json().catch(() => ({}))
    throw Object.assign(new Error(d.error ?? 'No route fits this RV'), { status: 400, noRoute: true })
  }
  if (!res.ok) throw failed('Stadia', res.status)
  return parseValhalla(await res.json())
}

async function viaOsrm(points) {
  const res = await get(`${OSRM}/route/v1/driving/${points.map((p) => `${p.lng},${p.lat}`).join(';')}?overview=full&geometries=geojson`, {}, 10_000)
  if (!res.ok) throw failed('OSRM', res.status)
  return parseOsrm(await res.json())
}

async function propaneOnRoute(coords) {
  // Wide enough for the largest allowed radius (20 km), so big restrictions centred off the route still count.
  const b = bbox(coords, 0.3)
  const { rows } = await db(`select id, name, kind, rule, lat, lng, radius_m, source_url, verified_at from public.propane_restrictions
    where active and lat between $1 and $2 and lng between $3 and $4`, [b.minLat, b.maxLat, b.minLng, b.maxLng])
  return restrictionsOnRoute(coords, rows)
}

// { points, vehicle? } → { coords, distanceMi, durationMin, provider, fallback, vehicleApplied, propane }
export async function route(userId, { points, vehicle = null }) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 25 || !points.every(isLatLng)) throw new ApiError(400, 'bad_request', 'Send 2–25 points')
  const bad = validateVehicle(vehicle)
  if (bad) throw new ApiError(400, 'bad_request', bad)
  await checkLimit(userId, 'route', 'Too many routes — wait a minute and try again.')

  const attempt = async (provider, fallback, run) => {
    const started = performance.now()
    try {
      const out = await run()
      await logCall({ userId, fn: 'route', provider, ok: true, status: 200, started, fallback })
      return { ...out, provider, fallback }
    } catch (e) {
      await logCall({ userId, fn: 'route', provider, ok: e.noRoute ?? false, status: e.status, started, fallback, error: e.message })
      if (e.noRoute) throw new ApiError(422, 'no_route', `No route fits this RV: ${e.message}`)
      return null
    }
  }
  const key = process.env.STADIA_API_KEY
  const found = (key && await attempt('stadia', false, () => viaStadia(points, vehicle, key))) || await attempt('osrm', true, () => viaOsrm(points))
  if (!found) throw new ApiError(503, 'no_routing', 'Routing is unavailable right now. Try again in a minute.')

  // Check propane rules for RVs with propane, and for plain routes too (unknown rig = warn).
  const propane = !vehicle || vehicle.propane ? await propaneOnRoute(found.coords) : []
  return { ...found, vehicleApplied: Boolean(vehicle) && found.provider === 'stadia', propane }
}
