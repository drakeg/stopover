// Lets the browser read and write the app's own tables and call its SQL functions.
// Names must be listed in server.config.js; the database then applies grants and RLS.
import { ApiError } from './error.js'

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/
const id = (v) => {
  if (typeof v !== 'string' || !IDENT.test(v)) throw new ApiError(400, 'bad_request', 'Bad name in request.')
  return `"${v}"`
}
const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', ilike: 'ilike' }

export async function callFunction(c, config, name, args) {
  if (!config.functions.includes(name)) throw new ApiError(404, 'not_found', 'No such function.')
  const keys = Object.keys(args || {})
  const list = keys.map((k, i) => `${id(k)} => $${i + 1}`).join(', ')
  const meta = await c.query("select bool_or(proretset) s from pg_proc where pronamespace = 'public'::regnamespace and proname = $1", [name])
  const params = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' && !Array.isArray(args[k]) ? JSON.stringify(args[k]) : args[k]))
  if (meta.rows[0].s) {
    return (await c.query(`select coalesce(json_agg(t), '[]') d from public.${id(name)}(${list}) t`, params)).rows[0].d
  }
  return (await c.query(`select to_json(public.${id(name)}(${list})) d`, params)).rows[0].d
}

function columns(select) {
  if (!select || select === '*') return '*'
  return String(select).split(',').map((s) => id(s.trim())).join(', ')
}

export async function queryTable(c, config, q) {
  if (!config.tables.includes(q.table)) throw new ApiError(404, 'not_found', 'No such table.')
  const t = `public.${id(q.table)}`
  const params = []
  const p = (v) => { params.push(v); return `$${params.length}` }
  const where = () => {
    const parts = (q.filters || []).map(([op, col, v]) => {
      if (op === 'is' && [null, true, false].includes(v)) return `${id(col)} is ${v}`
      if (op === 'not_null') return `${id(col)} is not null`
      if (op === 'in' && Array.isArray(v)) return `${id(col)} = any(${p(v)})`
      if (Object.hasOwn(OPS, op) && v !== null && typeof v !== 'object') return `${id(col)} ${OPS[op]} ${p(v)}`
      throw new ApiError(400, 'bad_request', 'Bad filter.')
    })
    return parts.length ? ` where ${parts.join(' and ')}` : ''
  }

  if (q.op === 'select') {
    const order = (q.order || []).map(([col, asc]) => `${id(col)} ${asc === false ? 'desc nulls last' : 'asc nulls last'}`).join(', ')
    const limit = Math.min(Math.max(Number.parseInt(q.limit ?? 1000, 10) || 0, 0), 1000)
    const sql = `select ${columns(q.select)} from ${t}${where()}${order ? ` order by ${order}` : ''} limit ${limit}`
    return (await c.query(`select coalesce(json_agg(t), '[]') d from (${sql}) t`, params)).rows[0].d
  }

  let sql
  if (q.op === 'insert') {
    const rows = Array.isArray(q.values) ? q.values : [q.values]
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r || {})))].map(id)
    if (!cols.length || rows.length > 1000) throw new ApiError(400, 'bad_request', 'Nothing to insert, or too many rows.')
    sql = `insert into ${t} (${cols.join(', ')}) select ${cols.join(', ')} from jsonb_populate_recordset(null::${t}, ${p(JSON.stringify(rows))}::jsonb)`
  } else if (q.op === 'update' || q.op === 'delete') {
    if (!q.filters?.length) throw new ApiError(400, 'bad_request', 'Updates and deletes need a filter.')
    if (q.op === 'delete') sql = `delete from ${t}${where()}`
    else {
      const cols = Object.keys(q.values || {}).map(id)
      if (!cols.length) throw new ApiError(400, 'bad_request', 'Nothing to update.')
      const v = p(JSON.stringify(q.values))
      const set = cols.map((k) => `${k} = (select v.${k} from jsonb_populate_record(null::${t}, ${v}::jsonb) v)`)
      sql = `update ${t} set ${set.join(', ')}${where()}`
    }
  } else throw new ApiError(400, 'bad_request', 'Unknown operation.')

  if (!q.select) { await c.query(sql, params); return null }
  return (await c.query(`with t as (${sql} returning ${columns(q.select)}) select coalesce(json_agg(t), '[]') d from t`, params)).rows[0].d
}
