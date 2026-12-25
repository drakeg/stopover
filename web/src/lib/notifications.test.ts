import { describe, expect, it } from 'vitest'
import { ago, notificationTarget, unreadCount } from './notifications'

describe('notifications', () => {
  it('routes admin items to moderation and business items to the account page', () => {
    expect(notificationTarget('claim_pending')).toBe('moderation')
    expect(notificationTarget('report_new')).toBe('moderation')
    expect(notificationTarget('routing_alert')).toBe('moderation')
    expect(notificationTarget('business_verified')).toBe('account')
    expect(notificationTarget('review_reply')).toBeNull()
  })
  it('counts unread', () => {
    expect(unreadCount([{ read_at: null }, { read_at: '2026-12-01' }, { read_at: null }])).toBe(2)
  })
  it('formats relative times', () => {
    const now = Date.parse('2026-12-02T12:00:00Z')
    expect(ago('2026-12-02T11:59:30Z', now)).toBe('just now')
    expect(ago('2026-12-02T11:55:00Z', now)).toBe('5 min ago')
    expect(ago('2026-12-02T09:00:00Z', now)).toBe('3 h ago')
  })
})
