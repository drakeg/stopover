import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { ago, markRead, myNotifications, notificationTarget, unreadCount, type AppNotification } from '../lib/notifications'

/** Bell in the header: live count of unread notifications and a panel listing them. */
export function NotificationBell({ userId, onOpen }: { userId: string; onOpen: (target: 'account' | 'moderation') => void }) {
  const [list, setList] = useState<AppNotification[]>([])
  const [open, setOpen] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const load = useCallback(() => { myNotifications().then(setList).catch(() => undefined) }, [])

  useEffect(() => {
    load()
    const ch = supabase
      .channel(`notifications-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, load)
      .subscribe()
    const t = setInterval(load, 120000)
    return () => { supabase.removeChannel(ch); clearInterval(t) }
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
