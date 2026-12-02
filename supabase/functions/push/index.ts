// Sends a web push to every registered device of one user. Called only by the database
// (private.push via pg_net) with the shared x-stopover-hook secret; not callable by users.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import webpush from 'npm:web-push@3.6.7'

// Public half of the VAPID key pair; the private half lives in Supabase Vault.
const VAPID_PUBLIC = 'BBzVq7G_-hrPHMogvgWiT5_BZPKpJuI-05nN9LRvkpf2W8N6XXvmdjVdU2Uh0t47G0IjT_0YzOJ8QtRZkGLLaYI'
const SUBJECT = 'https://drakeg.github.io/stopover/'

const serviceKey = (): string => {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
  return keys.default ?? Object.values(keys)[0]
}
const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), { auth: { persistSession: false } })

let config: { vapid_private: string; hook_secret: string } | null = null
async function getConfig() {
  if (!config) {
    const { data, error } = await db.rpc('push_config')
    if (error || !data?.[0]?.vapid_private) throw new Error(`push_config: ${error?.message ?? 'missing'}`)
    config = data[0]
    webpush.setVapidDetails(SUBJECT, VAPID_PUBLIC, config!.vapid_private)
  }
  return config!
}

const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  let cfg
  try { cfg = await getConfig() } catch (e) { console.error(e); return new Response('Not configured', { status: 500 }) }
  if (!safeEqual(req.headers.get('x-stopover-hook') ?? '', cfg.hook_secret)) return new Response('Forbidden', { status: 403 })

  const { user_id, title, body, tag, url } = await req.json().catch(() => ({}))
  if (typeof user_id !== 'string' || typeof title !== 'string') return new Response('Bad request', { status: 400 })

  const { data: subs, error } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', user_id)
  if (error) return new Response(error.message, { status: 500 })

  const payload = JSON.stringify({ title, body: body ?? '', tag: tag ?? undefined, url: url ?? './' })
  let sent = 0
  const gone: string[] = []
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'normal' })
      sent++
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) gone.push(s.id) // device unsubscribed or expired
      else console.error('push failed', status, (e as Error).message)
    }
  }))
  if (gone.length) await db.from('push_subscriptions').delete().in('id', gone)
  return Response.json({ sent, removed: gone.length })
})
