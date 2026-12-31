// Imported into the generated Workbox service worker (vite.config.js).
// iOS revokes push permission when a push arrives without a visible
// notification, so every push shows one, even if the payload is malformed.
self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { /* show the fallback */ }
  const note = payload.notification || {};
  const url = payload.data?.url || payload.fcmOptions?.link || '/?source=push';
  event.waitUntil(self.registration.showNotification(note.title || 'Leveld', {
    body: note.body || 'You have quests waiting.',
    tag: note.tag || 'leveld',
    icon: note.icon || '/pwa-192x192.png',
    badge: note.badge || '/pwa-192x192.png',
    renotify: !!note.tag,
    data: { url },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const open = windows.find(client => new URL(client.url).origin === self.location.origin);
    return open ? open.focus() : self.clients.openWindow(target);
  }));
});
