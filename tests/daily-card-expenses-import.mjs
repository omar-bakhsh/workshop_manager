// استيراد مصاريف الكرت اليومي + حقل تاريخ مصروف الصندوق. بيانات وهمية، SQLite معزولة.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} :: ${detail}`); }
}

// فحوص واجهة: قراءة ورقة المصاريف، معاينتها، إرسالها، وحقل تاريخ الصندوق
const daily = fs.readFileSync(path.join(repo, 'daily_card.html'), 'utf8');
check('ui reads expenses sheet', /مصاريف/.test(daily) && /importExpenses/.test(daily));
check('ui sends expenses not empty', !/expenses:\s*\[\]/.test(daily) && /expenses:\s*importExpenses/.test(daily));
check('ui preview shows expenses', /مصروف مستخرج|بنود المصاريف/.test(daily));
const cash = fs.readFileSync(path.join(repo, 'cash_box.html'), 'utf8');
check('cash form has optional date field', /id="modalEntryDate"/.test(cash) && /type="date"[^>]*id="modalEntryDate"|id="modalEntryDate"[^>]*type="date"/.test(cash));
check('cash form sends entry_date', /entry_date:\s*entryDate/.test(cash));
check('cash form warns closed day', /DAY_CLOSED|اليوم مقفل/.test(cash));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-exp-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
}
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules غير موجودة: ' + nm); process.exit(2); }
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');

const PORT = 18197;
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, PORT: String(PORT) };
delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
const server = spawn(process.execPath, ['server.js'], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', d => { log += d; });
server.stderr.on('data', d => { log += d; });

let token = '';
async function req(method, p, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

const DATE = '2026-12-24';
// بنود ملف عمر نفسه: 13 بندًا إجمالي 3437.50 (كاش 3000 وشبكة 437.50)
const expenses = [
  { date: DATE, category: 'غداء', method: 'card', approved_by: 'جميل', description: 'غداء — جميل', amount: 232 },
  { date: DATE, category: 'بنزين', method: 'card', approved_by: 'عبدالاله', description: 'بنزين سيارة — عبدالاله', amount: 20 },
  { date: DATE, category: 'مصاريف ورشة', method: 'card', approved_by: 'عبدالاله', description: 'ورشة — عبدالاله', amount: 20 },
  { date: DATE, category: 'مصاريف أخرى', method: 'cash', approved_by: 'أبو فارس', description: 'أبو فارس — 800', amount: 800 },
  { date: DATE, category: 'مشروبات', method: 'card', approved_by: 'أبو فارس', description: 'مشروبات — أبو فارس', amount: 33 },
  { date: DATE, category: 'دفعة عامل البوية', method: 'cash', approved_by: 'جميل', description: 'دفعة عامل البوية 200+500 — جميل', amount: 700 },
  { date: DATE, category: 'مستلزمات ورشة', method: 'card', approved_by: 'عبدالاله', description: 'شطرطون — عبدالاله', amount: 15 },
  { date: DATE, category: 'مستلزمات ورشة', method: 'card', approved_by: 'عبدالاله', description: 'فرش دريل — عبدالاله', amount: 10 },
  { date: DATE, category: 'مستلزمات ورشة', method: 'card', approved_by: 'عبدالاله', description: 'سلك كهربا — عبدالاله', amount: 50 },
  { date: DATE, category: 'مستلزمات ورشة', method: 'card', approved_by: 'عبدالاله', description: 'مفتاح مكيف — عبدالاله', amount: 25 },
  { date: DATE, category: 'مستلزمات ورشة', method: 'card', approved_by: 'عبدالاله', description: 'خابور وقفيز — عبدالاله', amount: 10 },
  { date: DATE, category: 'مستلزمات ورشة', method: 'card', approved_by: 'عبدالاله', description: 'سطل موية — عبدالاله', amount: 22.5 },
  { date: DATE, category: 'طباعة تيشرتات', method: 'cash', approved_by: 'أبو فارس', description: 'دفعة طباعة تيشرتات — أبو فارس', amount: 1500 },
];

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  let r = await req('POST', '/api/setup/complete', {
    establishment: { workshop_name: 'ورشة وهمية للاختبار', vat_number: '300000000000003', commercial_register: '1000000000', national_address: 'عنوان وهمي' },
    admin: { password: 'FakePass123' }, lifts: 1, opening: { cash: 0, bank: 0 },
  });
  check('setup', r.status === 200, JSON.stringify(r.data));
  r = await req('POST', '/api/login', { username: 'admin', password: 'FakePass123' });
  token = (r.data && (r.data.token || r.data.access_token)) || '';
  check('login', !!token, JSON.stringify(r.data).slice(0, 200));

  r = await req('POST', '/api/reports/daily-card/import', { date: DATE, rows: [], expenses });
  check('import 13 expenses', r.status === 200 && Number(r.data.expenses_imported) === 13, JSON.stringify(r.data));

  r = await req('GET', `/api/reports/daily-card?date=${DATE}`);
  const et = (r.data && r.data.expense_totals) || {};
  check('daily card expenses total 3437.50', Number(et.total) === 3437.5, JSON.stringify(et));
  check('daily card cash 3000 card 437.50', Number(et.cash) === 3000 && Number(et.card) === 437.5, JSON.stringify(et));
  check('daily card lists 13 expenses', Array.isArray(r.data.expenses) && r.data.expenses.length === 13,
    String(r.data.expenses && r.data.expenses.length));

  // إعادة الاستيراد نفسه: لا تكرار
  r = await req('POST', '/api/reports/daily-card/import', { date: DATE, rows: [], expenses });
  check('reimport adds 0', r.status === 200 && Number(r.data.expenses_imported) === 0, JSON.stringify(r.data));
  check('reimport reports skipped', Number(r.data.expenses_skipped) === 13, JSON.stringify(r.data));
  r = await req('GET', `/api/reports/daily-card?date=${DATE}`);
  check('total unchanged after reimport', Number(r.data.expense_totals.total) === 3437.5
    && r.data.expenses.length === 13, JSON.stringify(r.data.expense_totals));

  // مصروف صندوق بتاريخ سابق اختياري يسجل في تاريخه لا اليوم
  r = await req('POST', '/api/cash-box', {
    entry_type: 'expense', payment_method: 'cash', amount: 45, category: 'مصاريف أخرى',
    description: 'مصروف مؤرخ وهمي', entry_date: '2026-12-20',
  });
  check('cash expense backdated accepted', r.status === 200 && r.data.success, JSON.stringify(r.data));
  r = await req('GET', '/api/reports/daily-card?date=2026-12-20');
  check('backdated expense on its date', Number(r.data.expense_totals.total) === 45, JSON.stringify(r.data.expense_totals));
} catch (e) {
  fail++; console.log('FAIL harness :: ' + (e.stack || e));
} finally {
  server.kill('SIGTERM');
  console.log(`RESULT pass=${pass} fail=${fail} tmp=${tmp}`);
  if (fail) console.log('--- server log tail ---\n' + log.slice(-3000));
  process.exit(fail ? 1 : 0);
}
