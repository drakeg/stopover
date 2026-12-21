// Pure helpers shared by the geocode/route Edge Functions. No Deno or network
// code here, so the web app's vitest suite can test it directly.

export type LatLng = { lat: number; lng: number }
export type Located = LatLng & { label: string }

export const KM_PER_MI = 1.609344
export const FT_PER_M = 3.28084
export const LB_PER_T = 2204.62

// ---------- Vehicle (RV profile) ----------
export type Vehicle = { heightM: number; widthM: number; lengthM: number; weightT: number; propane: boolean }

export const feetToMeters = (ft: number) => Math.round((ft / FT_PER_M) * 100) / 100
export const metersToFeet = (m: number) => Math.round(m * FT_PER_M * 10) / 10
export const poundsToTonnes = (lb: number) => Math.round((lb / LB_PER_T) * 100) / 100
export const tonnesToPounds = (t: number) => Math.round(t * LB_PER_T)

/** Rejects nonsense before it reaches the paid router. Returns an error message or null. */
export function validateVehicle(v: Partial<Vehicle> | undefined | null): string | null {
  if (!v) return null
  const inRange = (x: unknown, lo: number, hi: number) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi
  if (!inRange(v.heightM, 1.5, 4.9)) return 'Height must be between 5 and 16 ft'
  if (!inRange(v.widthM, 1.5, 3.0)) return 'Width must be between 5 and 9.8 ft'
  if (!inRange(v.lengthM, 3, 30)) return 'Length must be between 10 and 98 ft'
  if (!inRange(v.weightT, 0.5, 40)) return 'Weight must be between 1,100 and 88,000 lb'
  return null
}

/** Valhalla request body: `truck` costing when a vehicle is given, `auto` otherwise. */
export function valhallaRequest(points: LatLng[], vehicle?: Vehicle | null) {
  const body: Record<string, unknown> = {
    locations: points.map((p) => ({ lat: p.lat, lon: p.lng })),
    costing: vehicle ? 'truck' : 'auto',
    units: 'miles',
    directions_type: 'none',
  }
  if (vehicle) {
    body.costing_options = {
      truck: {
        height: vehicle.heightM,
        width: vehicle.widthM,
        length: vehicle.lengthM,
        weight: vehicle.weightT,
        // RVs are not commercial trucks: no truck-route preference, but avoid roads
        // that ban hazmat when propane is on board.
        hazmat: vehicle.propane,
        use_truck_route: 0,
      },
    }
  }
  return body
}

/** Decodes a Google-style encoded polyline (Valhalla uses precision 6). Returns [lng, lat] pairs. */
export function decodePolyline(str: string, precision = 6): [number, number][] {
  const factor = 10 ** precision
  const out: [number, number][] = []
  let index = 0, lat = 0, lng = 0
  while (index < str.length) {
    for (const axis of [0, 1]) {
      let result = 0, shift = 0, b: number
      do {
        b = str.charCodeAt(index++) - 63
        result |= (b & 0x1f) << shift
        shift += 5
      } while (b >= 0x20)
      const delta = result & 1 ? ~(result >> 1) : result >> 1
      if (axis === 0) lat += delta
      else lng += delta
    }
    out.push([lng / factor, lat / factor])
  }
  return out
}

export type RouteResult = { coords: [number, number][]; distanceMi: number; durationMin: number }

type ValhallaTrip = { trip?: { legs?: { shape: string }[]; summary?: { length: number; time: number } } }

/** Joins every leg's shape into one line (dropping the repeated join point). */
export function parseValhalla(data: ValhallaTrip): RouteResult {
  const t = data.trip
  if (!t?.legs?.length || !t.summary) throw new Error('No driving route found between those points')
  const coords: [number, number][] = []
  for (const leg of t.legs) {
    const pts = decodePolyline(leg.shape)
    coords.push(...(coords.length ? pts.slice(1) : pts))
  }
  return { coords, distanceMi: t.summary.length, durationMin: t.summary.time / 60 }
}

type OsrmResponse = { routes?: { geometry: { coordinates: [number, number][] }; distance: number; duration: number }[] }

export function parseOsrm(data: OsrmResponse): RouteResult {
  const r = data.routes?.[0]
  if (!r) throw new Error('No driving route found between those points')
  return { coords: r.geometry.coordinates, distanceMi: r.distance / 1000 / KM_PER_MI, durationMin: r.duration / 60 }
}

// ---------- Geocoding (Stadia / Pelias response) ----------
type PeliasFeature = {
  geometry: { coordinates: [number, number] }
  properties: { label?: string; name?: string; country_code?: string; country_a?: string }
}

export function parsePelias(data: { features?: PeliasFeature[] }): Located[] {
  return (data.features ?? [])
    .map((f) => ({
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      label: f.properties.label ?? f.properties.name ?? '',
    }))
    .filter((r) => r.label && Number.isFinite(r.lat) && Number.isFinite(r.lng))
}

// ---------- Propane restrictions ----------
export type Restriction = LatLng & { id: string; name: string; kind: string; rule: string; radius_m: number; source_url: string | null; verified_at: string | null }

const R_EARTH_M = 6371008.8
const rad = (d: number) => (d * Math.PI) / 180

/** Distance in metres from a point to a segment, on a local flat projection (fine at < 50 km). */
function pointToSegmentM(p: LatLng, a: [number, number], b: [number, number]): number {
  const k = Math.cos(rad(p.lat))
  const ax = (a[0] - p.lng) * k, ay = a[1] - p.lat
  const bx = (b[0] - p.lng) * k, by = b[1] - p.lat
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0
  const x = ax + t * dx, y = ay + t * dy
  return rad(Math.hypot(x, y)) * R_EARTH_M
}

export function bbox(coords: [number, number][], padDeg = 0.05) {
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity
  for (const [lng, lat] of coords) {
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }
  return { minLng: minLng - padDeg, minLat: minLat - padDeg, maxLng: maxLng + padDeg, maxLat: maxLat + padDeg }
}

/** Restrictions whose radius the route passes through. */
export function restrictionsOnRoute<T extends Restriction>(coords: [number, number][], restrictions: T[]): T[] {
  if (coords.length < 2) return []
  return restrictions.filter((r) => {
    for (let i = 1; i < coords.length; i++) {
      if (pointToSegmentM(r, coords[i - 1], coords[i]) <= r.radius_m) return true
    }
    return false
  })
}

// ---------- Rate limit ----------
export const RATE_LIMIT_PER_MIN = { geocode: 30, reverse: 30, route: 20 } as const

/** Stadia credits logged per successful call. Adjust if the plan prices calls differently. */
export const CREDITS_PER_CALL = 1
