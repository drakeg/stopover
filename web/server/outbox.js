// Sends what database triggers queued in private.outbox: web push to a person's devices, and
// email to one person or to every admin. Each row is taken once, so nothing is ever sent twice.
import { generateVAPIDKeys, sendNotification } from 'web-push'
import { getPool } from './db.js'
import { mailEnabled, sendMail, siteUrl } from './mail.js'

const db = (sql, params) => getPool().query(sql, params)

// Push services only: a subscription's address comes from the browser, and the server calls it.
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/
export const isPushService = (endpoint) => {
  if (!URL.canParse(endpoint)) return false
  const u = new URL(endpoint)
  return u.protocol === 'https:' && !u.port && PUSH_HOSTS.test(u.hostname)
}

// The server makes its own signing keys the first time someone turns alerts on.
let keys
export async function vapid() {
  if (!keys) {
    await db("insert into private.server_keys (name, value) values ('vapid', $1) on conflict (name) do nothing", [generateVAPIDKeys()])
    keys = (await db("select value from private.server_keys where name = 'vapid'")).rows[0].value
  }
  return keys
}

async function push(userId, payload) {
  const { rows } = await db('select id, endpoint, p256dh, auth from public.push_subscriptions where user_id = $1', [userId])
  if (!rows.length) return
  const { publicKey, privateKey } = await vapid()
  const vapidDetails = { subject: siteUrl() ?? 'https://github.com/drakeg/stopover', publicKey, privateKey }
  const gone = []
  await Promise.all(rows.map(async (s) => {
    if (!isPushService(s.endpoint)) { gone.push(s.id); return }
    try {
      await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 86400, urgency: 'normal', timeout: 5000, vapidDetails })
    } catch (e) {
      if ([403, 404, 410].includes(e.statusCode)) gone.push(s.id) // unsubscribed, expired, or signed up with older keys
      else console.error('push failed:', e.statusCode ?? '', e.message)
    }
  }))
  if (gone.length) await db('delete from public.push_subscriptions where id = any($1)', [gone])
}

async function email(userId, { subject, text }) {
  if (!mailEnabled()) return
  const { rows } = await db(`select u.email from app_auth.users u where u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until < now())
    and case when $1::uuid is null then exists (select 1 from public.admins a where a.user_id = u.id) else u.id = $1 end`, [userId])
  // One message each, so admins don't see each other's addresses.
  for (const { email: to } of rows) await sendMail(to, subject, `${text}\n${siteUrl()}/`).catch((e) => console.error('email failed:', e.code ?? '', e.responseCode ?? ''))
}

export async function sendQueued() {
  const { rows } = await db(`delete from private.outbox where id in (select id from private.outbox order by id limit 50 for update skip locked)
    returning kind, user_id, payload`)
  await Promise.all(rows.map((r) => (r.kind === 'push' ? push(r.user_id, r.payload) : email(r.user_id, r.payload)).catch((e) => console.error(`${r.kind}:`, e.message))))
  return rows.length
}
