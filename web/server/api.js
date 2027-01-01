// The app's HTTP API: accounts, sessions, and access to its own data. Takes a web Request,
// returns a Response. api/index.js (Vercel), server/index.js (Node) and Vite all use it.
import { createHash, randomBytes } from 'node:crypto'
import { callFunction, queryTable } from './data.js'
import { asUser, ensureReady, getPool, hasDatabase, tx } from './db.js'
import { ApiError } from './error.js'
import { mailEnabled, sendToken, siteUrl } from './mail.js'
import { hashPassword, needsRehash, verifyPassword } from './password.js'

const SESSION_DAYS = 30
const MAX_BODY = 1_000_000
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const MIN = 60, HOUR = 3600
const HOURS = { confirm: 24, email: 24, reset: 1 }

const sha = (s) => createHash('sha256').update(s).digest('hex')
const newToken = () => randomBytes(32).toString('base64url')
const db = (sql, params) => getPool().query(sql, params)

const cleanEmail = (v) => {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : ''
  if (e.length > 254 || !EMAIL_RE.test(e)) throw new ApiError(400, 'bad_email', 'Enter an email address like you@example.com.')
  return e
}
const cleanPassword = (v) => {
  if (typeof v !== 'string' || v.length < 8) throw new ApiError(400, 'weak_password', 'Password: use at least 8 characters.')
  if (v.length > 200) throw new ApiError(400, 'weak_password', 'Password: use 200 characters or fewer.')
  return v
}
const cleanMeta = (m) => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {})
  .filter(([k, v]) => /^[a-z_]{1,40}$/.test(k) && k !== 'setup_admin' && typeof v === 'string').slice(0, 20)
  .map(([k, v]) => [k, v.slice(0, 200)]))

// Counts before the attempt runs, so parallel guesses can't slip under the limit.
async function limit(key, max, seconds) {
  const { rows } = await db(`insert into app_auth.attempts as a (key, resets_at) values ($1, now() + make_interval(secs => $2))
    on conflict (key) do update set count = case when a.resets_at < now() then 1 else a.count + 1 end,
      resets_at = case when a.resets_at < now() then excluded.resets_at else a.resets_at end
    returning count`, [sha(key), seconds])
  if (rows[0].count > max) throw new ApiError(429, 'rate_limited', 'Too many tries. Wait a few minutes and try again.')
}

const publicUser = (u) => ({ id: u.id, email: u.email })

