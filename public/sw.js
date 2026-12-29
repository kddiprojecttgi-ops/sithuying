const ICON_CACHE = 'olu-push-assets-v1';
const DEFAULT_ICON = '/pwa-192x192.png';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(ICON_CACHE)
      .then((cache) => cache.add(DEFAULT_ICON))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('olu-push-assets-') && k !== ICON_CACHE).map((k) => caches.delete(k)))
      )
      .catch(() => undefined)
      .then(() => self.clients.claim())
  );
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
  // Avoid static colliding tags so repeat alerts always display a fresh banner on iOS.
  const options = {
    body,
    icon: DEFAULT_ICON,
    badge: DEFAULT_ICON,
    data: { url },
  };
  if (payload.tag && payload.tag !== 'olu-partner-online') {
    options.tag = String(payload.tag);
    options.renotify = true;
  }

  event.waitUntil(
    self.registration.showNotification(title, options).catch(() =>
      self.registration.showNotification(title, {
        body,
        icon: DEFAULT_ICON,
        data: { url },
      }).catch(() =>
        self.registration.showNotification(title, {
          body,
          data: { url },
        })
      )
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
