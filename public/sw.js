const DEFAULT_ICON = '/pwa-192x192.png';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'Our Little Universe', body: event.data ? event.data.text() : '' };
  }

  const title = payload.title || 'Our Little Universe';
  const body = payload.body || '';
  const url = payload.url || '/';

  // WebKit/iOS Safari requires showNotification() immediately inside waitUntil().
  // Keep options minimal and compatible with Safari 16.4+ APNs Web Push.
  const options = {
    body,
    icon: DEFAULT_ICON,
    badge: DEFAULT_ICON,
    data: { url },
  };

  if (payload.tag) {
    options.tag = String(payload.tag);
  }

  event.waitUntil(
    self.registration.showNotification(title, options).catch(() =>
      self.registration.showNotification(title, {
        body,
        data: { url },
      })
    )
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
