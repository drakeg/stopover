import { supabase } from './supabase'
import {
  feetToMeters, metersToFeet, poundsToTonnes, tonnesToPounds, validateVehicle, type Vehicle,
} from '../../../supabase/functions/_shared/routing.ts'

export type RvProfile = {
  id: string; name: string; height_m: number; width_m: number; length_m: number; weight_t: number
  propane: boolean; is_default: boolean
}

/** What the form edits: US units, as RVers know their rigs. */
export type RvForm = { name: string; heightFt: number; widthFt: number; lengthFt: number; weightLb: number; propane: boolean }

export const toVehicle = (p: RvProfile): Vehicle => ({
  heightM: Number(p.height_m), widthM: Number(p.width_m), lengthM: Number(p.length_m), weightT: Number(p.weight_t), propane: p.propane,
})

export const toForm = (p: RvProfile): RvForm => ({
  name: p.name, heightFt: metersToFeet(Number(p.height_m)), widthFt: metersToFeet(Number(p.width_m)),
  lengthFt: metersToFeet(Number(p.length_m)), weightLb: tonnesToPounds(Number(p.weight_t)), propane: p.propane,
})

export function fromForm(f: RvForm) {
  const row = {
    name: f.name.trim(), height_m: feetToMeters(f.heightFt), width_m: feetToMeters(f.widthFt),
    length_m: feetToMeters(f.lengthFt), weight_t: poundsToTonnes(f.weightLb), propane: f.propane,
  }
  const err = !row.name ? 'Give this RV a name' : validateVehicle({
    heightM: row.height_m, widthM: row.width_m, lengthM: row.length_m, weightT: row.weight_t, propane: row.propane,
  })
  return { row, err }
}

/** "13.5 ft tall · 42 ft long · 38,000 lb · propane" */
export const describe = (p: RvProfile) => {
  const f = toForm(p)
  return `${f.heightFt} ft tall · ${f.lengthFt} ft long · ${f.weightLb.toLocaleString()} lb${p.propane ? ' · propane' : ''}`
}

export async function listRvProfiles(): Promise<RvProfile[]> {
  const { data, error } = await supabase.from('rv_profiles').select('*').order('created_at')
  if (error) throw error
  return data as RvProfile[]
}

export async function saveRvProfile(f: RvForm, id?: string): Promise<void> {
  const { row, err } = fromForm(f)
  if (err) throw new Error(err)
  const { error } = id
    ? await supabase.from('rv_profiles').update(row).eq('id', id)
    : await supabase.from('rv_profiles').insert(row)
  if (error) throw error
}

export async function deleteRvProfile(id: string): Promise<void> {
  const { error } = await supabase.from('rv_profiles').delete().eq('id', id)
  if (error) throw error
}

/** Makes one profile the default (the unique index allows one per user, so clear first). */
export async function setDefaultRvProfile(id: string): Promise<void> {
  const { error: e1 } = await supabase.from('rv_profiles').update({ is_default: false }).eq('is_default', true)
  if (e1) throw e1
  const { error } = await supabase.from('rv_profiles').update({ is_default: true }).eq('id', id)
  if (error) throw error
}

export type RoutingStat = {
  fn: string; provider: string; calls: number; errors: number; fallbacks: number
  p50_ms: number | null; p95_ms: number | null; credits: number
}

export async function routingStats(hours = 24): Promise<RoutingStat[]> {
  const { data, error } = await supabase.rpc('routing_stats', { hours })
  if (error) throw error
  return data as RoutingStat[]
}

/** Health warnings for the admin panel. Thresholds are deliberately simple. */
export function routingAlerts(stats: RoutingStat[]): string[] {
  const alerts: string[] = []
  for (const s of stats) {
    const calls = Number(s.calls)
    if (calls < 10) continue
    const errRate = Number(s.errors) / calls
    const fbRate = Number(s.fallbacks) / calls
    if (errRate > 0.05) alerts.push(`${s.fn} via ${s.provider}: ${Math.round(errRate * 100)}% errors`)
    if (fbRate > 0.2) alerts.push(`${s.fn} via ${s.provider}: ${Math.round(fbRate * 100)}% fell back to free services`)
    if ((s.p95_ms ?? 0) > 3000) alerts.push(`${s.fn} via ${s.provider}: slow (p95 ${s.p95_ms} ms)`)
  }
  return alerts
}
