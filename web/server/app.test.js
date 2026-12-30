// End to end against a real database. Needs TEST_DATABASE_URL, a disposable one: it gets wiped.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { after, test } from 'node:test'
import bcrypt from 'bcryptjs'
import pg from 'pg'
import { createApp } from './app.js'
import { closePool } from './db.js'
import { isPushService } from './outbox.js'

const URL_ = process.env.TEST_DATABASE_URL
const skip = URL_ ? false : 'TEST_DATABASE_URL is not set'
process.env.DATABASE_URL = URL_
for (const k of ['SMTP_URL', 'APP_URL', 'VERCEL_ENV', 'STADIA_API_KEY', 'CONVERT_SUPABASE_AUTH']) delete process.env[k]
const admin = new pg.Pool({ connectionString: URL_, max: 1 })
const sql = async (q, p) => (await admin.query(q, p)).rows
const PW = 'correct horse'
const handle = createApp()

// Map providers are answered here, so the tests never leave this machine.
const realFetch = globalThis.fetch
let provider = () => new Response('{}', { status: 500 })
globalThis.fetch = async (url, init) => provider(String(url), init)
const osrm = () => Response.json({ routes: [{ geometry: { coordinates: [[-76.61, 39.2], [-76.58, 39.2627], [-76.5, 39.3]] }, distance: 16093.44, duration: 600 }] })

