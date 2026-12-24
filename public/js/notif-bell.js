/* جرس إشعارات داخل التطبيق: لا يعتمد على Push الجوال */
(function () {
  if (window.__notifBellLoaded) return;
  window.__notifBellLoaded = true;
  var token = function () { return localStorage.getItem('auth_token') || localStorage.getItem('token') || ''; };
  if (!token()) return;
  var escHtml = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var headers = function () { return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token() }; };
  var style = document.createElement('style');
  style.textContent = [
    '#notifBellBtn{position:fixed;top:12px;inset-inline-end:12px;z-index:9998;width:44px;height:44px;min-height:44px!important;padding:0;border-radius:50%;border:1px solid #d5dde3;background:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 10px rgba(0,0,0,.12)}',
    '#notifBellBtn svg{width:22px;height:22px;fill:#334155}',
    '#notifBellBadge{position:absolute;top:-4px;inset-inline-end:-4px;min-width:20px;height:20px;border-radius:10px;background:#dc2626;color:#fff;font-size:12px;font-weight:800;display:none;align-items:center;justify-content:center;padding:0 5px}',
    '#notifBellPanel{position:fixed;top:64px;inset-inline-end:12px;z-index:9999;width:min(380px,calc(100vw - 24px));max-height:70vh;overflow:auto;background:#fff;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.18);display:none;direction:rtl;font-family:inherit}',
    '#notifBellPanel.open{display:block}',
    '.nb-head{display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-bottom:1px solid #eef2f7;font-weight:800}',
    '.nb-head button{border:0;background:none;color:#0f766e;cursor:pointer;font-weight:700;font-size:13px}',
    '.nb-item{padding:11px 14px;border-bottom:1px solid #f1f5f9;cursor:pointer;min-height:44px;box-sizing:border-box}',
    '.nb-item:focus-visible{outline:2px solid #0f766e;outline-offset:-2px}',
    '.nb-item.unread{background:#f0fdfa}',
    '.nb-open{float:left;color:#0f766e;font-size:12px;font-weight:800}',
    '.nb-title{font-weight:800;font-size:13px}',
    '.nb-msg{font-size:12.5px;color:#475569;margin-top:2px;line-height:1.6}',
    '.nb-time{font-size:11.5px;color:#94a3b8;margin-top:4px;direction:ltr;text-align:right}',
    '.nb-empty{padding:22px;text-align:center;color:#94a3b8;font-size:13px}',
    'body.dark-mode #notifBellBtn,body.dark-mode #notifBellPanel{background:#1e293b;border-color:#334155;color:#e2e8f0}',
    'body.dark-mode #notifBellBtn svg{fill:#e2e8f0}body.dark-mode .nb-msg{color:#cbd5e1}'
  ].join('');
  document.head.appendChild(style);
  var btn = document.createElement('button');
  btn.id = 'notifBellBtn'; btn.type = 'button'; btn.title = 'الإشعارات'; btn.setAttribute('aria-label', 'الإشعارات');
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5S10.5 3.17 10.5 4v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></svg><span id="notifBellBadge">0</span>';
  var panel = document.createElement('div');
  panel.id = 'notifBellPanel';
  panel.innerHTML = '<div class="nb-head"><span>الإشعارات</span><button type="button" id="notifBellReadAll">تأشير الكل مقروء</button></div><div id="notifBellList"><div class="nb-empty">جارٍ التحميل…</div></div>';
  function mount() {
    var host = document.querySelector('.topbar-actions');
    if (host) { btn.classList.add('icon-btn'); btn.style.position='relative'; btn.style.top='auto'; btn.style.insetInlineEnd='auto'; btn.style.width='36px'; btn.style.height='36px'; btn.style.minHeight='36px'; btn.style.borderRadius='10px'; host.insertBefore(btn, host.children[2] || null); }
    else document.body.appendChild(btn);
    document.body.appendChild(panel);
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
  var relTime = function (d) {
    var t = new Date(String(d).replace(' ', 'T') + (String(d).endsWith('Z') ? '' : 'Z'));
    if (isNaN(t)) return escHtml(d);
    var mins = Math.max(0, Math.round((Date.now() - t.getTime()) / 60000));
    var rel = mins < 1 ? 'الآن' : mins < 60 ? 'قبل ' + mins + ' دقيقة' : mins < 1440 ? 'قبل ' + Math.round(mins / 60) + ' ساعة' : 'قبل ' + Math.round(mins / 1440) + ' يوم';
    return rel + ' · ' + t.toLocaleString('en-GB');
  };
  /* وجهة كل إشعار حسب نوعه، حتى يصل الضغط لصفحته المناسبة */
  var destFor = function (n) {
    var t = String(n.title || '') + ' ' + String(n.message || '');
    var admin = n.recipient_type === 'admin';
    var delegateReceipt = t.match(/#delegate-receipt-(\d+)/);
    var delegateExpense = t.match(/#delegate-expense-(\d+)/);
    if (/مصروف مندوب آخر/.test(t) && delegateExpense) return 'delegate_parts.html#delegate-expense-' + delegateExpense[1];
    if (/مراجعة فاتورة مسجلة باسم كرت من المندوب/.test(t) && delegateReceipt) return 'delegate_parts.html#delegate-receipt-' + delegateReceipt[1];
    if (/صورة مندوب|فاتورة مورد|عرض سعر/.test(t)) return 'inventory.html#requests';
    if (/اقتراح/.test(t)) return 'suggestions.html';
    if (/أداة|استعارة|استعار/.test(t)) return 'tool_loans.html';
    if (/معلومات|هوية|هويات|تأمين/.test(t)) return admin ? 'employee_info.html' : 'my_info.html';
    if (/أمر عمل|إسناد|سيارة جاهزة|تسعيرة|اكتمال بنود|كرت عمل/.test(t)) return 'job_orders_list.html';
    if (/حضور|بصمة|انصراف|تأخير/.test(t) && !/أداة/.test(t)) return 'attendance_calendar.html';
    if (/دخل|راتب|هدف|حافز|سحبيات|اعتماد/.test(t)) return admin ? 'admin.html' : 'employee.html#tabFinance';
    if (/إجازة|سحب|مستند/.test(t)) return admin ? 'admin.html' : 'employee.html#tabRequests';
    if (/محادثة|رسالة/.test(t)) return admin ? 'admin.html' : 'employee.html#tabChat';
    return '';
  };
  var goDest = function (dest) {
    if (!dest) return;
    var parts = dest.split('#'), page = parts[0], hash = parts[1] || '';
    var here = location.pathname.split('/').pop() || 'index.html';
    if (page === here && hash && typeof window.switchTab === 'function') {
      panel.classList.remove('open');
      window.switchTab(hash);
      history.replaceState(null, '', '#' + hash);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    location.href = dest;
  };
  var lastUnread = -1;
  async function load() {
    try {
      var r = await fetch('/api/sys_notifications?mine=1', { headers: headers() });
      if (!r.ok) return;
      var notifs = await r.json();
      if (!Array.isArray(notifs)) return;
      var unread = notifs.filter(function (n) { return !n.is_read; }).length;
      var badge = document.getElementById('notifBellBadge');
      if (badge) { badge.textContent = unread > 99 ? '99+' : unread; badge.style.display = unread ? 'flex' : 'none'; }
      if (lastUnread >= 0 && unread > lastUnread && navigator.vibrate) navigator.vibrate(120);
      lastUnread = unread;
      var list = document.getElementById('notifBellList');
      if (!list) return;
      list.innerHTML = notifs.length ? notifs.map(function (n) {
        var dest = destFor(n);
        return '<div class="nb-item' + (n.is_read ? '' : ' unread') + '" data-id="' + n.id + '" data-dest="' + escHtml(dest) + '"' + (dest ? ' role="button" tabindex="0" aria-label="فتح: ' + escHtml(n.title) + '"' : '') + '>' + (dest ? '<span class="nb-open">فتح ‹</span>' : '') + '<div class="nb-title">' + escHtml(n.title) + '</div><div class="nb-msg">' + escHtml(n.message) + '</div><div class="nb-time">' + relTime(n.created_at) + '</div></div>';
      }).join('') : '<div class="nb-empty">لا توجد إشعارات</div>';
      list.querySelectorAll('.nb-item').forEach(function (el) {
        var open = async function () {
          if (el.classList.contains('unread')) {
            await fetch('/api/sys_notifications/' + el.dataset.id + '/read', { method: 'PUT', headers: headers() }).catch(function () {});
            el.classList.remove('unread');
          }
          if (el.dataset.dest) goDest(el.dataset.dest); else load();
        };
        el.addEventListener('click', open);
        el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      });
    } catch (e) { /* الإشعارات لا تعطل الصفحة */ }
  }
  btn.addEventListener('click', function (e) { e.stopPropagation(); panel.classList.toggle('open'); if (panel.classList.contains('open')) load(); });
  document.addEventListener('click', function (e) { if (!panel.contains(e.target) && e.target !== btn) panel.classList.remove('open'); });
  panel.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'notifBellReadAll') {
      fetch('/api/sys_notifications/read_all', { method: 'PUT', headers: headers(), body: JSON.stringify({ mine: 1 }) }).then(load).catch(function () {});
    }
  });
  load();
  setInterval(load, 15000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
})();
