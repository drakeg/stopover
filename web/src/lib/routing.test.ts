import { describe, expect, it } from 'vitest'
import {
  bbox, decodePolyline, feetToMeters, metersToFeet, parseOsrm, parsePelias, parseValhalla, poundsToTonnes,
  restrictionsOnRoute, tonnesToPounds, validateVehicle, valhallaRequest, type Restriction, type Vehicle,
} from '../../../supabase/functions/_shared/routing.ts'

// Encodes with the same algorithm, so decode can be checked round-trip.
function encode(coords: [number, number][], precision = 6): string {
  const f = 10 ** precision
  let out = '', pLat = 0, pLng = 0
  const enc = (v: number) => {
    let n = v < 0 ? ~(v << 1) : v << 1
    let s = ''
    while (n >= 0x20) { s += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>= 5 }
    return s + String.fromCharCode(n + 63)
  }
  for (const [lng, lat] of coords) {
    const la = Math.round(lat * f), ln = Math.round(lng * f)
    out += enc(la - pLat) + enc(ln - pLng)
    pLat = la; pLng = ln
  }
  return out
}

const rig: Vehicle = { heightM: 4.11, widthM: 2.59, lengthM: 16.76, weightT: 14.5, propane: true }

describe('polyline', () => {
  it('decodes Google polyline at precision 5 (reference example)', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]])
  })
  it('round-trips precision 6 (Valhalla)', () => {
    const pts: [number, number][] = [[-84.27, 36.01], [-84.123456, 36.2], [-83.9, 35.95]]
    expect(decodePolyline(encode(pts))).toEqual(pts)
  })
})

describe('valhallaRequest', () => {
  it('uses auto costing without a vehicle', () => {
    const b = valhallaRequest([{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }])
    expect(b.costing).toBe('auto')
    expect(b.locations).toEqual([{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }])
    expect(b.costing_options).toBeUndefined()
  })
  it('uses truck costing with dimensions and hazmat for propane', () => {
    const b = valhallaRequest([{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }], rig) as { costing: string; costing_options: { truck: Record<string, number | boolean> } }
    expect(b.costing).toBe('truck')
    expect(b.costing_options.truck).toMatchObject({ height: 4.11, width: 2.59, length: 16.76, weight: 14.5, hazmat: true })
  })
  it('drops hazmat when no propane on board', () => {
    const b = valhallaRequest([{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }], { ...rig, propane: false }) as { costing_options: { truck: { hazmat: boolean } } }
    expect(b.costing_options.truck.hazmat).toBe(false)
  })
})

describe('parsers', () => {
  it('joins Valhalla legs without repeating the join point', () => {
    const r = parseValhalla({ trip: {
      legs: [{ shape: encode([[0, 0], [1, 1]]) }, { shape: encode([[1, 1], [2, 2]]) }],
      summary: { length: 120.5, time: 7200 },
    } })
    expect(r.coords).toEqual([[0, 0], [1, 1], [2, 2]])
    expect(r.distanceMi).toBe(120.5)
    expect(r.durationMin).toBe(120)
  })
  it('throws when Valhalla has no trip', () => {
    expect(() => parseValhalla({})).toThrow(/No driving route/)
  })
  it('converts OSRM metres to miles', () => {
    const r = parseOsrm({ routes: [{ geometry: { coordinates: [[0, 0], [1, 1]] }, distance: 1609.344, duration: 60 }] })
    expect(r.distanceMi).toBeCloseTo(1)
    expect(r.durationMin).toBe(1)
  })
  it('maps Pelias features and drops unlabeled ones', () => {
    expect(parsePelias({ features: [
      { geometry: { coordinates: [-84.27, 36.01] }, properties: { label: 'Oak Ridge, TN, USA' } },
      { geometry: { coordinates: [0, 0] }, properties: {} },
    ] })).toEqual([{ lat: 36.01, lng: -84.27, label: 'Oak Ridge, TN, USA' }])
  })
})

describe('vehicle', () => {
  it('validates realistic RVs', () => {
    expect(validateVehicle(rig)).toBeNull()
    expect(validateVehicle(null)).toBeNull()
    expect(validateVehicle({ ...rig, heightM: 6 })).toMatch(/Height/)
    expect(validateVehicle({ ...rig, weightT: Number.NaN })).toMatch(/Weight/)
  })
  it('converts units both ways', () => {
    expect(feetToMeters(13.5)).toBe(4.11)
    expect(metersToFeet(4.11)).toBe(13.5)
    expect(poundsToTonnes(32000)).toBe(14.51)
    expect(tonnesToPounds(14.52)).toBe(32011)
  })
})

describe('propane restrictions', () => {
  const tunnel: Restriction = {
    id: 't', name: 'Tunnel', kind: 'tunnel', rule: 'No propane', lat: 39.2627, lng: -76.58, radius_m: 500, source_url: null, verified_at: null,
  }
  it('flags a route that passes through the radius', () => {
    expect(restrictionsOnRoute([[-76.6, 39.2627], [-76.56, 39.2627]], [tunnel])).toEqual([tunnel])
  })
  it('ignores a route a few miles away', () => {
    expect(restrictionsOnRoute([[-76.6, 39.33], [-76.56, 39.33]], [tunnel])).toEqual([])
  })
  it('pads the bounding box', () => {
    expect(bbox([[0, 0], [1, 2]], 0.1)).toEqual({ minLng: -0.1, minLat: -0.1, maxLng: 1.1, maxLat: 2.1 })
  })
})
