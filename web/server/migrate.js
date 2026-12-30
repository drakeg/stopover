// Applies db/migrations in order, once each. Safe when several servers start together.
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

const dir = path.join(process.cwd(), 'db')
const AUTH = '0001_auth.sql'

// Tables in public that still point at Supabase's own users table.
const LEGACY = `select exists (select 1 from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace
  and confrelid = to_regclass('auth.users')) legacy`

export async function migrate(pool, { log = console.log } = {}) {
  const files = (await readdir(path.join(dir, 'migrations'))).filter((f) => f.endsWith('.sql')).sort()
  const c = await pool.connect()
  let broken
  try {
    await c.query('begin')
    await c.query("select pg_advisory_xact_lock(hashtext('app_migrations'))")
    await c.query('create table if not exists public.app_migrations (name text primary key, applied_at timestamptz not null default now())')
    await c.query('alter table public.app_migrations enable row level security')
    const done = new Set((await c.query('select name from public.app_migrations')).rows.map((r) => r.name))
    const apply = async (name) => {
      await c.query(await readFile(path.join(dir, 'migrations', name), 'utf8'))
      await c.query('insert into public.app_migrations (name) values ($1)', [name])
      done.add(name)
      log(`migration applied: ${name}`)
    }
    if (!done.has(AUTH)) {
      const { legacy } = (await c.query(LEGACY)).rows[0]
      // A preview build must not convert the database the live site is using.
      if (legacy && process.env.VERCEL_ENV === 'preview') throw new Error('this database still uses Supabase Auth; previews do not convert it')
      // Converting signs everyone out and stops the old site, so it waits for the owner's say-so.
      if (legacy && process.env.CONVERT_SUPABASE_AUTH !== 'yes') throw new Error('this database still uses Supabase Auth. Back it up, then set CONVERT_SUPABASE_AUTH=yes to convert it')
      await apply(AUTH)
      if (legacy) {
        await c.query(await readFile(path.join(dir, 'convert-supabase.sql'), 'utf8'))
        await c.query("select set_config('search_path', 'public', true)")
        // These describe what the old database already has.
        const baseline = JSON.parse(await readFile(path.join(dir, 'supabase-baseline.json'), 'utf8'))
        for (const name of baseline) {
          await c.query('insert into public.app_migrations (name) values ($1)', [name])
          done.add(name)
        }
        log('converted accounts from Supabase Auth')
      }
    }
    for (const name of files) if (!done.has(name)) await apply(name)
    await c.query('commit')
  } catch (e) {
    await c.query('rollback').catch((x) => { broken = x })
    throw e
  } finally {
    c.release(broken)
  }
}
