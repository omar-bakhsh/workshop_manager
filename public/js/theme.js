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

/* شريط تنقل علوي موحد للصفحات الفرعية: رجوع في البداية، عنوان، رئيسية وجرس في النهاية.
   الصفحات ذات هيدر خاص (مدير/استقبال/موظف/كرت) والعامة والمطبوعة مستثناة حتى لا يتكرر التنقل. */
(function () {
  var EXCLUDE = ['admin.html','reception.html','employee.html','inspector.html','job_order.html',
    'login.html','setup.html','index.html','demo.html','toast_demo.html','track.html',
    'my_invoices.html','invoice_sign.html','receipt_voucher.html','credit_note.html','sticker.html'];
  var page = (location.pathname.split('/').pop() || '').toLowerCase();
  if (EXCLUDE.indexOf(page) !== -1) return;
  function user() { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch (e) { return {}; } }
  function homeUrl() {
    var u = user();
    if (u.role === 'admin') return 'admin.html';
    if (u.role === 'reception') return 'reception.html';
    return 'employee.html';
  }
  function mount() {
    if (!document.body || document.querySelector('.uni-nav')) return;
    var u = user();
    if (!u.role && !u.employee_id && !u.id) return;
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
