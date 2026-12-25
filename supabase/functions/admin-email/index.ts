// Emails Stopover's admins (routing health alerts). Called only by the database
// (private.email_admins via pg_net) with the shared x-stopover-hook secret; not callable by users.
// Off until both secrets are set: RESEND_API_KEY and ALERT_EMAIL_FROM (a sender on a verified domain).
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { db, fetchWithTimeout } from '../_shared/server.ts'

const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const body = await req.json().catch(() => ({})) as { subject?: unknown; text?: unknown; user_id?: unknown }
  const userId = typeof body.user_id === 'string' ? body.user_id : null

  const { data, error } = await db.rpc('admin_email_config', { p_user: userId })
  const cfg = data?.[0] as { hook_secret: string | null; emails: string[] } | undefined
  if (error || !cfg?.hook_secret) { console.error('admin_email_config', error?.message ?? 'no secret'); return new Response('Not configured', { status: 500 }) }
  if (!safeEqual(req.headers.get('x-stopover-hook') ?? '', cfg.hook_secret)) return new Response('Forbidden', { status: 403 })
  if (typeof body.subject !== 'string' || typeof body.text !== 'string') return new Response('Bad request', { status: 400 })

  const key = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('ALERT_EMAIL_FROM')
  if (!key || !from) return Response.json({ sent: 0, skipped: 'email not configured' })

  // One message each, so admins don't see each other's addresses.
  let sent = 0
  for (const to of cfg.emails) {
    try {
      const res = await fetchWithTimeout('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject: body.subject, text: body.text }),
      })
      if (res.ok) sent++
      else console.error('email failed', res.status, (await res.text()).slice(0, 300))
    } catch (e) { console.error('email failed', (e as Error).message) }
  }
  return Response.json({ sent, failed: cfg.emails.length - sent })
})
