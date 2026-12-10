import { describe, expect, it } from 'vitest'
import { coordsFromUrl, parseCsv, parseGoogleExport, planImport } from './googleImport'
import type { Place } from './supabase'

describe('coordsFromUrl', () => {
  it('reads !3d/!4d, @lat,lng and q= links', () => {
    expect(coordsFromUrl('https://www.google.com/maps/place/X/data=!4m2!3m1!1s0x0:0x1!3d35.6!4d-83.5')).toEqual({ lat: 35.6, lng: -83.5 })
    expect(coordsFromUrl('https://www.google.com/maps/place/X/@36.1,-84.2,15z')).toEqual({ lat: 36.1, lng: -84.2 })
    expect(coordsFromUrl('http://maps.google.com/?q=40.7%2C-74.0')).toEqual({ lat: 40.7, lng: -74 })
  })
  it('returns null without coordinates or for 0,0', () => {
    expect(coordsFromUrl('https://www.google.com/maps/place/X/data=!4m2!3m1!1s0x0:0x1')).toBeNull()
    expect(coordsFromUrl('http://maps.google.com/?q=0,0')).toBeNull()
    expect(coordsFromUrl(null)).toBeNull()
  })
})

describe('parseCsv', () => {
  it('handles quotes, commas, newlines and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi""\nthere"\r\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"\nthere']])
  })
})

describe('parseGoogleExport', () => {
  it('reads Saved Places.json (GeoJSON), falling back to the URL when coordinates are 0,0', () => {
    const json = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { geometry: { coordinates: [-84.1, 35.9] }, properties: { location: { name: 'Cades Cove', address: 'TN' }, Comment: 'Go early', google_maps_url: 'u' } },
        { geometry: { coordinates: [0, 0] }, properties: { location: { name: 'Dropped pin' }, google_maps_url: 'http://maps.google.com/?q=36.5,-82.5' } },
        { geometry: { coordinates: [0, 0] }, properties: { location: { name: 'Mystery' }, google_maps_url: 'http://maps.google.com/?cid=123' } },
      ],
    })
    const rows = parseGoogleExport('Saved Places.json', json)
    expect(rows.map((r) => [r.name, r.lat, r.lng])).toEqual([['Cades Cove', 35.9, -84.1], ['Dropped pin', 36.5, -82.5], ['Mystery', null, null]])
    expect(rows[0]).toMatchObject({ notes: 'Go early', address: 'TN' })
  })
  it('reads a saved-list CSV', () => {
    const csv = 'Title,Note,URL,Comment\r\nBuc-ee\'s,fuel,"https://www.google.com/maps/place/B/@34.1,-84.5,17z",\r\nNo pin,,https://www.google.com/maps/place/N/data=!1s0x1,\r\n'
    expect(parseGoogleExport('Want to go.csv', csv).map((r) => [r.name, r.lat, r.notes])).toEqual([["Buc-ee's", 34.1, 'fuel'], ['No pin', null, null]])
  })
  it('rejects files that are not Google exports', () => {
    expect(() => parseGoogleExport('x.json', '{"foo":1}')).toThrow()
    expect(() => parseGoogleExport('x.csv', 'name,lat\r\na,1')).toThrow(/Title/)
  })
})

describe('planImport', () => {
  const existing = [{ id: '1', name: 'Cades Cove', lat: 35.9, lng: -84.1, approximate: false, osm_id: null }] as Place[]
  it('skips duplicates (in the list and within the file) and rows without a location', () => {
    const plan = planImport([
      { name: 'Cades Cove', lat: 35.9001, lng: -84.1001, notes: null, address: null, url: null },
      { name: 'Clingmans Dome', lat: 35.56, lng: -83.5, notes: null, address: null, url: null },
      { name: 'Clingmans Dome', lat: 35.56, lng: -83.5, notes: null, address: null, url: null },
      { name: 'Mystery', lat: null, lng: null, notes: null, address: null, url: null },
    ], existing)
    expect(plan.toAdd.map((p) => p.name)).toEqual(['Clingmans Dome'])
    expect(plan.duplicates).toEqual(['Cades Cove', 'Clingmans Dome'])
    expect(plan.noLocation).toEqual(['Mystery'])
  })
})
