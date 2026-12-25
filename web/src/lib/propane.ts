import { supabase } from './supabase'
import { KM_PER_MI } from '../../../supabase/functions/_shared/routing.ts'

export type RestrictionKind = 'tunnel' | 'bridge' | 'road'

export type PropaneRestriction = {
  id: string; name: string; kind: RestrictionKind; state: string | null
  lat: number; lng: number; radius_m: number; rule: string
  source_url: string | null; verified_at: string | null; active: boolean
}

/** What the admin form edits. Reach is in miles; the pin is null until placed. */
export type RestrictionForm = {
  name: string; kind: RestrictionKind; state: string; spot: { lat: number; lng: number } | null
  radiusMi: number; rule: string; sourceUrl: string
}

export const BLANK_RESTRICTION: RestrictionForm = {
  name: '', kind: 'tunnel', state: '', spot: null, radiusMi: 0.5, rule: '', sourceUrl: '',
}

export type RestrictionView = 'check' | 'verified' | 'off'
export const viewOf = (r: Pick<PropaneRestriction, 'active' | 'verified_at'>): RestrictionView =>
  !r.active ? 'off' : r.verified_at ? 'verified' : 'check'

const metersToMiles = (m: number) => Math.round((m / 1000 / KM_PER_MI) * 100) / 100
const milesToMeters = (mi: number) => Math.round(mi * KM_PER_MI * 1000)

export const toRestrictionForm = (r: PropaneRestriction): RestrictionForm => ({
  name: r.name, kind: r.kind, state: r.state ?? '', spot: { lat: r.lat, lng: r.lng },
  radiusMi: metersToMiles(r.radius_m), rule: r.rule, sourceUrl: r.source_url ?? '',
})

const isWebAddress = (s: string) => {
  try { return /^https?:$/.test(new URL(s).protocol) && /^https?:\/\//i.test(s) } catch { return false }
}

/**
 * The columns to save, or what's wrong. Pass the row being edited so an untouched reach keeps
 * its exact metres: a rounding change would look like an edit and clear the verification.
 */
export function fromRestrictionForm(f: RestrictionForm, before?: PropaneRestriction) {
  const source = f.sourceUrl.trim()
  const radius_m = before && metersToMiles(before.radius_m) === f.radiusMi ? before.radius_m : milesToMeters(f.radiusMi)
  if (!f.name.trim()) return { row: null, err: 'Give it a name' }
  if (!f.rule.trim()) return { row: null, err: 'Say what the rule is' }
  if (!f.spot) return { row: null, err: 'Place the pin on the map' }
  if (!(radius_m >= 50 && radius_m <= 20000)) return { row: null, err: 'Reach must be between 0.04 and 12.4 miles' }
  if (source && !isWebAddress(source)) return { row: null, err: 'The source must be a web address starting with https://' }
  return {
    row: {
      name: f.name.trim(), kind: f.kind, state: f.state.trim().toUpperCase() || null,
      lat: f.spot.lat, lng: f.spot.lng, radius_m, rule: f.rule.trim(), source_url: source || null,
    },
    err: null,
  }
}

const table = () => supabase.from('propane_restrictions')

export async function listRestrictions(): Promise<PropaneRestriction[]> {
  const { data, error } = await table().select('*').order('state').order('name')
  if (error) throw new Error(error.message)
  return data as PropaneRestriction[]
}

export async function saveRestriction(f: RestrictionForm, before?: PropaneRestriction): Promise<void> {
  const { row, err } = fromRestrictionForm(f, before)
  if (!row) throw new Error(err)
  const { error } = before ? await table().update(row).eq('id', before.id) : await table().insert(row)
  if (error) throw new Error(error.message)
}

async function patch(id: string, p: Partial<Pick<PropaneRestriction, 'verified_at' | 'active'>>) {
  const { error } = await table().update(p).eq('id', id)
  if (error) throw new Error(error.message)
}
export const setVerified = (id: string, on: boolean) => patch(id, { verified_at: on ? new Date().toISOString() : null })
export const setActive = (id: string, active: boolean) => patch(id, { active })

export async function deleteRestriction(id: string): Promise<void> {
  const { error } = await table().delete().eq('id', id)
  if (error) throw new Error(error.message)
}
