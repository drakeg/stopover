// Talks to Stopover's own server (web/server). The session is an HttpOnly cookie, so no token
// is ever visible to JavaScript.

export type User = { id: string; email: string }
export type ApiError = { code: string; message: string }
// Rows aren't typed here: each caller casts to its own type, as with any SQL result.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Result<T = any> = { data: T; error: null } | { data: null; error: ApiError }

/** Never throws; network trouble comes back as an error like any other. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function call<T = any>(route: string, body: unknown = {}): Promise<Result<T>> {
  try {
    const res = await fetch(`/api/${route}`, {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const out = await res.json()
    if (out.error) {
      if (out.error.code === 'signed_out') announce(null)
      return { data: null, error: out.error }
    }
    return { data: (out.data ?? null) as T, error: null }
  } catch {
    return { data: null, error: { code: 'network', message: 'Couldn’t reach Stopover. Check your connection and try again.' } }
  }
}

const listeners = new Set<(user: User | null) => void>()
const announce = (user: User | null) => listeners.forEach((fn) => fn(user))
async function account<T extends { user?: User | null }>(route: string, body: unknown): Promise<Result<T>> {
  const out = await call<T>(`auth/${route}`, body)
  if (out.data?.user) announce(out.data.user)
  return out
}

export const auth = {
  /** Called with the user on sign-in and with null on sign-out. Returns a function that stops it. */
  onChange(fn: (user: User | null) => void) { listeners.add(fn); return () => { listeners.delete(fn) } },
  session: () => call<{ user: User | null; mail: boolean }>('auth/session'),
  signUp: (b: { email: string; password: string; meta?: Record<string, string>; setup?: boolean }) =>
    account<{ user: User | null; confirm?: boolean }>('signup', b),
  signIn: (email: string, password: string) => account<{ user: User }>('login', { email, password }),
  async signOut() { const out = await call('auth/logout'); if (!out.error) announce(null); return out },
  confirm: (token: string) => account<{ user: User; changed: boolean }>('confirm', { token }),
  forgot: (email: string) => call('auth/forgot', { email }),
  reset: (token: string, password: string) => account<{ user: User }>('reset', { token, password }),
  changePassword: (current: string, password: string) => call('auth/password', { current, password }),
  changeEmail: (email: string, password: string) => account<{ user?: User; confirm?: boolean }>('email', { email, password }),
}

type Op = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in'

// api.from('places').select('id, name').eq('id', x).order('name').limit(10)
// api.from('places').insert(row) / .update(values).eq(…) / .delete().eq(…)
// Add .select() to a write to get the rows back, .single() or .maybeSingle() for one row.
class Query implements PromiseLike<Result> {
  private q: Record<string, unknown> & { filters: unknown[]; order: unknown[] }
  private one: 'required' | 'optional' | null = null
  constructor(table: string) { this.q = { table, op: 'select', filters: [], order: [] } }
  select(cols = '*') { this.q.select = cols; return this }
  insert(values: object | object[]) { Object.assign(this.q, { op: 'insert', values }); return this }
  update(values: object) { Object.assign(this.q, { op: 'update', values }); return this }
  delete() { this.q.op = 'delete'; return this }
  private where(op: Op, col: string, v: unknown) { this.q.filters.push([op, col, v]); return this }
  eq(col: string, v: unknown) { return this.where('eq', col, v) }
  gt(col: string, v: unknown) { return this.where('gt', col, v) }
  gte(col: string, v: unknown) { return this.where('gte', col, v) }
  lt(col: string, v: unknown) { return this.where('lt', col, v) }
  lte(col: string, v: unknown) { return this.where('lte', col, v) }
  in(col: string, v: unknown[]) { return this.where('in', col, v) }
  order(col: string, { ascending = true } = {}) { this.q.order.push([col, ascending]); return this }
  limit(n: number) { this.q.limit = n; return this }
  single() { this.one = 'required'; return this }
  maybeSingle() { this.one = 'optional'; return this }
  private async run(): Promise<Result> {
    const out = await call('db', this.q)
    if (out.error || !this.one) return out
    if (out.data.length > 1 || (this.one === 'required' && !out.data.length)) {
      return { data: null, error: { code: 'not_one', message: 'That’s no longer there, or you don’t have access to it.' } }
    }
    return { data: out.data[0] ?? null, error: null }
  }
  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, fail)
  }
}

export const api = {
  from: (table: string) => new Query(table),
  rpc: (name: string, args?: Record<string, unknown>) => call(`rpc/${name}`, args),
}

/** Runs `fn` every `seconds` while the app is on screen, and again when it comes back. Returns a stop function. */
export function whileVisible(seconds: number, fn: () => void) {
  const run = () => { if (document.visibilityState === 'visible') fn() }
  const t = setInterval(run, seconds * 1000)
  document.addEventListener('visibilitychange', run)
  return () => { clearInterval(t); document.removeEventListener('visibilitychange', run) }
}
