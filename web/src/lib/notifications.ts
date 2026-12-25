import { supabase } from './supabase'

export type NotificationKind = 'review_reply' | 'business_verified' | 'business_rejected' | 'claim_pending' | 'report_new' | 'routing_alert'

export type AppNotification = {
  id: string
  kind: NotificationKind
  title: string
  body: string | null
  ref_id: string | null
  read_at: string | null
  created_at: string
}

/** Where tapping a notification should take you. */
export function notificationTarget(kind: NotificationKind): 'account' | 'moderation' | null {
  if (kind === 'claim_pending' || kind === 'report_new' || kind === 'routing_alert') return 'moderation'
  if (kind === 'business_verified' || kind === 'business_rejected') return 'account'
  return null
}

export const unreadCount = (list: Pick<AppNotification, 'read_at'>[]) => list.filter((n) => !n.read_at).length

/** "just now", "5 min ago", "3 h ago", "Nov 12" */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export async function myNotifications(): Promise<AppNotification[]> {
  const { data, error } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(50)
  if (error) throw new Error(error.message)
  return data as AppNotification[]
}

export async function markRead(ids?: string[]) {
  const { error } = await supabase.rpc('mark_notifications_read', { p_ids: ids ?? null })
  if (error) throw new Error(error.message)
}
