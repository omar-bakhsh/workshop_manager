/* وضع ليلي موحد: مفتاح واحد darkMode مع قراءة المفاتيح القديمة ومزامنتها */
(function () {
  function isDarkStored() {
    try {
      return localStorage.getItem('darkMode') === 'true'
        || localStorage.getItem('adminDarkMode') === 'true'
        || localStorage.getItem('dark_mode') === '1'
        || localStorage.getItem('theme') === 'dark';
    } catch (e) { return false; }
  }
  function sync(dark) {
    try {
      localStorage.setItem('darkMode', dark ? 'true' : 'false');
      localStorage.setItem('adminDarkMode', dark ? 'true' : 'false');
      localStorage.setItem('dark_mode', dark ? '1' : '0');
      localStorage.setItem('theme', dark ? 'dark' : 'light');
    } catch (e) {}
  }
  function apply() {
    if (!document.body) return;
    if (isDarkStored()) document.body.classList.add('dark-mode');
    new MutationObserver(function () {
      sync(document.body.classList.contains('dark-mode'));
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  if (document.body) apply();
  else document.addEventListener('DOMContentLoaded', apply);
})();

/* شريط تنقل علوي موحد للصفحات الداخلية: رجوع في البداية، عنوان، رئيسية وجرس في النهاية.
   المستثنى فقط صفحات البداية نفسها (مدير/استقبال/موظف) والعامة للعميل، حتى لا تبقى
   صفحة داخلية بلا رجوع: الكرت وأمر العمل ومعاينة الفاتورة والمطبوعات الداخلية مشمولة،
   وزر رجوعها الحالي ينتقل للشريط دون تكرار والشريط لا يظهر في الطباعة. */
(function () {
  var EXCLUDE = ['admin.html','reception.html','employee.html',
    'login.html','setup.html','index.html','demo.html','toast_demo.html','track.html',
    'my_invoices.html'];
  var page = (location.pathname.split('/').pop() || '').toLowerCase();
  if (EXCLUDE.indexOf(page) !== -1) return;
  function user() { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch (e) { return {}; } }
  function homeUrl() {
    var u = user();
    if (u.role === 'admin') return 'admin.html';
    if (u.role === 'reception') return 'reception.html';
    if (u.role || u.employee_id || u.id) return 'employee.html';
    return 'login.html';
  }
  function mount() {
    if (!document.body || document.querySelector('.uni-nav')) return;
    var u = user();
    /* معاينة الفاتورة رابط توقيع للعميل أيضًا: الشريط للموظف المسجل فقط */
    if (page === 'invoice_sign.html' && !u.role && !u.employee_id && !u.id) return;
    var nav = document.createElement('nav');
    nav.className = 'uni-nav no-print';
    nav.setAttribute('aria-label', 'التنقل');
    /* زر الرجوع الحالي ينتقل للشريط بنفس وظيفته، وإلا يُنشأ واحد */
    var back = null;
    var cands = document.querySelectorAll('a, button');
    for (var i = 0; i < cands.length; i++) {
      var t = (cands[i].textContent || '').trim();
      if (/^(رجوع|عودة|الرجوع)/.test(t) && !cands[i].closest('.modal, [class*="modal"]')) { back = cands[i]; break; }
    }
    if (back) { back.classList.add('uni-nav-btn'); nav.appendChild(back); }
    else {
      back = document.createElement('button');
      back.type = 'button'; back.className = 'uni-nav-btn';
      back.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>رجوع';
      back.onclick = function () {
        if (document.referrer && new URL(document.referrer).origin === location.origin && history.length > 1) history.back();
        else location.href = homeUrl();
      };
      nav.appendChild(back);
    }
    var title = document.createElement('div');
    title.className = 'uni-nav-title';
    title.textContent = (document.title || '').split(/[-|–]/)[0].trim();
    nav.appendChild(title);
    var bell = document.getElementById('notifBellBtn');
    if (bell) nav.appendChild(bell);
    var home = document.createElement('a');
    home.className = 'uni-nav-home'; home.href = homeUrl();
    home.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg><span>الرئيسية</span>';
    nav.appendChild(home);
    document.body.insertBefore(nav, document.body.firstChild);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();

/* مؤشر اتصال أعلى الصفحة: أحمر أوفلاين عند انقطاع الاتصال أو تعذر الوصول
   للخادم، وأخضر متصل عند عودته مع إشارة مزامنة. يسكن شريط التنقل الموحد
   في الصفحات الداخلية، وشريطًا نحيفًا أعلى صفحات الأدوار، دون حجب المحتوى.
   الضغط عليه يعيد فحص الاتصال فورًا، وعند عودة الاتصال يُطلق حدث مزامنة
   تستمع له الصفحات لتحديث بياناتها دون إعادة تحميل تفقد إدخالًا جاريًا. */
(function () {
  var EXCLUDE = ['login.html','setup.html','index.html','demo.html','toast_demo.html',
    'track.html','my_invoices.html','marketing.html'];
  var page = (location.pathname.split('/').pop() || '').toLowerCase();
  if (EXCLUDE.indexOf(page) !== -1) return;
  var state = 'checking'; /* checking | online | offline | syncing */
  var btn = null, label = null, timer = null, checking = false;
  var queuePending = 0, queueFailed = 0, queueSyncing = false, syncedFlash = false;

  function render() {
    if (!btn) return;
    var visual = queueFailed > 0 ? 'offline'
      : (queueSyncing || state === 'syncing') ? 'syncing' : state;
    btn.className = 'conn-indicator no-print conn-' + visual;
    label.textContent = queueFailed > 0 ? 'فشلت مزامنة ' + queueFailed + ' — اضغط للتدخل'
      : queueSyncing || state === 'syncing' ? 'جارٍ المزامنة'
      : state === 'offline' && queuePending > 0 ? 'أوفلاين — ' + queuePending + ' بانتظار المزامنة'
      : state === 'offline' ? 'أوفلاين'
      : queuePending > 0 ? queuePending + ' بانتظار المزامنة'
      : syncedFlash ? 'تمت المزامنة'
      : state === 'online' ? 'متصل' : 'فحص الاتصال';
    btn.setAttribute('aria-label', 'حالة الاتصال: ' + label.textContent +
      (queuePending || queueFailed ? ' — اضغط لعرض عمليات الأوفلاين' : ' — اضغط لإعادة الفحص'));
  }
  window.addEventListener('atenza:offline-queue', function (e) {
    var d = e.detail || {};
    queuePending = d.pending || 0;
    queueFailed = d.failed || 0;
    queueSyncing = !!d.syncing;
    render();
  });
  window.addEventListener('atenza:offline-synced', function () {
    syncedFlash = true;
    render();
    setTimeout(function () { syncedFlash = false; render(); }, 6000);
  });
  function setState(next) {
    var wasOffline = state === 'offline';
    state = next;
    render();
    if (next === 'online' && wasOffline) {
      state = 'syncing'; render();
      try { window.dispatchEvent(new CustomEvent('atenza:connection-restored')); } catch (e) {}
      if (typeof window.__atenzaSync === 'function') {
        try { window.__atenzaSync(); } catch (e) {}
      }
      setTimeout(function () { if (state === 'syncing') { state = 'online'; render(); } }, 1400);
    }
  }
  function ping() {
    if (checking) return;
    if (navigator.onLine === false) { setState('offline'); return; }
    checking = true;
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var kill = ctrl ? setTimeout(function () { ctrl.abort(); }, 5000) : null;
    fetch('/api/health', { cache: 'no-store', credentials: 'same-origin',
      signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { setState(r.ok ? 'online' : 'offline'); })
      .catch(function () { setState('offline'); })
      .then(function () { checking = false; if (kill) clearTimeout(kill); });
  }
  function mount() {
    if (!document.body || document.querySelector('.conn-indicator')) return;
    var u = {};
    try { u = JSON.parse(localStorage.getItem('user') || '{}'); } catch (e) {}
    if (page === 'invoice_sign.html' && !u.role && !u.employee_id && !u.id) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.innerHTML = '<span class="conn-dot" aria-hidden="true"></span><span class="conn-label"></span>';
    label = btn.querySelector('.conn-label');
    btn.onclick = function () {
      if ((queuePending > 0 || queueFailed > 0) && window.AtenzaOffline) {
        window.AtenzaOffline.openPanel();
      } else ping();
    };
    var nav = document.querySelector('.uni-nav');
    if (nav) {
      var home = nav.querySelector('.uni-nav-home');
      if (home) nav.insertBefore(btn, home); else nav.appendChild(btn);
    } else {
      var bar = document.createElement('div');
      bar.className = 'conn-bar no-print';
      bar.appendChild(btn);
      document.body.insertBefore(bar, document.body.firstChild);
    }
    render();
    ping();
    timer = setInterval(ping, 15000);
    window.addEventListener('online', ping);
    window.addEventListener('offline', function () { setState('offline'); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) ping();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();

/* شبكة أمان إغلاق النوافذ: أي نافذة داخلية ظاهرة بلا زر إغلاق أو إلغاء
   يضاف لها زر إغلاق واضح في أعلاها، وزر Escape يغلق النافذة الظاهرة. */
(function () {
  var SEL = '.modal, .modal-overlay, .cb-modal, .overlay, [id$="Modal"], [id$="modal"], dialog';
  function visible(el) {
    if (!el || el.classList.contains('uni-nav')) return false;
    var cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
  }
  function closeControl(el) {
    var btns = el.querySelectorAll('button, a');
    for (var i = 0; i < btns.length; i++) {
      var t = (btns[i].textContent || '').trim();
      var label = (btns[i].getAttribute('aria-label') || '') + ' ' + (btns[i].className || '');
      if (/^(×|✕|✖)$/.test(t) || /(إغلاق|إلغاء)/.test(t) || /(close|cancel)/i.test(label)) return btns[i];
    }
    return null;
  }
  function hide(el) {
    el.classList.remove('show', 'open', 'active');
    el.style.display = 'none';
    if (el.tagName === 'DIALOG' && el.open) el.close();
    document.body.style.overflow = '';
  }
  function ensureModalClose() {
    if (!document.body) return;
    var nodes = document.querySelectorAll(SEL);
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!visible(el) || el.querySelector(':scope .uni-modal-close') || closeControl(el)) continue;
      /* الحاوية الداخلية وحدها لا تحتاج زرًا إذا كان غلافها الخارجي مغطى */
      if (el.parentElement && el.parentElement.closest && el.parentElement.closest(SEL)) continue;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'uni-modal-close no-print';
      btn.setAttribute('aria-label', 'إغلاق');
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      btn.onclick = (function (target) { return function () { hide(target); }; })(el);
      var card = el.firstElementChild;
      if (card && getComputedStyle(card).position === 'static') card.style.position = 'relative';
      (card || el).appendChild(btn);
    }
  }
  function start() {
    ensureModalClose();
    new MutationObserver(function () { ensureModalClose(); })
      .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var nodes = document.querySelectorAll(SEL);
      for (var i = nodes.length - 1; i >= 0; i--) {
        if (!visible(nodes[i])) continue;
        var ctl = closeControl(nodes[i]);
        if (ctl && !ctl.classList.contains('uni-modal-close')) ctl.click();
        else hide(nodes[i]);
        break;
      }
    });
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
