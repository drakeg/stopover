// Geocoding through Stadia Maps (Pelias). Signed-in users only, rate limited per user.
// POST { q, near? }            → { results: Located[], provider }
// POST { reverse: { lat, lng } } → { result: { name, address } | null, provider }
// Without STADIA_API_KEY, or when Stadia fails, it answers { fallback: true } and the
// app uses its free OpenStreetMap search instead.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { parsePelias, type LatLng } from '../_shared/routing.ts'
import { STADIA, cors, fetchWithTimeout, json, logCall, stadiaKey, underLimit, userFrom } from '../_shared/server.ts'

const isLatLng = (p: unknown): p is LatLng =>
  !!p && typeof (p as LatLng).lat === 'number' && typeof (p as LatLng).lng === 'number' &&
  Math.abs((p as LatLng).lat) <= 90 && Math.abs((p as LatLng).lng) <= 180

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const userId = await userFrom(req)
  if (!userId) return json({ error: 'Sign in to search' }, 401)

  const body = await req.json().catch(() => ({})) as { q?: unknown; near?: unknown; reverse?: unknown }
  const fn = body.reverse ? 'reverse' : 'geocode'
  const started = performance.now()

  if (fn === 'reverse' && !isLatLng(body.reverse)) return json({ error: 'Bad location' }, 400)
  const q = typeof body.q === 'string' ? body.q.trim().slice(0, 200) : ''
  if (fn === 'geocode' && !q) return json({ error: 'Missing query' }, 400)
  if (!(await underLimit(userId, fn))) return json({ error: 'Too many searches — wait a minute and try again.' }, 429)

  const key = stadiaKey()
  if (!key) {
    await logCall({ userId, fn, provider: 'none', ok: true, started, fallback: true, error: 'no key' })
    return json({ fallback: true })
  }

  const params = new URLSearchParams({ api_key: key })
  let url: string
  if (fn === 'reverse') {
    const p = body.reverse as LatLng
    params.set('point.lat', String(p.lat)); params.set('point.lon', String(p.lng)); params.set('size', '1')
    url = `${STADIA}/geocoding/v1/reverse?${params}`
  } else {
    params.set('text', q); params.set('size', '8'); params.set('boundary.country', 'USA,CAN')
    if (isLatLng(body.near)) { params.set('focus.point.lat', String(body.near.lat)); params.set('focus.point.lon', String(body.near.lng)) }
    url = `${STADIA}/geocoding/v1/search?${params}`
  }

  try {
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 6000)
    if (!res.ok) throw Object.assign(new Error(`Stadia ${res.status}`), { status: res.status })
    const results = parsePelias(await res.json())
    await logCall({ userId, fn, provider: 'stadia', ok: true, status: res.status, started })
    if (fn === 'reverse') {
      const r = results[0]
      return json({ provider: 'stadia', result: r ? { name: r.label.split(',')[0], address: r.label } : null })
    }
    return json({ provider: 'stadia', results })
  } catch (e) {
    const err = e as Error & { status?: number }
    await logCall({ userId, fn, provider: 'stadia', ok: false, status: err.status, started, fallback: true, error: err.message })
    return json({ fallback: true })
  }
})
