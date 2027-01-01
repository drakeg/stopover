// Stopover's whole API: the starter's accounts and data access (server/api.js) plus maps,
// push and email. api/index.js (Vercel), server/index.js (Node) and Vite all use createApp().
import config from '../server.config.js'
import { createApi } from './api.js'
import { ApiError } from './error.js'
import { geocode, route } from './maps.js'
import { sendQueued, vapid } from './outbox.js'
import { refuseLeaked } from './pwned.js'

const extra = {
  geocode,
  route,
  'push-key': async () => ({ key: (await vapid()).publicKey }),
}
// Requests that can queue a push or an email.
const NOTIFY_TABLES = ['messages', 'businesses', 'reports']
const NOTIFY_FUNCTIONS = ['reply_to_review', 'admin_review_business', 'report_review', 'report_checkin', 'admin_test_alert']

const routeOf = (request) => {
  const url = new URL(request.url)
  return (url.searchParams.get('__route') ?? url.pathname.replace(/^\/api\/?/, '')).replace(/\/+$/, '')
}
const quietly = (what, p) => p.catch((e) => console.error(`${what}:`, e.message))

export function createApp() {
  const base = createApi(config, { checkPassword: refuseLeaked })

  return async function handle(request, info) {
    const name = routeOf(request)

    if (!Object.hasOwn(extra, name)) {
      const body = name === 'db' ? await request.clone().json().catch(() => null) : null
      const res = await base(request, info)
      if (res.ok && ((body && body.op !== 'select' && NOTIFY_TABLES.includes(body.table)) || NOTIFY_FUNCTIONS.includes(name.replace(/^rpc\//, '')))) {
        await quietly('outbox', sendQueued())
      }
      return res
    }

    // The starter checks method, origin and cookie, and says who is asking.
    const url = new URL('/api/auth/session', request.url)
    const session = await base(new Request(url, { method: request.method, headers: request.headers, ...(request.method === 'POST' && { body: '{}' }) }), info)
    if (!session.ok) return session
    const headers = new Headers(session.headers)
    headers.delete('content-length')
    const send = (status, data) => new Response(JSON.stringify(data), { status, headers })
    try {
      const { user } = (await session.json()).data
      if (!user) throw new ApiError(401, 'signed_out', 'Sign in again.')
      const text = await request.text()
      if (text.length > 100_000) throw new ApiError(413, 'too_big', 'Request too large.')
      let body
      try { body = JSON.parse(text || '{}') } catch { throw new ApiError(400, 'bad_json', 'Bad JSON.') }
      return send(200, { data: await extra[name](user.id, body ?? {}) })
    } catch (e) {
      if (e instanceof ApiError) return send(e.status, { error: { code: e.code, message: e.message } })
      console.error(`api ${name} failed:`, e.message)
      return send(500, { error: { code: 'server', message: 'Something went wrong on the server.' } })
    }
  }
}
