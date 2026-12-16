const DEFAULT_ICON = '/assets/aistudio/IMG_20261215_174632_317_87b882da.jpg';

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
  const tag = payload.tag || 'our-little-universe';
  const body = payload.body || '';
  const url = payload.url || '/';

  // Always call showNotification inside push handler (required by iOS Safari & Chrome userVisibleOnly)
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: DEFAULT_ICON,
      badge: DEFAULT_ICON,
      tag,
      renotify: Boolean(payload.tag),
      vibrate: [140, 60, 140],
      data: { url },
    })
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
