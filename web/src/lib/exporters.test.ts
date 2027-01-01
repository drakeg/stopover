import { describe, expect, it } from 'vitest'
import { placesToCsv, placesToGpx, tripToGpx } from './exporters'
import type { Place } from './data'

const p: Place = {
  id: '1', user_id: 'u', name: 'Rock & Roll <Museum>', near: 'I-40 exit 356', category: 'Museum',
  notes: 'Big lot, "RV friendly", ok', address: 'Oak Ridge, TN', lat: 36.0104, lng: -84.2696, url: null,
  approximate: false, list_id: 'L', osm_id: null, city: 'Oak Ridge', state: 'TN', country: 'US', visited: false, visited_at: null, created_at: '2026-11-02',
}

describe('placesToGpx', () => {
  it('writes an escaped waypoint', () => {
    const g = placesToGpx([p])
    expect(g).toContain('<wpt lat="36.0104" lon="-84.2696">')
    expect(g).toContain('<name>Rock &amp; Roll &lt;Museum&gt;</name>')
    expect(g).toContain('&quot;RV friendly&quot;')
  })
})

describe('tripToGpx', () => {
  it('writes the route in order, escaped', () => {
    const g = tripToGpx('A & B', { name: 'Home', lat: 1, lng: 2 }, [{ ...p, approximate: true }], { name: 'Camp', lat: 3, lng: 4 })
    expect(g).toContain('<name>A &amp; B</name>')
    expect([...g.matchAll(/rtept lat="([\d.]+)"/g)].map((m) => m[1])).toEqual(['1', '36.0104', '3'])
    expect(g).toContain('ok — (approximate location)</desc>')
  })
})

describe('placesToCsv', () => {
  it('quotes commas and quotes, keeps negatives as numbers', () => {
    const [head, row] = placesToCsv([p]).trim().split('\r\n')
    expect(head.startsWith('name,near,category')).toBe(true)
    expect(row).toContain('"Big lot, ""RV friendly"", ok"')
    expect(row).toContain(',-84.2696,')
  })
  it('stops spreadsheet formulas', () => {
    expect(placesToCsv([{ ...p, name: '=HYPERLINK("x")' }])).toContain(`"'=HYPERLINK(""x"")"`)
  })
})
