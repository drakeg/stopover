import { useCallback, useEffect, useRef, useState } from 'react'
import { auth, whileVisible } from '../lib/api'
import { saveProfile, type Profile } from '../lib/data'
import { disablePush, enablePush, pushState, type PushState } from '../lib/push'
import { ago, markRead, myNotifications, notificationTarget, unreadCount, type AppNotification } from '../lib/notifications'

/** Bell in the header: live count of unread notifications and a panel listing them. */
export function NotificationBell({ userId, onOpen }: { userId: string; onOpen: (target: 'account' | 'moderation') => void }) {
  const [list, setList] = useState<AppNotification[]>([])
  const [open, setOpen] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const load = useCallback(() => { myNotifications().then(setList).catch(() => undefined) }, [])

  useEffect(() => {
    load()
    return whileVisible(60, load)
  }, [userId, load])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (panel.current && !panel.current.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  const unread = unreadCount(list)
  const readLocally = (ids?: string[]) =>
    setList((l) => l.map((n) => (!n.read_at && (!ids || ids.includes(n.id)) ? { ...n, read_at: new Date().toISOString() } : n)))

  function choose(n: AppNotification) {
    if (!n.read_at) { readLocally([n.id]); markRead([n.id]).catch(() => undefined) }
    const target = notificationTarget(n.kind)
    if (target) { setOpen(false); onOpen(target) }
  }

  return (
    <div className="bell-wrap" ref={panel}>
      <button className="btn link small bell" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
        🔔{unread > 0 && <span className="badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="card notif-panel" role="dialog" aria-label="Notifications">
          <div className="report-head">
            <strong>Notifications</strong>
            {unread > 0 && <button className="btn link small" onClick={() => { readLocally(); markRead().catch(() => undefined) }}>Mark all read</button>}
          </div>
          {list.length === 0 && <p className="muted small">Nothing yet. You’ll hear here when a business replies to your review or your listing is verified.</p>}
          <ul className="notif-list">
            {list.map((n) => (
              <li key={n.id}>
                <button className={`notif ${n.read_at ? '' : 'unread'}`} onClick={() => choose(n)}>
                  <span className="notif-title">{n.title}</span>
                  {n.body && <span className="notif-body">{n.body}</span>}
                  <span className="muted small">{ago(n.created_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

const PUSH_TEXT: Record<PushState, string> = {
  on: 'On for this device. You’ll get an alert for new messages, replies to your reviews and listing updates, even when Stopover is closed.',
  off: 'Get an alert on this device for new messages, replies to your reviews and listing updates, even when Stopover is closed.',
  blocked: 'Notifications are blocked for this site. Allow them in your browser’s site settings, then come back here.',
  'needs-install': 'On iPhone and iPad, add Stopover to your Home Screen first (Share → Add to Home Screen), then open it from there to turn alerts on.',
  unsupported: 'This browser can’t show alerts from websites. Try Chrome, Edge, Firefox or Safari (macOS, or iOS from the Home Screen).',
}

/** Account card: turn web-push alerts on or off for this device. */
export function PushCard() {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { pushState().then(setState).catch(() => setState('unsupported')) }, [])
  if (!state) return null
  async function toggle(on: boolean) {
    setBusy(true); setErr(null)
    try { setState(await (on ? enablePush() : disablePush())) } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  return (
    <section className="card stack">
      <h2>Alerts on this device</h2>
      <p className="muted small">{PUSH_TEXT[state]}</p>
      {err && <p className="error">{err}</p>}
      {state === 'off' && <button className="btn primary" disabled={busy} onClick={() => toggle(true)}>{busy ? 'Turning on…' : 'Turn on alerts'}</button>}
      {state === 'on' && <button className="btn" disabled={busy} onClick={() => toggle(false)}>Turn off for this device</button>}
    </section>
  )
}

/** Account card: which emails to get. Hidden until the site can send email. */
export function EmailAlertsCard({ profile, onProfile }: { profile: Profile; onProfile: (p: Profile) => void }) {
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { auth.session().then(({ data }) => setEnabled(!!data?.mail)) }, [])
  if (!enabled) return null
  async function set(patch: Partial<Profile>) {
    setBusy(true); setErr(null)
    try { onProfile(await saveProfile(profile.id, patch)) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <section className="card stack">
      <h2>Email alerts</h2>
      <label className="toggle">
        <input type="checkbox" checked={profile.email_messages ?? true} disabled={busy} onChange={(e) => set({ email_messages: e.target.checked })} />
        New messages (one email until you read it)
      </label>
      <label className="toggle">
        <input type="checkbox" checked={profile.email_updates ?? true} disabled={busy} onChange={(e) => set({ email_updates: e.target.checked })} />
        Replies to your reviews and listing updates
      </label>
      {err && <p className="error">{err}</p>}
    </section>
  )
}
