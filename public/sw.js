self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {
      title: 'تنبيه تجاوز سقف 15 دقيقة',
      body: event.data ? event.data.text() : 'يوجد بلاغ مسجل تجاوز الحد المسموح به.',
    };
  }

  const title = data.title || 'تنبيه تجاوز سقف 15 دقيقة';
  const options = {
    body: data.body || 'اضغط لفتح البلاغ مباشرة داخل النظام.',
    tag: data.tag || `balaghat-exceeded-${data.reportId || 'general'}`,
    requireInteraction: true,
    renotify: true,
    data: {
      reportId: data.reportId || '',
      workOrder: data.workOrder || '',
      monthYear: data.monthYear || '',
      url: data.url || '/',
      focus: data.focus || '',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const payloadData = event.notification.data || {};
  const targetUrl = payloadData.url || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            client.focus();
            client.postMessage({
              type: 'OPEN_REPORT_FROM_NOTIFICATION',
              payload: payloadData,
            });
            return;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
