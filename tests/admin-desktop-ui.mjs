// اختبار الدفعة 3: ترتيب واجهة المدير على الكمبيوتر (فحص ثابت، بلا خادم وبلا بيانات).
// يتحقق من قواعد الشاشة الواسعة والجوال والوضع الليلي وصياغة السكربتات.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8');
const html = read('admin.html');
const css = read('public/css/admin.css');
const js = read('public/js/admin.js');
const theme = read('public/css/theme.css');

let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} :: ${detail}`); }
}
const has = (s, re) => re.test(s);

// كتلة الكمبيوتر الجديدة وحدها (من علامتها حتى نهاية الملف)
const marker = css.indexOf('Admin desktop layout');
const desk = marker >= 0 ? css.slice(marker) : '';
check('desktop block exists >=821px', marker >= 0 && has(desk, /@media\s*\(min-width:\s*821px\)/));

// ارتفاع الصفحة: لا قص أسفل الشاشة بسبب شريطي الاتصال والتنقل فوق 100vh
check('body flex column 100dvh on desktop', has(desk, /body\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*100dvh/));
check('app-layout fills remaining height', has(desk, /\.app-layout\s*\{[^}]*flex:\s*1[^}]*min-height:\s*0/));
check('main-content min-width 0 and no tablet margin', has(desk, /\.main-content\s*\{[^}]*min-width:\s*0/) && has(desk, /margin:\s*0/));

// الهيدر والتنقل: بلا التفاف، روابط لا تنكسر، بحث ينكمش، شريحة المستخدم بقص آمن
check('quicknav nowrap on desktop', has(desk, /#adminQuickNav\s*\{[^}]*flex-wrap:\s*nowrap\s*!important/));
check('quicknav links nowrap 44px radius10', has(desk, /#adminQuickNav a[^{]*\{[^}]*white-space:\s*nowrap[^}]*min-height:\s*44px[^}]*border-radius:\s*10px/));
check('nav search shrinkable', has(desk, /#adminNavSearch\s*\{[^}]*flex:\s*1 1 140px[^}]*min-width:\s*110px/));
check('user chip ellipsis capped', has(desk, /\.admin-user-chip\s*\{[^}]*max-width:\s*190px[^}]*text-overflow:\s*ellipsis/));
check('small desktop nav scrolls, more-menu fixed', has(desk, /@media\s*\(min-width:\s*821px\)\s*and\s*\(max-width:\s*1150px\)/) && has(desk, /#adminMoreNav\s*>\s*div\s*\{[^}]*position:\s*fixed\s*!important/));
check('top-bar nowrap', has(desk, /\.top-bar\s*\{[^}]*flex-wrap:\s*nowrap/));
check('top actions width auto (theme 44px square overridden)', has(desk, /\.top-bar \.action-icon-btn\s*\{[^}]*width:\s*auto[^}]*height:\s*44px/));
check('bell stays 44 square', has(desk, /\.top-bar \.notif-bell-btn\s*\{[^}]*width:\s*44px/));
check('sidebar labels ellipsis, nav 44px', has(desk, /\.nav-item\s*\{[^}]*min-height:\s*44px/) && has(desk, /\.nav-item span:not\(\.nav-icon\)\s*\{[^}]*text-overflow:\s*ellipsis/));

// البطاقات: أعمدة متناسقة ومسافات موحدة وسقف لعرض المحتوى
check('content width capped via padding', has(desk, /\.content-container\s*\{[^}]*1520px/));
check('stats 5 cols wide', has(desk, /@media\s*\(min-width:\s*1280px\)[\s\S]*?\.stats-grid:not\(#pendingContainer\)\s*\{[^}]*repeat\(5,/));
check('ops 6 cols wide', has(desk, /@media\s*\(min-width:\s*1280px\)[\s\S]*?#opsDashboard\s*\{[^}]*repeat\(6,[^}]*!important/));
check('stats+ops 3 cols mid desktop', has(desk, /max-width:\s*1279px[\s\S]*?repeat\(3,/));
check('cards unified gap/radius/padding', has(desk, /\.stat-card,\s*#opsDashboard > a\s*\{[^}]*border-radius:\s*16px[^}]*padding:\s*16px/) && has(desk, /gap:\s*14px/));
check('numbers tabular english digits', has(desk, /font-variant-numeric:\s*tabular-nums/) && js.includes("toLocaleString('en-US')"));

// الجداول والأقسام المطوية والأزرار
check('table scrolls inside card only', has(desk, /\.table-container\s*\{[^}]*overflow-x:\s*auto[^}]*max-width:\s*100%/) && has(desk, /\.table-container table\s*\{[^}]*min-width:\s*880px/));
check('section header kept folded w/ icon+chevron', js.includes('section-header') && js.includes('aria-expanded') && js.includes('section-icon--') && js.includes('section-chevron'));
check('buttons unified 44/radius10', has(desk, /\.btn,\s*\.section-filter-pill\s*\{[^}]*min-height:\s*44px[^}]*border-radius:\s*10px/) && has(desk, /\.action-btn-pill\s*\{[^}]*border-radius:\s*10px/));

// الوضع الليلي على الكمبيوتر: لا نص مختفٍ ولا بطاقات بيضاء
for (const [name, re] of [
  ['dark ops cards', /body\.dark-mode #opsDashboard > a\s*\{[^}]*background:\s*#111827\s*!important/],
  ['dark mini-stat value visible', /body\.dark-mode \.mini-stat-val\s*\{[^}]*color:\s*#f8fafc\s*!important/],
  ['dark section filter bar', /body\.dark-mode \.section-filter-nav\s*\{[^}]*background:\s*#111827/],
  ['dark net-remaining cell', /body\.dark-mode \.td-net-remaining\s*\{[^}]*background:[^}]*!important/],
  ['dark section icon', /body\.dark-mode \.section-icon\s*\{[^}]*!important/],
  ['dark pending header', /body\.dark-mode #pendingRequestsSection > div:first-child\s*\{[^}]*!important/],
]) check(name, has(desk, re));

// أزرار عائمة: إغلاق موجود، لا تحجب نافذة، ومساحة سفلية للمحتوى
check('floating chat closable', html.includes('floatingChatClose') && html.includes('hideFloatingChat'));
check('floating hidden while modal open (desktop)', has(desk, /body\.modal-open #floatingChatBtn\s*\{[^}]*display:\s*none/));
check('content bottom clearance', has(desk, /\.content-container\s*\{[^}]*padding:[^}]*96px/));
check('no bottom back/home bar', !/position:\s*fixed[^"]*bottom:[^"]*(رجوع|الرئيسية)/.test(html));

// لا جديد في رئيسية المدير ولا حذف: كل المعرفات الحالية باقية
for (const id of ['adminQuickNav', 'adminSidebar', 'opsDashboard', 'pendingRequestsSection',
  'sectionsContainer', 'sectionFilterNav', 'floatingChatBtn', 'adminChatWidget',
  'totalEmployees', 'totalIncome', 'themeToggleBtn', 'privacyBlurBtn'])
  check(`kept #${id}`, html.includes(`id="${id}"`));

