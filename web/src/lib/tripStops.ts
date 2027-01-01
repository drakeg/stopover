import type { Stop } from './geo'

const typeOf = (s: Stop) => s.place.category || 'Other'

/** The types among these stops, most common first, for the filter. */
export function stopTypes(stops: Stop[]): { type: string; count: number }[] {
  const n = new Map<string, number>()
  for (const s of stops) n.set(typeOf(s), (n.get(typeOf(s)) ?? 0) + 1)
  return [...n].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count || a.type.localeCompare(b.type))
}

/** No types picked means all of them. */
export const filterStops = (stops: Stop[], types: Set<string>) => (types.size ? stops.filter((s) => types.has(typeOf(s))) : stops)

/**
 * Puts stops in the order someone chose. Stops they never placed (a wider detour finds more) slot
 * in after the stop they follow along the road.
 */
export function orderStops(stops: Stop[], order: string[] | null): Stop[] {
  if (!order) return stops
  const byId = new Map(stops.map((s) => [s.place.id, s]))
  const out = order.flatMap((id) => byId.get(id) ?? [])
  stops.forEach((s, i) => {
    if (order.includes(s.place.id)) return
    const before = i > 0 ? out.indexOf(stops[i - 1]) : -1
    out.splice(before + 1, 0, s)
  })
  return out
}

/** Swaps a stop with the one shown before (-1) or after (1) it; hidden stops keep their place. */
export function moveStop(all: Stop[], shown: Stop[], id: string, by: -1 | 1): string[] {
  const ids = all.map((s) => s.place.id)
  const i = shown.findIndex((s) => s.place.id === id)
  const other = shown[i + by]?.place.id
  if (i < 0 || !other) return ids
  const a = ids.indexOf(id), b = ids.indexOf(other)
  ;[ids[a], ids[b]] = [ids[b], ids[a]]
  return ids
}
