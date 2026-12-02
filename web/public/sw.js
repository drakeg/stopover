// Stopover service worker: shows web-push notifications and opens the app when one is tapped.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = { title: 'Stopover', body: event.data?.text() } }
  event.waitUntil(self.registration.showNotification(data.title || 'Stopover', {
    body: data.body || '',
    tag: data.tag,
    renotify: !!data.tag,
    icon: 'icon.svg',
    badge: 'icon.svg',
    data: { url: new URL(data.url || './', self.registration.scope).href },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || self.registration.scope
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const open = wins.find((w) => w.url.startsWith(self.registration.scope))
    if (open) { await open.focus(); return }
    await self.clients.openWindow(url)
  })())
})
