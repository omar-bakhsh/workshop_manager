/* Service worker: تشغيل أوفلاين فعلي.
   - عند التثبيت يخزّن صفحات وأصول التشغيل الأساسية.
   - الصفحات: شبكة أولًا ثم آخر نسخة محفوظة عند الانقطاع.
   - الأصول الثابتة: محفوظة أولًا مع تحديث خلفي.
   - API لا يمر هنا: طبقة public/js/offline.js تدير بياناتها وقائمة انتظارها.
   - لا يمسح إلا كاش الإصدارات القديمة من هذا التطبيق. */
const CACHE_NAME = 'workshop-manager-v8.15-delegate-other-expenses-20261224';
const CORE_URLS = [
    '/',
    '/login.html',
    '/admin.html',
    '/reception.html', '/delegate_parts.html',
    '/employee.html',
    '/inspector.html',
    '/job_order.html',
    '/inspections_list.html',
    '/job_orders_list.html',
    '/cash_box.html',
    '/daily_card.html',
    '/invoices.html',
    '/clients_manager.html',
    '/reports.html',
    '/settings.html',
    '/manifest.json',
    '/public/css/theme.css',
    '/public/css/admin.css',
    '/public/js/theme.js',
    '/public/js/offline.js',
    '/public/js/app-config.js',
    '/public/js/admin.js',
    '/public/js/cash-items.js',
    '/public/js/payment-entry.js',
    '/public/js/invoice-sheet.js',
    '/public/js/notif-bell.js',
    '/public/js/zatca-qr.js',
    '/icon-192.svg',
    '/icon-512.svg'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => Promise.allSettled(CORE_URLS.map((u) => cache.add(u))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((names) => Promise.all(
            names.filter((n) => n.startsWith('workshop-manager-') && n !== CACHE_NAME)
                .map((n) => caches.delete(n))
        )).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.startsWith('/api/')) return; // offline.js يدير API

    if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname === '/') {
        event.respondWith(
            fetch(req).then((res) => {
                if (res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(req, copy));
                }
                return res;
            }).catch(async () => {
                const cache = await caches.open(CACHE_NAME);
                return (await cache.match(req, { ignoreSearch: true }))
                    || (await cache.match('/login.html'))
                    || Response.error();
            })
        );
        return;
    }

    if (/\.(js|css|svg|png|jpg|jpeg|webp|ico|woff2?)$/i.test(url.pathname)) {
        /* شبكة أولًا للأصول أيضًا: cache-first كان يخلط نسخًا قديمة
           وجديدة بعد النشر فينكسر الجلب رغم سلامة الخادم. */
        event.respondWith(
            fetch(req).then((res) => {
                if (res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((c) => c.put(req, copy));
                }
                return res;
            }).catch(async () => {
                const cache = await caches.open(CACHE_NAME);
                return (await cache.match(req, { ignoreSearch: true })) || Response.error();
            })
        );
    }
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