function browser(ip = '10.0.0.1') {
  let cookie = ''
  const send = async (route, body = {}, headers = {}) => {
    const res = await handle(new Request(`http://app.test/api/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: JSON.stringify(body) }), { ip })
    const set = res.headers.getSetCookie()[0]
    if (set) cookie = set.split(';')[0]
    return { status: res.status, ...(await res.json()) }
  }
  return send
}
const wipe = async () => {
  await closePool()
  await sql(`drop schema if exists app_auth cascade; drop schema if exists auth cascade; drop schema if exists private cascade; drop schema if exists extensions cascade;
    drop schema if exists vault cascade; drop schema if exists net cascade; drop schema if exists cron cascade; drop publication if exists supabase_realtime;
    drop schema public cascade; create schema public`)
}
after(async () => { globalThis.fetch = realFetch; await closePool(); await admin.end() })

const list = async (who) => (await who('db', { table: 'lists', op: 'insert', values: { name: 'Trip' }, select: 'id' })).data[0].id

test('new install: setup, lists, sharing, maps and alerts', { skip }, async () => {
  await wipe()
  const boss = browser(), amy = browser(), bob = browser(), stranger = browser()
  assert.equal((await boss('rpc/admin_exists')).data, false)
  assert.equal((await boss('auth/signup', { email: 'boss@example.com', password: PW, setup: true, meta: { display_name: 'Greg D' } })).status, 200)
  assert.equal((await boss('rpc/admin_exists')).data, true)
  assert.equal((await boss('rpc/my_account_status')).data[0].is_admin, true)
  assert.equal((await stranger('auth/signup', { email: 'late@example.com', password: PW, setup: true })).error.code, 'setup_done', 'setup works once')

  const a = await amy('auth/signup', { email: 'amy@example.com', password: PW, meta: { display_name: 'Amy Smith', setup_admin: 'true' } })
  const b = await bob('auth/signup', { email: 'bob@example.com', password: PW })
  assert.equal((await amy('rpc/my_account_status')).data[0].is_admin, false, 'a browser cannot make itself admin')
  assert.equal((await amy('db', { table: 'profiles', op: 'select' })).data[0].display_name, 'Amy Smith')

  // Places stay on their list until it's shared
  const id = await list(amy)
  const place = { list_id: id, name: 'Ruby Falls', lat: 35, lng: -85.3 }
  assert.equal((await amy('db', { table: 'places', op: 'insert', values: place, select: '*' })).data[0].user_id, a.data.user.id, 'default owner is the signed-in user')
  assert.deepEqual((await bob('db', { table: 'places', op: 'select' })).data, [])
  assert.equal((await bob('db', { table: 'places', op: 'insert', values: place })).status, 403)
  const { code } = (await amy('db', { table: 'list_invites', op: 'insert', values: { list_id: id }, select: 'code' })).data[0]
  assert.equal((await bob('rpc/accept_invite', { p_code: code })).data, id)
  assert.equal((await bob('db', { table: 'places', op: 'select' })).data[0].name, 'Ruby Falls')
  const key = JSON.stringify([{ key: 'k', lat: 35, lng: -85.3, name: 'Ruby Falls', osm: null }])
  assert.deepEqual((await bob('rpc/review_summaries', { p_places: key })).data, [])

  // Signed out, or a table the browser has no business in
  for (const [route, body] of [['route', {}], ['geocode', { q: 'x' }], ['push-key', {}]]) assert.equal((await stranger(route, body)).status, 401)
  assert.equal((await stranger('db', { table: 'places', op: 'select' })).status, 403)
  for (const table of ['admins', 'suspensions', 'routing_calls', 'app_migrations']) assert.equal((await boss('db', { table, op: 'select' })).status, 404)
  assert.equal((await amy('route', { points: [] }, { origin: 'https://evil.example' })).status, 403)

  // Maps
  provider = osrm
  assert.deepEqual((await amy('geocode', { q: 'Ruby Falls' })).data, { fallback: true })
  const points = [{ lat: 39.2, lng: -76.61 }, { lat: 39.3, lng: -76.5 }]
  const r = (await amy('route', { points })).data
  assert.deepEqual([r.provider, r.fallback, Math.round(r.distanceMi), r.propane[0].name], ['osrm', true, 10, 'Fort McHenry Tunnel (I-95)'])
  assert.equal((await amy('route', { points: [points[0]] })).status, 400)
  assert.equal((await sql('select ran_at > now() - interval \'1 minute\' ok from private.upkeep'))[0].ok, true)
  process.env.STADIA_API_KEY = 'k'
  provider = (url) => (url.includes('stadiamaps') ? Response.json({ error: 'too tall' }, { status: 400 }) : osrm())
  assert.deepEqual([(await amy('route', { points })).status, (await amy('route', { points })).error.code], [422, 'no_route'])
  delete process.env.STADIA_API_KEY
  await sql("insert into public.routing_calls (user_id, fn, provider, ok, latency_ms) select $1, 'route', 'osrm', true, 1 from generate_series(1, 20)", [a.data.user.id])
  assert.equal((await amy('route', { points })).status, 429)
  assert.equal((await boss('rpc/routing_stats', { hours: 24 })).data.length > 0, true)

  // Alerts: queued by the database, sent and cleared by the server
  assert.match((await bob('push-key')).data.key, /^B[\w-]{86}$/)
  await bob('rpc/save_push_subscription', { p_endpoint: 'https://internal.example/x', p_p256dh: 'x', p_auth: 'y' })
  assert.equal((await amy('db', { table: 'messages', op: 'insert', values: { recipient_id: b.data.user.id, body: 'hi' } })).status, 200)
  assert.equal((await sql('select count(*)::int n from private.outbox'))[0].n, 0)
  assert.equal((await sql('select count(*)::int n from public.push_subscriptions'))[0].n, 0, 'an address that is not a push service is dropped, never called')
  assert.equal((await boss('rpc/admin_test_alert')).status, 200)
  assert.equal((await boss('db', { table: 'notifications', op: 'select' })).data[0].title, 'Test alert')

  // Password, then deleting the account
  const phone = browser()
  await phone('auth/login', { email: 'amy@example.com', password: PW })
  assert.equal((await amy('auth/password', { current: 'wrong', password: 'another horse' })).status, 403)
  assert.equal((await amy('auth/password', { current: PW, password: 'another horse' })).status, 200)
  assert.equal((await phone('auth/session')).data.user, null, 'other devices are signed out')
  assert.equal((await amy('rpc/delete_my_account')).status, 200)
  assert.equal((await amy('auth/session')).data.user, null)
  assert.equal((await bob('db', { table: 'lists', op: 'select' })).data[0].owner_id, b.data.user.id, 'a shared list passes to the other member')
  assert.equal((await bob('db', { table: 'places', op: 'select' })).data[0].user_id, null)
})

test('the live database: waits for permission, then both people keep their accounts', { skip }, async () => {
  await wipe()
  const legacy = new URL('../db/tests/legacy/', import.meta.url)
  const read = async (f) => (await readFile(new URL(f, legacy), 'utf8')).replace(/create extension if not exists (pg_net|pg_cron)[^;]*;/, '')
  const files = (await readdir(legacy)).sort()
  await sql(await read('supabase-stub.sql'))
  const hash = await bcrypt.hash(PW, 10)
  await sql(`insert into auth.users (email, encrypted_password, email_confirmed_at) values ('Greg@Example.com', $1, now()), ('wife@example.com', $1, now())`, [hash])
  for (const f of files.filter((x) => x.startsWith('2'))) await sql(await read(f))
  await sql('insert into public.admins select id from auth.users where email like \'Greg%\'')
  await sql('insert into public.places (user_id, list_id, name, lat, lng) select owner_id, id, \'Kept\', 1, 1 from public.lists')
  const before = await sql('select id from auth.users order by email')

  const greg = browser(), wife = browser()
  assert.equal((await greg('auth/session')).status, 500, 'refuses until the owner says so')
  assert.equal((await sql("select to_regclass('app_auth.users') t"))[0].t, null)
  process.env.CONVERT_SUPABASE_AUTH = 'yes'
  await closePool()
  assert.equal((await greg('auth/login', { email: 'greg@example.com', password: 'wrong wrong' })).status, 401)
  assert.equal((await greg('auth/login', { email: 'greg@example.com', password: PW })).status, 200)
  assert.equal((await wife('auth/login', { email: 'wife@example.com', password: PW })).status, 200)
  assert.deepEqual((await sql('select id from app_auth.users order by email')).map((r) => r.id).sort(), before.map((r) => r.id).sort())
  assert.equal((await greg('rpc/my_account_status')).data[0].is_admin, true)
  assert.equal((await wife('rpc/my_account_status')).data[0].is_admin, false)
  assert.equal((await greg('rpc/admin_exists')).data, true, 'setup stays closed')
  assert.deepEqual((await wife('db', { table: 'places', op: 'select' })).data.map((p) => p.name), ['Kept'])
  assert.match((await sql("select password_hash h from app_auth.users limit 1"))[0].h, /^scrypt\$/, 'old hashes are upgraded at sign-in')
  delete process.env.CONVERT_SUPABASE_AUTH
})

test('push addresses', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/x', 'https://web.push.apple.com/x', 'https://wns2-by3p.notify.windows.com/w/']) assert.equal(isPushService(ok), true, ok)
  for (const bad of ['http://fcm.googleapis.com/x', 'https://evilgoogleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://169.254.169.254/', 'https://fcm.googleapis.com:8443/', 'nope']) assert.equal(isPushService(bad), false, bad)
})