// لا إيموجي في واجهة admin.js (التعليقات مستثناة)
const uiEmoji = js.split('\n').filter(l => !l.trim().startsWith('//'))
  .some(l => [...l].some(c => c.codePointAt(0) >= 0x1F000 || (c.codePointAt(0) >= 0x2600 && c.codePointAt(0) <= 0x27BF)));
check('no emoji in admin UI strings', !uiEmoji);
check('no emoji in admin.html', ![...html].some(c => c.codePointAt(0) >= 0x1F000));

// الجوال لم يُكسر: قواعده الحالية باقية كما هي
check('mobile sidebar/topbar rules kept', has(css, /@media \(max-width: 820px\)[\s\S]*?\.sidebar \{[^}]*position: fixed/));
check('mobile stats 2 cols kept', has(css, /@media \(max-width: 820px\)[\s\S]*?\.stats-grid \{\s*grid-template-columns: repeat\(2, 1fr\)/));
check('mobile table cards kept', has(css, /\.table-container td::before/));
check('mobile ops 2 cols + floating 48 kept', css.includes('#opsDashboard { grid-template-columns: repeat(2, 1fr) !important') && html.includes('#floatingChatBtn{width:48px!important'));
check('desktop block does not target <=820', !/@media\s*\(max-width:\s*(7\d\d|8[01]\d)px\)/.test(desk));
check('theme.css untouched marker', theme.includes('.uni-nav'));

// كسر الكاش لملفي admin.css وadmin.js المعدلين
check('admin.css cache bumped', /admin\.css\?v=(?!6\.2")/.test(html), (html.match(/admin\.css\?v=[^"]+/) || [])[0]);
check('admin.js cache bumped', /admin\.js\?v=(?!20261221backupjson")/.test(html), (html.match(/admin\.js\?v=[^"]+/) || [])[0]);

// صياغة السكربتات: الخارجية والمضمنة في admin.html
for (const f of ['public/js/admin.js', 'public/js/theme.js']) {
  let ok = true; try { new vm.Script(read(f), { filename: f }); } catch (e) { ok = false; }
  check(`syntax ${f}`, ok);
}
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
let inlineOk = inline.length > 0;
for (const code of inline) { try { new vm.Script(code); } catch (e) { inlineOk = false; console.log('inline syntax error:', e.message); } }
check(`syntax inline scripts (${inline.length})`, inlineOk);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
