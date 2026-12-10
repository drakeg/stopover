import type { NewPlace, Place } from './supabase'
import { findDuplicates } from './duplicates'

/** One row from a Google Takeout file, before we know whether it can be saved. */
export type ImportRow = { name: string; lat: number | null; lng: number | null; notes: string | null; address: string | null; url: string | null }

export type ImportPlan = { toAdd: NewPlace[]; duplicates: string[]; noLocation: string[]; tooMany: number }

export const MAX_IMPORT = 500

const num = (s: string) => Number.parseFloat(s)
const valid = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)

/** Pull coordinates out of a Google Maps link when it carries them (most "Saved" list links don't). */
export function coordsFromUrl(url: string | null | undefined): { lat: number; lng: number } | null {
  if (!url) return null
  let u = url
  try { u = decodeURIComponent(url) } catch { /* keep as-is */ }
  const pats = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|center|destination)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
  ]
  for (const re of pats) {
    const m = u.match(re)
    if (m && valid(num(m[1]), num(m[2]))) return { lat: num(m[1]), lng: num(m[2]) }
  }
  return null
}

/** Minimal RFC 4180 CSV reader (quoted fields, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim()))
}

const clean = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : null)
const joinNotes = (...parts: unknown[]) => parts.map(clean).filter(Boolean).join('\n') || null

function fromGeoJson(data: unknown): ImportRow[] {
  const features = (data as { features?: unknown[] })?.features
  if (!Array.isArray(features)) throw new Error('This JSON file isn’t a Google Maps saved places export.')
  return features.flatMap((f) => {
    const feat = f as { geometry?: { coordinates?: unknown[] }; properties?: Record<string, unknown> }
    const p = feat.properties ?? {}
    const loc = (p.location ?? {}) as Record<string, unknown>
    const url = clean(p.google_maps_url) ?? clean(p['Google Maps URL'])
    const name = clean(loc.name) ?? clean(loc['Business Name']) ?? clean(p.Title) ?? clean(p.name) ?? clean(loc.address)
    if (!name) return []
    const [lng, lat] = (feat.geometry?.coordinates ?? []).map(Number)
    const c = valid(lat, lng) ? { lat, lng } : coordsFromUrl(url)
    return [{ name, lat: c?.lat ?? null, lng: c?.lng ?? null, notes: joinNotes(p.Comment, p.comment), address: clean(loc.address) ?? clean(loc.Address), url }]
  })
}

function fromCsv(text: string): ImportRow[] {
  const [head, ...rows] = parseCsv(text)
  if (!head) return []
  const col = (n: string) => head.findIndex((h) => h.trim().toLowerCase() === n)
  const [title, note, url, comment] = ['title', 'note', 'url', 'comment'].map(col)
  if (title < 0) throw new Error('This CSV file has no “Title” column — use a list from Google Takeout → Saved.')
  return rows.flatMap((r) => {
    const name = clean(r[title])
    if (!name) return []
    const link = url >= 0 ? clean(r[url]) : null
    const c = coordsFromUrl(link)
    return [{ name, lat: c?.lat ?? null, lng: c?.lng ?? null, notes: joinNotes(note >= 0 ? r[note] : null, comment >= 0 ? r[comment] : null), address: null, url: link }]
  })
}

/** Read a Google Takeout "Saved Places.json" or a saved-list CSV (Takeout → Saved). */
export function parseGoogleExport(fileName: string, text: string): ImportRow[] {
  const isJson = /\.(geo)?json$/i.test(fileName) || /^\s*[{[]/.test(text)
  if (isJson) {
    let data: unknown
    try { data = JSON.parse(text) } catch { throw new Error('That JSON file couldn’t be read.') }
    return fromGeoJson(data)
  }
  return fromCsv(text)
}

/** Decide what to save: skip rows without a location and ones already in the list (or repeated in the file). */
export function planImport(rows: ImportRow[], existing: Place[]): ImportPlan {
  const plan: ImportPlan = { toAdd: [], duplicates: [], noLocation: [], tooMany: 0 }
  const seen: Place[] = [...existing]
  for (const r of rows) {
    if (r.lat == null || r.lng == null) { plan.noLocation.push(r.name); continue }
    if (findDuplicates({ name: r.name, lat: r.lat, lng: r.lng }, seen).length) { plan.duplicates.push(r.name); continue }
    if (plan.toAdd.length >= MAX_IMPORT) { plan.tooMany++; continue }
    const np: NewPlace = { name: r.name.slice(0, 200), lat: r.lat, lng: r.lng, notes: r.notes, address: r.address, url: r.url, category: null }
    plan.toAdd.push(np)
    seen.push({ ...np, approximate: false } as Place)
  }
  return plan
}
