import { useEffect, useRef, useState } from 'react'
import { api, auth } from '../lib/api'
import { legalHref, LegalLinks } from './Legal'

type Mode = 'in' | 'up' | 'forgot' | 'setup'
export const MIN_PASSWORD = 8

export type EmailLink = { kind: 'reset' | 'confirm'; token: string }
/** Reads /reset#token=… or /confirm#token=… (from an email), then takes the token out of the address bar. */
let link: EmailLink | null | undefined
export const emailLinkFromUrl = () => (link === undefined ? (link = readEmailLink()) : link)
function readEmailLink(): EmailLink | null {
  const kind = window.location.pathname.replace(/^\/|\/$/g, '')
  if (kind !== 'reset' && kind !== 'confirm') return null
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
  history.replaceState(null, '', '/')
  return token ? { kind, token } : null
}

export function Auth({ notice, problem }: { notice?: string; problem?: string | null } = {}) {
  const [mode, setMode] = useState<Mode>('in')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(problem ? { kind: 'error', text: problem } : null)

  // A new install has no admin yet: whoever set it up creates that account first.
  useEffect(() => { api.rpc('admin_exists').then(({ data }) => { if (data === false) setMode('setup') }) }, [])

  function switchTo(m: Mode) {
    setMode(m)
    setMsg(null)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const { error, data } = mode === 'in' ? await auth.signIn(email, password)
      : mode === 'forgot' ? await auth.forgot(email)
      : await auth.signUp({ email, password, meta: name.trim() ? { display_name: name.trim() } : {}, setup: mode === 'setup' })
    setBusy(false)
    if (error) return setMsg({ kind: 'error', text: error.message })
    // Same message whether or not the address has an account, so this can't be used to probe for users.
    if (mode === 'forgot') setMsg({ kind: 'ok', text: 'If that email has an account, a reset link is on its way. Check your inbox (and spam).' })
    else if (!data.user) setMsg({ kind: 'ok', text: 'Almost there — check your email and tap the link to confirm your account.' })
  }

  const creating = mode === 'up' || mode === 'setup'
  const title = mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create your account' : mode === 'setup' ? 'Create the admin account' : 'Reset your password'

  return (
    <main className="auth">
      <div className="brand big">
        <span className="sign">STOP</span>over
      </div>
      <p className="tagline">Save the places you pass. Find them again when you're headed that way.</p>
      <form onSubmit={submit} className="card stack">
        {notice && <p className="ok banner-ok">{notice}</p>}
        <h2>{title}</h2>
        {mode === 'setup' && <p className="muted small">This is a new Stopover. The first account runs it: moderation, business claims and routing health.</p>}
        {mode === 'forgot' && <p className="muted small">Enter your account email and we'll send a link to choose a new password.</p>}
        {creating && (
          <label>
            <span>Your name <span className="muted small">(optional)</span></span>
            <input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </label>
        )}
        <label>
          Email
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        {mode !== 'forgot' && (
          <label>
            <span className="label-row">
              Password
              {mode === 'in' && (
                <button type="button" className="btn link small" onClick={() => switchTo('forgot')}>Forgot password?</button>
              )}
            </span>
            <input
              type="password"
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
              minLength={creating ? MIN_PASSWORD : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {creating && <span className="muted small">At least {MIN_PASSWORD} characters.</span>}
          </label>
        )}
        {mode === 'up' && (
          <p className="muted small">
            By creating an account you agree to the <a href={legalHref('terms')}>Terms</a> and <a href={legalHref('privacy')}>Privacy policy</a>.
          </p>
        )}
        {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'} role="status">{msg.text}</p>}
        <button className="btn primary wide" disabled={busy}>
          {busy ? 'One moment…' : mode === 'in' ? 'Sign in' : creating ? 'Create account' : 'Send reset link'}
        </button>
        {mode === 'in' && <button type="button" className="btn link" onClick={() => switchTo('up')}>New here? Create an account</button>}
        {(mode === 'up' || mode === 'forgot') && <button type="button" className="btn link" onClick={() => switchTo('in')}>Back to sign in</button>}
      </form>
      <LegalLinks className="center" />
    </main>
  )
}

/** Shown after following a password-reset link. */
export function SetNewPassword({ token, onDone }: { token: string; onDone: (msg?: string) => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== confirm) return setErr("Those passwords don't match.")
    setBusy(true)
    setErr(null)
    const { error } = await auth.reset(token, password)
    setBusy(false)
    if (error) setErr(error.message)
    else onDone('Password updated — you’re signed in.')
  }

  return (
    <main className="auth">
      <div className="brand big"><span className="sign">STOP</span>over</div>
      <form onSubmit={submit} className="card stack">
        <h2>Choose a new password</h2>
        <label>
          New password
          <input type="password" autoComplete="new-password" minLength={MIN_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)} required />
          <span className="muted small">At least {MIN_PASSWORD} characters.</span>
        </label>
        <label>
          Type it again
          <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </label>
        {err && <p className="error">{err}</p>}
        <button className="btn primary wide" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
        <button type="button" className="btn link" onClick={() => onDone()}>Back to sign in</button>
      </form>
    </main>
  )
}

/** Shown after following a confirmation link (new account or changed email). */
export function ConfirmEmail({ token, onDone }: { token: string; onDone: (msg?: string) => void }) {
  const [err, setErr] = useState<string | null>(null)
  const sent = useRef(false)
  useEffect(() => {
    if (sent.current) return // links work once
    sent.current = true
    auth.confirm(token).then(({ data, error }) => {
      if (error) setErr(error.message)
      else onDone(data.changed ? `Your email is now ${data.user.email}.` : 'Email confirmed — you’re signed in.')
    })
  }, [token, onDone])
  return (
    <main className="auth">
      <div className="brand big"><span className="sign">STOP</span>over</div>
      <section className="card stack">
        <h2>Confirming your email</h2>
        {err ? <p className="error">{err}</p> : <p className="muted">One moment…</p>}
        {err && <button className="btn" onClick={() => onDone()}>Continue</button>}
      </section>
    </main>
  )
}
