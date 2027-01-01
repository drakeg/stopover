import { api } from './api'

export type Place = {
  id: string
  user_id: string
  name: string
  notes: string | null
  category: string | null
  address: string | null
  lat: number
  lng: number
  url: string | null
  near: string | null
  approximate: boolean
  list_id: string
  osm_id: string | null
  city: string | null
  state: string | null
  country: string | null
  visited: boolean
  visited_at: string | null
  created_at: string
}

export type NewPlace = Pick<Place, 'name' | 'lat' | 'lng'> & Partial<Pick<Place, 'list_id'>> &
  Partial<Pick<Place, 'notes' | 'category' | 'address' | 'url' | 'near' | 'approximate' | 'osm_id'>>

export type PlacePatch = Partial<Omit<Place, 'id' | 'user_id' | 'created_at'>>

export type Trip = {
  id: string
  name: string
  start_label: string
  start_lat: number
  start_lng: number
  end_label: string
  end_lat: number
  end_lng: number
  max_detour_mi: number
  created_at: string
}

export const CATEGORIES = [
  'Historic site',
  'National / state park',
  'Museum',
  'Scenic view',
  'Roadside attraction',
  'Food',
  'Campground',
  'Other',
] as const

/** The address of this app, for links people share. */
export const appUrl = () => `${window.location.origin}/`

// ---------- Profile & preferences ----------
export type MapsPref = 'google' | 'apple'

export type Profile = {
  id: string
  display_name: string | null
  default_detour_mi: number
  maps_app: MapsPref
  active_list_id: string | null
  presence_visibility?: 'no-one' | 'friends' | 'everyone'
  rig?: string | null
  email_messages?: boolean
  email_updates?: boolean
}

export const DEFAULT_PROFILE = { display_name: null, default_detour_mi: 25, maps_app: 'google' as MapsPref }

/** Loads the signed-in user's profile. The database makes one with every account; older accounts get theirs here. */
export async function loadProfile(user: { id: string }): Promise<Profile> {
  const { data, error } = await api.from('profiles').select('*').eq('id', user.id).maybeSingle()
  if (error) throw error
  if (data) return data as Profile
  const fresh = { id: user.id, ...DEFAULT_PROFILE, active_list_id: null }
  const ins = await api.from('profiles').insert(fresh).select().single()
  return (ins.data as Profile) ?? fresh
}

export async function saveProfile(id: string, patch: Partial<Omit<Profile, 'id'>>): Promise<Profile> {
  const { data, error } = await api.from('profiles').update(patch).eq('id', id).select().maybeSingle()
  if (error) throw error
  if (data) return data as Profile
  const ins = await api.from('profiles').insert({ id, ...patch }).select().single()
  if (ins.error) throw ins.error
  return ins.data as Profile
}
