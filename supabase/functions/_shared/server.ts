// Server-side helpers for the geocode/route Edge Functions: CORS, auth,
// per-user rate limit and call logging for monitoring.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.1'
import { CREDITS_PER_CALL, RATE_LIMIT_PER_MIN } from './routing.ts'

export type Fn = keyof typeof RATE_LIMIT_PER_MIN

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const serviceKey = (): string => {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
  return keys.default ?? Object.values(keys)[0]
}
export const db: SupabaseClient = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false } })

/** Stadia key from the Edge Function secret. Unset → every call uses the free fallback. */
export const stadiaKey = () => Deno.env.get('STADIA_API_KEY') ?? ''
export const STADIA = 'https://api.stadiamaps.com'

/** Signed-in user's id from the request's JWT, or null. */
export async function userFrom(req: Request): Promise<string | null> {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const { data, error } = await db.auth.getUser(token)
  return error ? null : data.user?.id ?? null
}

/** True when the user is under the per-minute limit for this function. */
export async function underLimit(userId: string, fn: Fn): Promise<boolean> {
  const since = new Date(Date.now() - 60_000).toISOString()
  const { count, error } = await db.from('routing_calls').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('fn', fn).gte('created_at', since)
  if (error) { console.error('rate check', error.message); return true } // fail open: monitoring must not block routing
  return (count ?? 0) < RATE_LIMIT_PER_MIN[fn]
}

export type CallLog = { userId: string | null; fn: Fn; provider: string; ok: boolean; status?: number; started: number; fallback?: boolean; error?: string }

export async function logCall(c: CallLog) {
  const { error } = await db.from('routing_calls').insert({
    user_id: c.userId, fn: c.fn, provider: c.provider, ok: c.ok, status: c.status ?? null,
    latency_ms: Math.max(0, Math.round(performance.now() - c.started)), fallback: !!c.fallback,
    credits: c.ok && c.provider === 'stadia' ? CREDITS_PER_CALL : 0, error: c.error?.slice(0, 300) ?? null,
  })
  if (error) console.error('log call', error.message)
}

/** fetch with a timeout so a slow provider falls back instead of hanging the app. */
export async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 8000): Promise<Response> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  try { return await fetch(url, { ...init, signal: ctrl.signal }) } finally { clearTimeout(t) }
}
