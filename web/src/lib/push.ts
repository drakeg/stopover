import { Capacitor } from '@capacitor/core'
import { supabase } from './supabase'

/** Public half of the VAPID key pair (the private half is in Supabase Vault). */
export const VAPID_PUBLIC_KEY = 'BBzVq7G_-hrPHMogvgWiT5_BZPKpJuI-05nN9LRvkpf2W8N6XXvmdjVdU2Uh0t47G0IjT_0YzOJ8QtRZkGLLaYI'

export type PushState = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on'

export function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** iPhone/iPad Safari only allows web push for apps added to the Home Screen. */
export function isIosBrowserTab(ua = navigator.userAgent, standalone = matchMedia?.('(display-mode: standalone)').matches) {
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)
  return ios && !standalone && !(navigator as Navigator & { standalone?: boolean }).standalone
}

const supported = () =>
  !Capacitor.isNativePlatform() && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function registration() {
  return navigator.serviceWorker.register('sw.js')
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return isIosBrowserTab() ? 'needs-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  const reg = await registration()
  const sub = await reg.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

export async function enablePush(): Promise<PushState> {
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return perm === 'denied' ? 'blocked' : 'off'
  const reg = await registration()
  await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(VAPID_PUBLIC_KEY) }))
  const json = sub.toJSON()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint, p_p256dh: json.keys?.p256dh, p_auth: json.keys?.auth, p_user_agent: navigator.userAgent,
  })
  if (error) throw new Error(error.message)
  return 'on'
}

export async function disablePush(): Promise<PushState> {
  const reg = await registration()
  const sub = await reg.pushManager.getSubscription()
  if (sub) {
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
    await sub.unsubscribe()
  }
  return 'off'
}
