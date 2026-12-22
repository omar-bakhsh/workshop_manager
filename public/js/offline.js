/* طبقة تشغيل أوفلاين فعلية لسيستم الورشة:
   - آخر بيانات GET التشغيلية محفوظة في IndexedDB وتُعرض عند الانقطاع
     مع تنبيه واضح أنها بيانات محفوظة ووقت حفظها.
   - العمليات التشغيلية الأساسية (كرت عمل، صندوق، تقفيل معلّق) تُحفظ
     في قائمة انتظار محلية لا تضيع بإغلاق المتصفح، برقم مؤقت OFF-،
     وتُزامَن تلقائيًا عند عودة الاتصال بمفتاح عدم تكرار يمنع ازدواج
     القيود والفواتير في الخادم.
   - تابي وZATCA وواتساب والذكاء لا تعمل دون اتصال: تُمنع برسالة واضحة.
   - التقفيل أوفلاين ليس فاتورة نهائية: عملية معلقة برقم مؤقت تتحول
     لفاتورة برقمها الرسمي عند المزامنة فقط. */
(function () {
  'use strict';
  if (window.__atenzaOfflineLoaded) return;
  window.__atenzaOfflineLoaded = true;
  var nativeFetch = window.fetch.bind(window);

  /* ---------- تخزين محلي: IndexedDB مع بديل localStorage ---------- */
  var DB_NAME = 'atenza-offline', DB_VER = 1;
  var idb = null, idbReady = null;
  function openDb() {
    if (idbReady) return idbReady;
    idbReady = new Promise(function (resolve) {
      if (!('indexedDB' in window)) return resolve(null);
      var rq = indexedDB.open(DB_NAME, DB_VER);
      rq.onupgradeneeded = function () {
        var db = rq.result;
        if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache', { keyPath: 'url' });
      };
      rq.onsuccess = function () { idb = rq.result; resolve(idb); };
      rq.onerror = function () { resolve(null); };
    });
    return idbReady;
  }
  function lsGet(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function lsSet(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
  function idbOp(store, mode, fn) {
    return openDb().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        var tx = db.transaction(store, mode);
        var rq = fn(tx.objectStore(store));
        tx.oncomplete = function () { resolve(rq ? rq.result : true); };
        tx.onerror = function () { resolve(null); };
      });
    });
  }
  var store = {
    queueAll: function () {
      return idbOp('queue', 'readonly', function (s) { return s.getAll(); }).then(function (rows) {
        return rows || lsGet('atenzaOfflineQueue', []);
      });
    },
    queuePut: function (op) {
      return idbOp('queue', 'readwrite', function (s) { return s.put(op); }).then(function (r) {
        if (r === null) {
          var q = lsGet('atenzaOfflineQueue', []).filter(function (x) { return x.id !== op.id; });
          q.push(op); lsSet('atenzaOfflineQueue', q);
        }
      });
    },
    queueDelete: function (id) {
      return idbOp('queue', 'readwrite', function (s) { return s.delete(id); }).then(function (r) {
        if (r === null) lsSet('atenzaOfflineQueue', lsGet('atenzaOfflineQueue', []).filter(function (x) { return x.id !== id; }));
      });
    },
    cacheGet: function (url) {
      return idbOp('cache', 'readonly', function (s) { return s.get(url); }).then(function (row) {
        if (row) return row;
        var all = lsGet('atenzaOfflineCache', {});
        return all[url] || null;
      });
    },
    cachePut: function (row) {
      return idbOp('cache', 'readwrite', function (s) { return s.put(row); }).then(function (r) {
        if (r === null) { var all = lsGet('atenzaOfflineCache', {}); all[row.url] = row; lsSet('atenzaOfflineCache', all); }
      });
    }
  };

  /* ---------- تصنيف المسارات ---------- */
  var BLOCKED = [
    { re: /^\/api\/tabby\/(checkout|test|settings)/, label: 'تابي' },
    { re: /\/refund/, label: 'الاسترداد' },
    { re: /^\/api\/zatca\/(send|settings)/, label: 'إرسال ZATCA' },
    { re: /^\/api\/ai\//, label: 'الذكاء الاصطناعي' },
    { re: /send-openwa|whatsapp|openwa/i, label: 'واتساب' },
    { re: /^\/api\/backup/, label: 'النسخ الاحتياطي' },
    { re: /^\/api\/login$/, label: 'تسجيل الدخول' }
  ];
  var QUEUEABLE = [
    { method: 'POST', re: /^\/api\/cash-box$/, label: 'قيد صندوق' },
    { method: 'POST', re: /^\/api\/cash-box\/categories$/, label: 'بند صندوق' },
    { method: 'POST', re: /^\/api\/inspections$/, label: 'كرت عمل جديد' },
    { method: 'PUT', re: /^\/api\/inspections\/[^/]+$/, label: 'تحديث كرت عمل' },
    { method: 'PATCH', re: /^\/api\/inspections\/[^/]+\/(status|notes)$/, label: 'تحديث حالة كرت' },
    { method: 'POST', re: /^\/api\/inspections\/[^/]+\/convert-to-job$/, label: 'تحويل لأمر عمل' },
    { method: 'POST', re: /^\/api\/inspections\/[^/]+\/(close-invoice|convert-to-invoice)$/, label: 'تقفيل فاتورة معلّق', close: true },
    { method: 'POST', re: /^\/api\/inspections\/[^/]+\/collect-receivable$/, label: 'تحصيل ذمة' },
    { method: 'POST', re: /^\/api\/clients$/, label: 'عميل جديد' }
  ];
  var CACHEABLE_GET = [
    '/api/inspections', '/api/job-orders', '/api/clients', '/api/cash-box',
    '/api/employees', '/api/technicians', '/api/services', '/api/sections',
    '/api/reports', '/api/parts', '/api/suppliers', '/api/appointments',
    '/api/lifts', '/api/banks', '/api/terms', '/api/work-schedule'
  ];
  function blockedLabel(path) {
    for (var i = 0; i < BLOCKED.length; i++) if (BLOCKED[i].re.test(path)) return BLOCKED[i].label;
    return null;
  }
  function queueable(method, path) {
    for (var i = 0; i < QUEUEABLE.length; i++) {
      if (QUEUEABLE[i].method === method && QUEUEABLE[i].re.test(path)) return QUEUEABLE[i];
    }
    return null;
  }
  function cacheable(path) {
    if (blockedLabel(path)) return false;
    if (/settings|health|login|auth|push|tabby|zatca|ai\//.test(path)) return false;
    return CACHEABLE_GET.some(function (p) { return path === p || path.indexOf(p + '/') === 0; });
  }
  function uid() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function tempRef() {
    return 'OFF-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' +
      Math.random().toString(36).slice(2, 7).toUpperCase();
  }
  function jsonResponse(status, obj, extraHeaders) {
    var headers = { 'Content-Type': 'application/json; charset=utf-8' };
    if (extraHeaders) Object.keys(extraHeaders).forEach(function (k) { headers[k] = extraHeaders[k]; });
    return new Response(JSON.stringify(obj), { status: status, headers: headers });
  }

  /* ---------- حالة المزامنة والتنبيهات ---------- */
  var syncing = false;
  var lastSyncAt = lsGet('atenzaOfflineLastSync', null);
  function emit() {
    return store.queueAll().then(function (q) {
      var detail = {
        pending: q.filter(function (x) { return x.status === 'pending'; }).length,
        failed: q.filter(function (x) { return x.status === 'failed'; }).length,
        syncing: syncing,
        lastSyncAt: lastSyncAt
      };
      try { window.dispatchEvent(new CustomEvent('atenza:offline-queue', { detail: detail })); } catch (e) {}
      return detail;
    });
  }
  var bannerTimer = null;
  function showBanner(text, sticky) {
    if (!document.body) return;
    var el = document.getElementById('atenzaOfflineBanner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'atenzaOfflineBanner';
      el.className = 'no-print';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;inset-inline:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:1200;' +
        'max-width:560px;margin-inline:auto;background:#111827;color:#fff;border-radius:12px;padding:10px 14px;' +
        'font-size:13px;font-weight:700;display:flex;gap:10px;align-items:center;justify-content:space-between;' +
        'box-shadow:0 10px 30px rgba(0,0,0,.25)';
      el.innerHTML = '<span></span><button type="button" aria-label="إغلاق" style="flex:none;width:44px;height:44px;border:0;border-radius:10px;background:rgba(255,255,255,.14);color:#fff;cursor:pointer">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
      el.querySelector('button').onclick = function () { el.remove(); };
      document.body.appendChild(el);
    }
    el.querySelector('span').textContent = text;
    if (bannerTimer) clearTimeout(bannerTimer);
    if (!sticky) bannerTimer = setTimeout(function () { if (el.parentNode) el.remove(); }, 9000);
  }
  function fmtTime(iso) {
    try {
      return new Date(iso).toLocaleString('ar-SA-u-nu-latn', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    } catch (e) { return iso || ''; }
  }

  /* ---------- حفظ عملية في قائمة الانتظار ---------- */
  function syntheticFor(op, rule) {
    var msg = 'حُفظت العملية أوفلاين برقم مؤقت ' + op.tempRef + ' وستتم مزامنتها تلقائيًا عند عودة الاتصال';
    if (rule && rule.close) {
      return {
        success: true, offline_queued: true, temp_invoice_number: op.tempRef,
        invoice_number: op.tempRef, message: msg + '. ليست فاتورة نهائية حتى تتم المزامنة ويصدر رقمها الرسمي.'
      };
    }
    return { success: true, offline_queued: true, id: op.tempRef, temp_id: op.tempRef, message: msg };
  }
  function enqueue(method, url, path, bodyText, headers, rule) {
    var payload = null;
    try { payload = bodyText ? JSON.parse(bodyText) : null; } catch (e) {}
    if (rule && rule.close && payload && payload.payments && Number(payload.payments.tabby) > 0) {
      return Promise.resolve(jsonResponse(503, {
        success: false, offline_blocked: true,
        message: 'تابي يحتاج اتصالًا ولا يعمل دون اتصال. أزل جزء تابي أو انتظر عودة الاتصال قبل التقفيل.'
      }));
    }
    var op = {
      id: uid(), idempotencyKey: 'offline-' + uid(), tempRef: tempRef(),
      method: method, url: url, path: path, body: bodyText || null, payload: payload,
      headers: headers || {}, label: rule ? rule.label : 'عملية',
      status: 'pending', error: null, createdAt: new Date().toISOString(), attempts: 0
    };
    return store.queuePut(op).then(function () {
      emit();
      showBanner(op.label + ' حُفظت أوفلاين برقم مؤقت ' + op.tempRef + ' — بانتظار المزامنة');
      return jsonResponse(202, syntheticFor(op, rule));
    });
  }

  /* ---------- دمج العمليات المعلقة في العرض المحفوظ ---------- */
  function mergePending(path, data) {
    return store.queueAll().then(function (q) {
      var pending = q.filter(function (x) { return x.status !== 'failed'; });
      if (!pending.length || !data || typeof data !== 'object') return data;
      if (path === '/api/cash-box') {
        var rows = pending.filter(function (x) { return x.path === '/api/cash-box' && x.payload; })
          .map(function (x) {
            var p = x.payload;
            var signed = p.entry_type === 'receipt' ? Number(p.amount) || 0 : -(Number(p.amount) || 0);
            return Object.assign({}, p, {
              id: x.tempRef, amount: signed, signed_amount: signed,
              offline_queued: true, description: (p.description || '') + ' (أوفلاين ' + x.tempRef + ')'
            });
          });
        if (Array.isArray(data)) return rows.concat(data);
        if (Array.isArray(data.entries)) data.entries = rows.concat(data.entries);
      }
      if (path === '/api/inspections') {
        var cards = pending.filter(function (x) { return x.method === 'POST' && x.path === '/api/inspections' && x.payload; })
          .map(function (x) {
            return Object.assign({}, x.payload, { id: x.tempRef, offline_queued: true });
          });
        if (Array.isArray(data)) return cards.concat(data);
        if (Array.isArray(data.data)) data.data = cards.concat(data.data);
        if (Array.isArray(data.inspections)) data.inspections = cards.concat(data.inspections);
      }
      return data;
    });
  }

  /* ---------- اعتراض fetch ---------- */
  function parseArgs(input, init) {
    var url, method = 'GET', headers = {}, body = null;
    if (typeof input === 'string' || input instanceof URL) {
      url = String(input);
      if (init) {
        method = (init.method || 'GET').toUpperCase();
        body = init.body != null ? init.body : null;
        var h = init.headers || {};
        if (h instanceof Headers) h.forEach(function (v, k) { headers[k] = v; });
        else if (Array.isArray(h)) h.forEach(function (pair) { headers[pair[0]] = pair[1]; });
        else Object.keys(h).forEach(function (k) { headers[k] = h[k]; });
      }
    } else if (input && input.url) {
      url = input.url; method = (input.method || 'GET').toUpperCase();
      input.headers.forEach(function (v, k) { headers[k] = v; });
      if (init && init.body != null) body = init.body;
      if (init && init.method) method = init.method.toUpperCase();
    }
    return { url: url, method: method, headers: headers, body: body };
  }
  function authHeaders(headers) {
    var out = Object.assign({}, headers);
    var hasAuth = Object.keys(out).some(function (k) { return k.toLowerCase() === 'authorization'; });
    if (!hasAuth) {
      var token = null;
      try { token = localStorage.getItem('token') || localStorage.getItem('auth_token'); } catch (e) {}
      if (token) out.Authorization = 'Bearer ' + token;
    }
    return out;
  }

  window.fetch = function (input, init) {
    var a = parseArgs(input, init);
    var parsed;
    try { parsed = new URL(a.url, location.href); } catch (e) { return nativeFetch(input, init); }
    if (parsed.origin !== location.origin || parsed.pathname.indexOf('/api/') !== 0) {
      return nativeFetch(input, init);
    }
    var path = parsed.pathname;
    var fullUrl = parsed.pathname + parsed.search;
    var bodyText = typeof a.body === 'string' ? a.body : null;
    var rule = a.method !== 'GET' ? queueable(a.method, path) : null;
    var blocked = a.method !== 'GET' ? blockedLabel(path) : null;
    var offlineNow = navigator.onLine === false;

    if (a.method === 'GET') {
      /* كرت مؤقت أنشئ أوفلاين: يُعرض من قائمة الانتظار نفسها */
      var tempMatch = path.match(/^\/api\/inspections\/(OFF-[^/]+)$/);
      if (tempMatch) {
        return store.queueAll().then(function (q) {
          var op = q.filter(function (x) { return x.tempRef === tempMatch[1]; })[0];
          if (op && op.payload) {
            return jsonResponse(200, Object.assign({}, op.payload, {
              id: op.tempRef, items: op.payload.items || [], offline_queued: true
            }));
          }
          return nativeFetch(input, init);
        });
      }
      function cachedFallback(err) {
        if (!cacheable(path)) throw err;
        return store.cacheGet(fullUrl).then(function (row) {
          if (!row) throw err;
          var data = null;
          try { data = JSON.parse(row.body); } catch (e) {}
          return mergePending(path, data).then(function (merged) {
            showBanner('تعرض بيانات محفوظة من آخر اتصال (' + fmtTime(row.savedAt) + ')، وقد لا تشمل أحدث التغييرات');
            return jsonResponse(200, merged, { 'X-Offline-Cache': row.savedAt });
          });
        });
      }
      return nativeFetch(input, init).then(function (res) {
        /* انتهاء الجلسة بعد إعادة تشغيل الخادم عند النشر: تحويل صريح
           للدخول من هنا، لا رسالة فشل جلب عامة فوق صفحة فارغة. */
        if (res.status === 401 && path !== '/api/login' &&
            !/login\.html$/.test(location.pathname)) {
          try {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            sessionStorage.setItem('atenzaSessionExpired', '1');
          } catch (e) {}
          showBanner('انتهت الجلسة، سجّل الدخول مجددًا', true);
          setTimeout(function () { location.href = 'login.html'; }, 350);
          return res;
        }
        /* خطأ خادم عند الجلب: البيانات المحفوظة أفضل من صفحة فارغة */
        if (res.status >= 500 && cacheable(path)) {
          return cachedFallback(new Error('server-' + res.status))
            .catch(function () { return res; });
        }
        if (res.ok && cacheable(path)) {
          res.clone().text().then(function (text) {
            store.cachePut({ url: fullUrl, body: text, status: res.status, savedAt: new Date().toISOString() });
          }).catch(function () {});
        }
        return res;
      }).catch(cachedFallback);
    }

    if (blocked && offlineNow) {
      return Promise.resolve(jsonResponse(503, {
        success: false, offline_blocked: true,
        message: blocked + ' يحتاج اتصالًا ولا يعمل دون اتصال. انتظر عودة الاتصال ثم حاول مجددًا.'
      }));
    }
    if (rule && bodyText !== null || rule && a.body == null) {
      if (offlineNow) return enqueue(a.method, fullUrl, path, bodyText, authHeaders(a.headers), rule);
      /* مفتاح عدم تكرار يُرسل من المحاولة الأولى: إن انقطع الاتصال بعد
         تنفيذ الخادم، إعادة المزامنة ترجع نفس النتيجة دون قيد مكرر. */
      var key = 'offline-' + uid();
      var headers2 = authHeaders(a.headers);
      headers2['X-Offline-Idempotency-Key'] = key;
      if (bodyText && !Object.keys(headers2).some(function (k) { return k.toLowerCase() === 'content-type'; })) {
        headers2['Content-Type'] = 'application/json';
      }
      return nativeFetch(fullUrl, { method: a.method, headers: headers2, body: bodyText, credentials: 'same-origin' })
        .then(function (res) {
          if (res.status >= 500) {
            return enqueueWithKey(a, fullUrl, path, bodyText, headers2, rule, key);
          }
          return res;
        })
        .catch(function () {
          return enqueueWithKey(a, fullUrl, path, bodyText, headers2, rule, key);
        });
    }
    return nativeFetch(input, init).catch(function (err) {
      if (blocked) {
        return jsonResponse(503, {
          success: false, offline_blocked: true,
          message: blocked + ' يحتاج اتصالًا ولا يعمل دون اتصال. انتظر عودة الاتصال ثم حاول مجددًا.'
        });
      }
      throw err;
    });
  };
  function enqueueWithKey(a, fullUrl, path, bodyText, headers, rule, key) {
    var payload = null;
    try { payload = bodyText ? JSON.parse(bodyText) : null; } catch (e) {}
    if (rule.close && payload && payload.payments && Number(payload.payments.tabby) > 0) {
      return jsonResponse(503, {
        success: false, offline_blocked: true,
        message: 'تابي يحتاج اتصالًا ولا يعمل دون اتصال. أزل جزء تابي أو انتظر عودة الاتصال قبل التقفيل.'
      });
    }
    var op = {
      id: uid(), idempotencyKey: key, tempRef: tempRef(),
      method: a.method, url: fullUrl, path: path, body: bodyText || null, payload: payload,
      headers: headers, label: rule.label, status: 'pending', error: null,
      createdAt: new Date().toISOString(), attempts: 1
    };
    return store.queuePut(op).then(function () {
      emit();
      showBanner(op.label + ' حُفظت أوفلاين برقم مؤقت ' + op.tempRef + ' — بانتظار المزامنة');
      return jsonResponse(202, syntheticFor(op, rule));
    });
  }

  /* ---------- المزامنة ---------- */
  function syncNow(retryFailed) {
    if (syncing) return Promise.resolve({ busy: true });
    if (navigator.onLine === false) return emit().then(function (d) { return { offline: true, pending: d.pending }; });
    syncing = true;
    return emit().then(function () { return store.queueAll(); }).then(function (q) {
      var ops = q.filter(function (x) { return x.status === 'pending' || (retryFailed && x.status === 'failed'); })
        .sort(function (x, y) { return String(x.createdAt).localeCompare(String(y.createdAt)); });
      var done = 0, failed = 0;
      function next(i) {
        if (i >= ops.length) return Promise.resolve();
        var op = ops[i];
        var headers = authHeaders(op.headers || {});
        headers['X-Offline-Idempotency-Key'] = op.idempotencyKey;
        if (op.body && !Object.keys(headers).some(function (k) { return k.toLowerCase() === 'content-type'; })) {
          headers['Content-Type'] = 'application/json';
        }
        return nativeFetch(op.url, { method: op.method, headers: headers, body: op.body, credentials: 'same-origin' })
          .then(function (res) {
            return res.text().then(function (text) {
              var data = null;
              try { data = JSON.parse(text); } catch (e) {}
              if (res.ok) {
                done++;
                var map = lsGet('atenzaOfflineIdMap', {});
                map[op.tempRef] = (data && (data.invoice_number || data.id)) || null;
                lsSet('atenzaOfflineIdMap', map);
                return store.queueDelete(op.id).then(function () { return next(i + 1); });
              }
              if (res.status >= 500) throw new Error('server-' + res.status);
              failed++;
              op.status = 'failed';
              op.error = (data && (data.message || data.error)) || ('رفض الخادم العملية (' + res.status + ')');
              op.attempts = (op.attempts || 0) + 1;
              return store.queuePut(op).then(function () { return next(i + 1); });
            });
          })
          .catch(function () {
            /* انقطاع أثناء المزامنة: تبقى المعلقة كما هي دون تكرار */
            return Promise.resolve();
          });
      }
      return next(0).then(function () {
        syncing = false;
        if (done > 0) {
          lastSyncAt = new Date().toISOString();
          lsSet('atenzaOfflineLastSync', lastSyncAt);
          showBanner(failed
            ? 'تمت مزامنة ' + done + ' عملية، وفشلت ' + failed + ' تحتاج تدخلًا من مؤشر الاتصال'
            : 'تمت المزامنة: ' + done + ' عملية أوفلاين وصلت للخادم');
          try { window.dispatchEvent(new CustomEvent('atenza:offline-synced', { detail: { done: done, failed: failed } })); } catch (e) {}
        } else if (failed > 0) {
          showBanner('فشلت مزامنة ' + failed + ' عملية وتحتاج تدخلًا من مؤشر الاتصال', true);
        }
        return emit().then(function (d) { return { done: done, failed: failed, pending: d.pending }; });
      });
    }).catch(function () {
      syncing = false;
      return emit();
    });
  }

  /* ---------- لوحة العمليات المعلقة ---------- */
  function openPanel() {
    store.queueAll().then(function (q) {
      var old = document.getElementById('atenzaOfflinePanel');
      if (old) old.remove();
      var wrap = document.createElement('div');
      wrap.id = 'atenzaOfflinePanel';
      wrap.className = 'no-print';
      wrap.style.cssText = 'position:fixed;inset:0;z-index:1300;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center;padding:12px';
      var rows = q.length ? q.slice().sort(function (x, y) { return String(x.createdAt).localeCompare(String(y.createdAt)); })
        .map(function (op) {
          return '<div style="border:1px solid #e5e7eb;border-radius:12px;padding:10px 12px;margin-bottom:8px">' +
            '<div style="font-weight:800">' + op.label + ' — ' + op.tempRef + '</div>' +
            '<div style="font-size:12.5px;color:#475569">' + fmtTime(op.createdAt) + ' — ' +
            (op.status === 'failed' ? 'فشلت وتحتاج تدخلًا' : 'بانتظار المزامنة') + '</div>' +
            (op.error ? '<div style="font-size:12.5px;color:#b91c1c;margin-top:4px">' + String(op.error).replace(/</g, '&lt;') + '</div>' : '') +
            (op.status === 'failed'
              ? '<button type="button" data-del="' + op.id + '" style="margin-top:8px;min-height:44px;padding:6px 14px;border-radius:10px;border:1px solid #fecaca;background:#fef2f2;color:#b91c1c;font-weight:800;cursor:pointer">حذف العملية الفاشلة</button>'
              : '') +
            '</div>';
        }).join('')
        : '<p style="margin:0;color:#475569">لا عمليات أوفلاين معلقة. كل شيء متزامن.</p>';
      wrap.innerHTML =
        '<div role="dialog" aria-label="عمليات الأوفلاين" style="background:#fff;color:#111827;border-radius:16px;max-width:560px;width:100%;max-height:85vh;overflow:auto;padding:16px">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px">' +
        '<strong style="font-size:16px">عمليات الأوفلاين والمزامنة</strong>' +
        '<button type="button" data-close aria-label="إغلاق" style="width:44px;height:44px;border:0;border-radius:10px;background:#f1f5f9;cursor:pointer">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
        rows +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">' +
        '<button type="button" data-sync style="min-height:44px;padding:8px 16px;border:0;border-radius:10px;background:#2563eb;color:#fff;font-weight:800;cursor:pointer">مزامنة الآن</button>' +
        '<button type="button" data-retry style="min-height:44px;padding:8px 16px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;font-weight:800;cursor:pointer">إعادة محاولة الفاشلة</button>' +
        '</div>' +
        '<p style="font-size:12.5px;color:#475569;margin:12px 0 0">التقفيل أوفلاين عملية معلقة برقم مؤقت، ولا يصبح فاتورة نهائية إلا بعد المزامنة وصدور الرقم الرسمي. تابي وZATCA وواتساب والذكاء تحتاج اتصالًا.</p>' +
        '</div>';
      document.body.appendChild(wrap);
      wrap.addEventListener('click', function (e) {
        if (e.target === wrap || e.target.closest('[data-close]')) wrap.remove();
        var del = e.target.closest('[data-del]');
        if (del) store.queueDelete(del.getAttribute('data-del')).then(function () { emit(); openPanel(); });
        if (e.target.closest('[data-sync]')) syncNow(false).then(function () { openPanel(); });
        if (e.target.closest('[data-retry]')) syncNow(true).then(function () { openPanel(); });
      });
    });
  }

  /* ---------- إقلاع ---------- */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then(function (reg) {
      if (reg && reg.update) reg.update().catch(function () {});
    }).catch(function () {});
  }
  window.AtenzaOffline = {
    syncNow: syncNow,
    openPanel: openPanel,
    status: emit,
    queue: function () { return store.queueAll(); }
  };
  window.__atenzaSync = function () { return syncNow(false); };
  window.addEventListener('online', function () { setTimeout(function () { syncNow(false); }, 600); });
  window.addEventListener('atenza:connection-restored', function () { setTimeout(function () { syncNow(false); }, 600); });
  setInterval(function () {
    store.queueAll().then(function (q) {
      if (q.some(function (x) { return x.status === 'pending'; })) syncNow(false);
    });
  }, 30000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { emit(); syncNow(false); });
  else { emit(); syncNow(false); }
})();
