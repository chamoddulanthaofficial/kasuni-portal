/* Push only: deliberately no fetch handler or payroll-data cache. */
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { /* Use safe defaults. */ }
  event.waitUntil(self.registration.showNotification('Kasuni Portal', {
    body: message.test ? 'Notifications are working on this device.' : 'Remember to submit this week’s work hours.',
    icon: new URL('icons/icon-192.png', self.registration.scope).href,
    tag: typeof message.tag === 'string' ? message.tag : 'weekly-hours',
    data: { url: self.registration.scope }
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = self.registration.scope;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => client.url.startsWith(url));
    if (existing) return existing.focus();
    return self.clients.openWindow(url);
  })());
});
