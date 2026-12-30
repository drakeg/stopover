import pg from 'pg'
import { migrate } from './migrate.js'

const url = () => process.env.DATABASE_URL || process.env.POSTGRES_URL
export const hasDatabase = () => Boolean(url())

let pool, ready
export function getPool() {
  if (!pool) {
    pool = new pg.Pool({ connectionString: url(), max: Number(process.env.DATABASE_POOL_MAX) || 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 })
    pool.on('error', (e) => console.error('database connection lost:', e.message))
  }
  return pool
}

// Migrations run by themselves on the first request, so there is no setup command.
export function ensureReady() {
  if (process.env.AUTO_MIGRATE === '0') return Promise.resolve()
  ready ??= migrate(getPool()).catch((e) => { ready = undefined; throw e })
  return ready
}

export async function tx(fn) {
  const c = await getPool().connect()
  let broken
  try {
    await c.query('begin')
    const out = await fn(c)
    await c.query('commit')
    return out
  } catch (e) {
    await c.query('rollback').catch((x) => { broken = x })
    throw e
  } finally {
    c.release(broken)
  }
}

// Everything a browser asks for runs here: a limited role, with RLS seeing this user.
export const asUser = (userId, fn) => tx(async (c) => {
  await c.query("select set_config('app.user_id', $1, true), set_config('statement_timeout', '10000', true)", [userId || ''])
  await c.query(`set local role ${userId ? 'app_user' : 'app_anon'}`)
  return fn(c)
})

export const closePool = async () => { await pool?.end(); pool = ready = undefined }
