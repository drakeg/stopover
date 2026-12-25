// Driving routes through Stadia Maps (hosted Valhalla), with RV-aware `truck` costing
// when a vehicle is given, and the OSRM demo server as fallback.
// POST { points: LatLng[], vehicle?: Vehicle }
//   → { coords, distanceMi, durationMin, provider, fallback, vehicleApplied, propane: Restriction[] }
// Every route with propane on board is also checked against public.propane_restrictions.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import {
  bbox, parseOsrm, parseValhalla, restrictionsOnRoute, validateVehicle, valhallaRequest,
  type LatLng, type Restriction, type RouteResult, type Vehicle,
} from '../_shared/routing.ts'
import { STADIA, cors, db, fetchWithTimeout, json, logCall, stadiaKey, underLimit, userFrom } from '../_shared/server.ts'

const OSRM = 'https://router.project-osrm.org'

const validPoints = (p: unknown): p is LatLng[] =>
  Array.isArray(p) && p.length >= 2 && p.length <= 25 &&
  p.every((x) => typeof x?.lat === 'number' && typeof x?.lng === 'number' && Math.abs(x.lat) <= 90 && Math.abs(x.lng) <= 180)

async function viaStadia(points: LatLng[], vehicle: Vehicle | null, key: string): Promise<RouteResult> {
  const res = await fetchWithTimeout(`${STADIA}/route/v1?api_key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(valhallaRequest(points, vehicle)),
  }, 10000)
  if (res.status === 400) {
    // Valhalla answers 400 when no route fits the vehicle; that's an answer, not an outage.
    const d = await res.json().catch(() => ({})) as { error?: string }
    throw Object.assign(new Error(d.error ?? 'No route fits this RV'), { status: 400, noRoute: true })
  }
  if (!res.ok) throw Object.assign(new Error(`Stadia ${res.status}`), { status: res.status })
  return parseValhalla(await res.json())
}

async function viaOsrm(points: LatLng[]): Promise<RouteResult> {
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';')
  const res = await fetchWithTimeout(`${OSRM}/route/v1/driving/${coords}?overview=full&geometries=geojson`, {}, 10000)
  if (!res.ok) throw Object.assign(new Error(`OSRM ${res.status}`), { status: res.status })
  return parseOsrm(await res.json())
}

async function propaneOnRoute(coords: [number, number][]): Promise<Restriction[]> {
  // Wide enough for the largest allowed radius (20 km), so big restrictions centred off the route still count.
  const b = bbox(coords, 0.3)
  const { data, error } = await db.from('propane_restrictions')
    .select('id, name, kind, rule, lat, lng, radius_m, source_url, verified_at')
    .eq('active', true)
    .gte('lat', b.minLat).lte('lat', b.maxLat).gte('lng', b.minLng).lte('lng', b.maxLng)
  if (error) { console.error('propane', error.message); return [] }
  return restrictionsOnRoute(coords, (data ?? []) as Restriction[])
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const userId = await userFrom(req)
  if (!userId) return json({ error: 'Sign in to plan routes' }, 401)

  const body = await req.json().catch(() => ({})) as { points?: unknown; vehicle?: Vehicle | null }
  if (!validPoints(body.points)) return json({ error: 'Send 2–25 points' }, 400)
  const vehicleErr = validateVehicle(body.vehicle)
  if (vehicleErr) return json({ error: vehicleErr }, 400)
  const vehicle = body.vehicle ?? null
  if (!(await underLimit(userId, 'route'))) return json({ error: 'Too many routes — wait a minute and try again.' }, 429)

  const points = body.points
  const key = stadiaKey()
  let route: RouteResult | null = null
  let provider = 'stadia'
  let fallback = false

  if (key) {
    const started = performance.now()
    try {
      route = await viaStadia(points, vehicle, key)
      await logCall({ userId, fn: 'route', provider, ok: true, status: 200, started })
    } catch (e) {
      const err = e as Error & { status?: number; noRoute?: boolean }
      await logCall({ userId, fn: 'route', provider, ok: err.noRoute ?? false, status: err.status, started, error: err.message })
      if (err.noRoute) return json({ error: `No route fits this RV: ${err.message}` }, 422)
    }
  }

  if (!route) {
    provider = 'osrm'; fallback = true
    const started = performance.now()
    try {
      route = await viaOsrm(points)
      await logCall({ userId, fn: 'route', provider, ok: true, status: 200, started, fallback })
    } catch (e) {
      const err = e as Error & { status?: number }
      await logCall({ userId, fn: 'route', provider, ok: false, status: err.status, started, fallback, error: err.message })
      return json({ error: 'Routing is unavailable right now. Try again in a minute.' }, 503)
    }
  }

  // Check propane rules for RVs with propane, and for plain routes too (unknown rig = warn).
  const propane = !vehicle || vehicle.propane ? await propaneOnRoute(route.coords) : []
  return json({ ...route, provider, fallback, vehicleApplied: !!vehicle && provider === 'stadia', propane })
})
