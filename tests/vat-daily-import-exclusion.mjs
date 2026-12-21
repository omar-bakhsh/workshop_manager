// قرار عمر 2026-12-21: استيراد الكرت اليومي يستبعد مقصودًا من تقرير VAT
// دون أرشفة تاريخية. بيانات وهمية، SQLite معزولة في مجلد مؤقت.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vat-import-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
}
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules غير موجودة: ' + nm); process.exit(2); }
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');

const PORT = 18141;
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, PORT: String(PORT) };
delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
const server = spawn(process.execPath, ['server.js'], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', d => { log += d; });
server.stderr.on('data', d => { log += d; });

let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} :: ${detail}`); }
}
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
const today = new Date().toISOString().slice(0, 10);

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
  token = (r.data && (r.data.token || (r.data.user && r.data.user.token))) || '';
  check('login', !!token, JSON.stringify(r.data).slice(0, 200));

  r = await req('POST', '/api/employees', { name: 'فني وهمي', username: 'fake_tech2', password: 'FakePass123', specialty: 'mechanic', role: 'technician' });
  const techId = r.data && r.data.id;
  check('employee', !!techId, JSON.stringify(r.data));

  // فاتورة عادية مقفلة من كرت عمل: خاضع 1000، VAT 150، إجمالي 1150
  r = await req('POST', '/api/inspections', {
    inspector_id: techId, customer_name: 'عميل عادي وهمي', customer_phone: '0500000000',
    car_type: 'سيارة وهمية', plate_number: 'TEST1',
    items: [{ category: 'ميكانيكا', service_description: 'خدمة وهمية', quantity: 1, price: 1000, total: 1000, item_type: 'labor', work_type: 'mechanic', technician_id: techId }],
    total_amount: 1000, vat_amount: 150, final_amount: 1150, status: 'job_order', car_status: 'in_progress',
  });
  const cardId = r.data && r.data.id;
  check('create job_order', !!cardId, JSON.stringify(r.data));
  r = await req('POST', `/api/inspections/${cardId}/close-invoice`, { received_amount: 1150, payments: { cash: 1150 }, idempotency_key: 'vat-close-1' });
  check('close normal invoice', r.status === 200, JSON.stringify(r.data).slice(0, 300));

  // فاتورة مستوردة من كرت يومي بنفس المبلغ: يجب ألا تدخل تقرير VAT
  r = await req('POST', '/api/reports/daily-card/import', {
    date: today,
    rows: [{ invoice_number: 'IMP-FAKE-1', customer_name: 'عميل مستورد وهمي', car_type: 'سيارة وهمية', mech: 1000, cash: 1150, grand_total: 1150 }],
    expenses: [],
  });
  check('daily import imported 1', r.status === 200 && Number(r.data.imported) === 1, JSON.stringify(r.data));
  check('import response declares VAT exclusion', r.data.vat_excluded_daily_card_import === true
    && String(r.data.vat_note || '').includes('يستبعد'), JSON.stringify(r.data));

  r = await req('GET', `/api/reports/vat?from=${today}&to=${today}`);
  check('reports/vat counts archived only 150', Number(r.data.net_vat_due) === 150 && Number(r.data.documents) === 1, JSON.stringify(r.data));
  check('reports/vat declares exclusion', r.data.vat_excluded_daily_card_import === true
    && String(r.data.vat_note || '').includes('استيراد الكرت اليومي'), JSON.stringify(r.data));

  r = await req('GET', `/api/reports/comprehensive?type=vat_tax_report&start_date=${today}&end_date=${today}`);
  const s = (r.data && r.data.summary) || {};
  const rows = (r.data && r.data.data) || [];
  check('vat_tax_report counts archived only', Number(s.total_vat) === 150 && rows.length === 1
    && !rows.some(x => String(x.invoice_no).includes('IMP-FAKE')), JSON.stringify({ s, rows }).slice(0, 400));
  check('vat_tax_report summary declares exclusion', s.vat_excluded_daily_card_import === true
    && String(s.vat_note || '').includes('استيراد الكرت اليومي'), JSON.stringify(s));

  const reportsHtml = fs.readFileSync(path.join(repo, 'reports.html'), 'utf8');
  check('reports UI documents exclusion', reportsHtml.includes('استيراد الكرت اليومي يستبعد مقصودًا من تقرير VAT'));
  const serverJs = fs.readFileSync(path.join(repo, 'server.js'), 'utf8');
  check('code documents decision', serverJs.includes('قرار عمر') && serverJs.includes('daily_card_import')
    && serverJs.includes('دون أرشفة تاريخية'));
} catch (e) {
  fail++; console.log('FAIL harness :: ' + (e.stack || e));
} finally {
  server.kill('SIGTERM');
  console.log(`RESULT pass=${pass} fail=${fail} tmp=${tmp}`);
  if (fail) console.log('--- server log tail ---\n' + log.slice(-3000));
  process.exit(fail ? 1 : 0);
}
