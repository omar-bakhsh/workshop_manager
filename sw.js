const CACHE_NAME = 'workshop-manager-v6.0-20261222'; // Version increment to force clear
const urlsToCache = [
    '/',
    '/login.html',
    '/admin.html',
    '/employee.html'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    return caches.delete(cacheName); // NUCLEAR CLEAR
                })
            );
        }).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    // Network First strategy for everything
    event.respondWith(
        fetch(event.request).catch(() => {
            return caches.match(event.request).then(cachedResponse => {
                if (cachedResponse) {
                    return cachedResponse;
                }
                // If it's an API request and server is down, return synthetic error response
                if (event.request.url.includes('/api/')) {
                    return new Response(JSON.stringify({ error: 'Server Unreachable' }), {
                        status: 503,
                        headers: { 'Content-Type': 'application/json' }
                    });
                }
                // Otherwise return a generic error response
                return Response.error();
            });
        })
    );
});

self.addEventListener('push', (event) => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'نظام إدارة الورشة', body: event.data ? event.data.text() : '' }; }
    event.waitUntil(self.registration.showNotification(data.title || 'نظام إدارة الورشة', {
        body: data.body || '', dir: 'rtl', lang: 'ar',
        tag: data.tag || 'workshop-notification',
        data: { url: data.url || '/employee.html' }
    }));
});
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = (event.notification.data && event.notification.data.url) || '/employee.html';
    event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
        for (const client of list) { if ('focus' in client) { client.navigate(url); return client.focus(); } }
        return clients.openWindow(url);
    }));
});