// checkPassword(password) may throw to refuse a new password (Stopover: server/pwned.js).
export function createApi(config, { checkPassword = async () => {} } = {}) {
  const secure = (ctx) => ctx.url.protocol === 'https:'
  // __Host- cookies can't be set or overwritten by another subdomain.
  const cookieName = (ctx) => (secure(ctx) ? '__Host-session' : 'session')
  const setCookie = (ctx, value, maxAge) => ctx.headers.append('Set-Cookie',
    `${cookieName(ctx)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(ctx) ? '; Secure' : ''}`)

  async function startSession(ctx, c, userId) {
    const token = newToken()
    await c.query('insert into app_auth.sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))', [sha(token), userId, SESSION_DAYS])
    await c.query('update app_auth.users set last_sign_in_at = now() where id = $1', [userId])
    setCookie(ctx, token, SESSION_DAYS * 86400)
  }

  async function currentUser(ctx) {
    if (!ctx.token) return null
    const { rows } = await db(`select u.id, u.email, u.password_hash, s.expires_at < now() + make_interval(days => $2) renew
      from app_auth.sessions s join app_auth.users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and (u.banned_until is null or u.banned_until < now())`, [sha(ctx.token), SESSION_DAYS / 2])
    if (!rows[0]) { setCookie(ctx, '', 0); return null }
    if (rows[0].renew) {
      await db('update app_auth.sessions set expires_at = now() + make_interval(days => $2) where token_hash = $1', [sha(ctx.token), SESSION_DAYS])
      setCookie(ctx, ctx.token, SESSION_DAYS * 86400)
    }
    return rows[0]
  }
  async function requireUser(ctx) {
    const u = await currentUser(ctx)
    if (!u) throw new ApiError(401, 'signed_out', 'Sign in again.')
    return u
  }

  // One live token per purpose: asking again cancels the older link.
  async function issueToken(c, userId, kind, newEmail = null) {
    const token = newToken()
    await c.query('delete from app_auth.tokens where user_id = $1 and kind = $2', [userId, kind])
    await c.query('insert into app_auth.tokens (token_hash, user_id, kind, new_email, expires_at) values ($1, $2, $3, $4, now() + make_interval(hours => $5))', [sha(token), userId, kind, newEmail, HOURS[kind]])
    return token
  }
  async function useToken(c, token, kinds) {
    const { rows } = await c.query(`delete from app_auth.tokens t using app_auth.users u where t.token_hash = $1 and t.kind = any($2)
      and t.expires_at > now() and u.id = t.user_id and (u.banned_until is null or u.banned_until < now()) returning t.user_id, t.kind, t.new_email`, [sha(String(token || '')), kinds])
    if (!rows[0]) throw new ApiError(400, 'bad_token', 'That link has expired or was already used. Ask for a new one.')
    return rows[0]
  }
  const appName = async () => (await db("select to_regclass('public.app_settings') t")).rows[0].t
    ? (await db('select app_name from public.app_settings')).rows[0]?.app_name || config.name : config.name
  const mail = async (kind, to, token) => sendToken(kind, to, token, await appName())

  const routes = {
    async 'auth/session'(ctx) {
      const u = await currentUser(ctx)
      return { user: u && publicUser(u), mail: mailEnabled() }
    },

    async 'auth/signup'(ctx, b) {
      const email = cleanEmail(b.email)
      const password = cleanPassword(b.password)
      await limit(`signup:${ctx.ip}`, 20, HOUR)
      const meta = cleanMeta(b.meta)
      const setup = b.setup === true
      await checkPassword(password)
      const hash = await hashPassword(password)
      // The person installing the app gets in right away; there may be no email set up yet.
      const confirmFirst = mailEnabled() && !setup
      const token = await tx(async (c) => {
        if (setup) {
          await c.query("select pg_advisory_xact_lock(hashtext('starter_first_admin'))")
          if ((await c.query('select public.admin_exists() e')).rows[0].e) throw new ApiError(409, 'setup_done', 'Setup is already done. Sign in instead.')
          meta.setup_admin = 'true'
        }
        const { rows: [old] } = await c.query('select id, email_confirmed_at from app_auth.users where lower(email) = $1 for update', [email])
        if (old) {
          if (!confirmFirst) throw new ApiError(409, 'email_taken', 'An account already uses that email. Sign in or reset your password.')
          // Same answer either way, so this form can't be used to look people up.
          if (old.email_confirmed_at) return null
          // Nobody has proved they own this address yet, so the latest sign-up counts.
          await c.query('update app_auth.users set password_hash = $2 where id = $1', [old.id, hash])
          return issueToken(c, old.id, 'confirm')
        }
        const { rows: [u] } = await c.query(`insert into app_auth.users (email, password_hash, raw_user_meta_data, email_confirmed_at)
          values ($1, $2, $3, case when $4 then now() end) returning id`, [email, hash, meta, setup])
        if (confirmFirst) return issueToken(c, u.id, 'confirm')
        await startSession(ctx, c, u.id)
        ctx.user = { id: u.id, email }
        return null
      })
      if (!confirmFirst) return { user: ctx.user }
      if (token) { await limit(`mail:${email}`, 5, HOUR); await mail('confirm', email, token) }
      return { user: null, confirm: true }
    },

    async 'auth/login'(ctx, b) {
      const email = cleanEmail(b.email)
      const password = String(b.password || '').slice(0, 200)
      await limit(`login-ip:${ctx.ip}`, 60, 15 * MIN)
      await limit(`login:${email}:${ctx.ip}`, 10, 15 * MIN)
      await limit(`login-all:${email}`, 100, 15 * MIN)
      const { rows: [u] } = await db('select id, email, password_hash, email_confirmed_at, coalesce(banned_until > now(), false) banned from app_auth.users where lower(email) = $1', [email])
      if (!(await verifyPassword(password, u?.password_hash))) throw new ApiError(401, 'bad_login', 'That email and password don\'t match an account.')
      if (u.banned) throw new ApiError(403, 'disabled', 'This account is disabled. Email support if you think that\'s a mistake.')
      if (!u.email_confirmed_at && mailEnabled()) throw new ApiError(403, 'unconfirmed', 'Confirm your email first. Check your inbox for the link we sent.')
      const rehash = needsRehash(u.password_hash) ? await hashPassword(password) : null
      await tx(async (c) => {
        if (rehash) await c.query('update app_auth.users set password_hash = $2 where id = $1 and password_hash = $3', [u.id, rehash, u.password_hash])
        await startSession(ctx, c, u.id)
        await c.query('delete from app_auth.attempts where resets_at < now()')
        await c.query('delete from app_auth.sessions where expires_at < now()')
        await c.query('delete from app_auth.tokens where expires_at < now()')
      })
      return { user: publicUser(u) }
    },

    async 'auth/logout'(ctx, b) {
      if (ctx.token) {
        await db(b.everywhere === true
          ? 'delete from app_auth.sessions where user_id = (select user_id from app_auth.sessions where token_hash = $1)'
          : 'delete from app_auth.sessions where token_hash = $1', [sha(ctx.token)])
      }
      setCookie(ctx, '', 0)
      return {}
    },

    async 'auth/resend'(ctx, b) {
      const email = cleanEmail(b.email)
      await limit(`mail-ip:${ctx.ip}`, 20, HOUR)
      await limit(`mail:${email}`, 5, HOUR)
      if (!mailEnabled()) throw new ApiError(409, 'no_mail', 'Email isn\'t set up on this site.')
      const { rows: [u] } = await db('select id from app_auth.users where lower(email) = $1 and email_confirmed_at is null', [email])
      if (u) await mail('confirm', email, await tx((c) => issueToken(c, u.id, 'confirm')))
      return {}
    },

    async 'auth/confirm'(ctx, b) {
      await limit(`token:${ctx.ip}`, 30, HOUR)
      const { u, old } = await tx(async (c) => {
        const t = await useToken(c, b.token, ['confirm', 'email'])
        const { rows: [before] } = await c.query('select email from app_auth.users where id = $1 for update', [t.user_id])
        const { rows: [after] } = await c.query('update app_auth.users set email = coalesce($2, email), email_confirmed_at = now() where id = $1 returning id, email', [t.user_id, t.new_email])
        await startSession(ctx, c, after.id)
        return { u: after, old: before }
      })
      return { user: publicUser(u), changed: old.email !== u.email }
    },

    async 'auth/forgot'(ctx, b) {
      const email = cleanEmail(b.email)
      if (!mailEnabled()) throw new ApiError(409, 'no_mail', 'Email isn\'t set up on this site. Ask support to reset your password.')
      await limit(`mail-ip:${ctx.ip}`, 20, HOUR)
      await limit(`mail:${email}`, 5, HOUR)
      const { rows: [u] } = await db('select id from app_auth.users where lower(email) = $1 and (banned_until is null or banned_until < now())', [email])
      if (u) await mail('reset', email, await tx((c) => issueToken(c, u.id, 'reset')))
      return {}
    },

    // Signs out every device: whoever knew the old password loses access.
    async 'auth/reset'(ctx, b) {
      await limit(`token:${ctx.ip}`, 30, HOUR)
      const password = cleanPassword(b.password)
      await checkPassword(password)
      const hash = await hashPassword(password)
      return tx(async (c) => {
        const t = await useToken(c, b.token, ['reset'])
        const { rows: [u] } = await c.query('update app_auth.users set password_hash = $2, email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1 returning id, email', [t.user_id, hash])
        await c.query('delete from app_auth.sessions where user_id = $1', [u.id])
        await c.query('delete from app_auth.tokens where user_id = $1', [u.id])
        await startSession(ctx, c, u.id)
        return { user: publicUser(u) }
      })
    },

    async 'auth/password'(ctx, b) {
      const u = await requireUser(ctx)
      const next = cleanPassword(b.password)
      await limit(`recheck:${u.id}`, 10, 15 * MIN)
      if (!(await verifyPassword(String(b.current || '').slice(0, 200), u.password_hash))) throw new ApiError(403, 'wrong_password', 'Your current password isn\'t right.')
      await checkPassword(next)
      const hash = await hashPassword(next)
      await tx(async (c) => {
        await c.query('update app_auth.users set password_hash = $2 where id = $1', [u.id, hash])
        await c.query('delete from app_auth.sessions where user_id = $1 and token_hash <> $2', [u.id, sha(ctx.token)])
        await c.query('delete from app_auth.tokens where user_id = $1', [u.id])
      })
      return {}
    },

    async 'auth/email'(ctx, b) {
      const u = await requireUser(ctx)
      const email = cleanEmail(b.email)
      await limit(`recheck:${u.id}`, 10, 15 * MIN)
      if (!(await verifyPassword(String(b.password || '').slice(0, 200), u.password_hash))) throw new ApiError(403, 'wrong_password', 'Your password isn\'t right.')
      const taken = (await db('select 1 from app_auth.users where lower(email) = $1 and id <> $2', [email, u.id])).rows[0]
      if (mailEnabled()) {
        await limit(`mail:${email}`, 5, HOUR)
        if (!taken) await mail('email', email, await tx((c) => issueToken(c, u.id, 'email', email)))
        return { confirm: true }
      }
      if (taken) throw new ApiError(409, 'email_taken', 'Another account already uses that email.')
      await tx(async (c) => {
        await c.query('update app_auth.users set email = $2, email_confirmed_at = null where id = $1', [u.id, email])
        await c.query('delete from app_auth.tokens where user_id = $1', [u.id])
      })
      return { user: { id: u.id, email } }
    },

    // `anon` runs the request as a signed-out visitor, for tables only visitors may write.
    async db(ctx, b) {
      const u = b.anon === true ? null : await currentUser(ctx)
      if (!u && ctx.token && b.anon !== true) throw new ApiError(401, 'signed_out', 'Sign in again.')
      if (!u && b.op !== 'select') await limit(`write:${ctx.ip}`, 60, 10 * MIN)
      return asUser(u?.id, (c) => queryTable(c, config, b))
    },
  }

  async function dispatch(ctx, route, body) {
    if (Object.hasOwn(routes, route)) return routes[route](ctx, body)
    if (route.startsWith('rpc/')) {
      const u = await currentUser(ctx)
      return asUser(u?.id, (c) => callFunction(c, config, route.slice(4), body))
    }
    throw new ApiError(404, 'not_found', 'Not found.')
  }

  return async function handle(request, { ip = 'unknown' } = {}) {
    const url = new URL(request.url)
    const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    const send = (status, data) => new Response(JSON.stringify(data), { status, headers })
    const route = (url.searchParams.get('__route') ?? url.pathname.replace(/^\/api\/?/, '')).replace(/\/+$/, '')
    try {
      if (route === 'health' && request.method === 'GET') {
        if (!hasDatabase()) throw new ApiError(503, 'no_database', 'Set DATABASE_URL.')
        await ensureReady()
        return send(200, { ok: true })
      }
      if (request.method !== 'POST') throw new ApiError(405, 'method', 'Use POST.')
      // Requests from other sites can't send JSON without a preflight, and the Origin has to match.
      if (!request.headers.get('content-type')?.startsWith('application/json')) throw new ApiError(415, 'type', 'Send JSON.')
      const origin = request.headers.get('origin')
      const allowed = [url.host, siteUrl() && new URL(siteUrl()).host]
      if (origin && !(URL.canParse(origin) && allowed.includes(new URL(origin).host))) throw new ApiError(403, 'origin', 'Request from another site refused.')
      if (Number(request.headers.get('content-length')) > MAX_BODY) throw new ApiError(413, 'too_big', 'Request too large.')
      const text = await request.text()
      if (text.length > MAX_BODY) throw new ApiError(413, 'too_big', 'Request too large.')
      let body
      try { body = text ? JSON.parse(text) : {} } catch { throw new ApiError(400, 'bad_json', 'Bad JSON.') }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'bad_json', 'Send a JSON object.')
      if (!hasDatabase()) throw new ApiError(503, 'no_database', 'The database isn\'t connected. Set DATABASE_URL on the server.')
      await ensureReady()

      const ctx = { url, ip, headers }
      ctx.token = (request.headers.get('cookie') || '').split(/;\s*/).find((x) => x.startsWith(`${cookieName(ctx)}=`))?.slice(cookieName(ctx).length + 1) || null
      return send(200, { data: (await dispatch(ctx, route, body)) ?? null })
    } catch (e) {
      if (e instanceof ApiError) return send(e.status, { error: { code: e.code, message: e.message } })
      // Messages the app's own SQL raises are written for people. `detail` can hold data, so it stays here.
      if (e.code === 'P0001') return send(400, { error: { code: 'refused', message: e.message } })
      if (e.code === '42501') return send(403, { error: { code: 'forbidden', message: 'not allowed' } })
      if (/^(22|23)/.test(e.code || '')) return send(400, { error: { code: 'invalid', message: e.message } })
      console.error(`api ${route} failed:`, e.code || '', e.message)
      return send(500, { error: { code: 'server', message: 'Something went wrong on the server.' } })
    }
  }
}
