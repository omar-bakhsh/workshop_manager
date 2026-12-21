// اختبار الدفعة 1 المحاسبية: بيانات وهمية فقط، قاعدة SQLite معزولة في مجلد مؤقت.
// لا يلمس db.sqlite في المستودع. يحتاج node_modules (NODE_MODULES_DIR أو ./node_modules).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acct-batch1-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
}
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules غير موجودة: ' + nm); process.exit(2); }
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');

const PORT = 18131;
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
async function req(method, p, body, headers = {}) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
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
  token = r.data && r.data.token;
  check('login', !!token, JSON.stringify(r.data).slice(0, 200));

  r = await req('POST', '/api/employees', { name: 'فني وهمي', username: 'fake_tech', password: 'FakePass123', specialty: 'mechanic', role: 'technician' });
  const techId = r.data && r.data.id;
  check('employee', !!techId, JSON.stringify(r.data));

  const mkInspection = async (extra) => req('POST', '/api/inspections', {
    inspector_id: techId, customer_name: 'عميل وهمي', customer_phone: '0500000000',
    car_type: 'سيارة وهمية', car_model: '2099', plate_number: 'TEST1',
    items: [{ category: 'ميكانيكا', service_description: 'خدمة وهمية', quantity: 1, price: 1000, total: 1000, item_type: 'labor', work_type: 'mechanic', technician_id: techId }],
    total_amount: 1000, vat_amount: 150, final_amount: 1150, paid_amount: 0, remaining_amount: 1150,
    status: 'job_order', car_status: 'in_progress', ...extra,
  });

  // 2) invoiced دون إغلاق محاسبي
  r = await mkInspection({ status: 'invoiced' });
  let bypassId = r.data && r.data.id;
  let bypassStatus = null;
  if (bypassId) { const g = await req('GET', `/api/inspections/${bypassId}`); bypassStatus = (g.data && (g.data.status || (g.data.inspection && g.data.inspection.status))); }
  check('create invoiced rejected/not invoiced', r.status >= 400 || bypassStatus !== 'invoiced', `status=${r.status} insp=${bypassStatus}`);

  r = await mkInspection({});
  const cardId = r.data && r.data.id;
  check('create job_order', !!cardId, JSON.stringify(r.data));
  r = await req('PATCH', `/api/inspections/${cardId}/status`, { status: 'invoiced' });
  check('patch to invoiced rejected', r.status >= 400, `status=${r.status} ${JSON.stringify(r.data)}`);
  r = await req('PUT', `/api/inspections/${cardId}`, {
    customer_name: 'عميل وهمي', customer_phone: '0500000000', car_type: 'سيارة وهمية', car_model: '2099', plate_number: 'TEST1',
    items: [{ category: 'ميكانيكا', service_description: 'خدمة وهمية', quantity: 1, price: 1000, total: 1000, item_type: 'labor', work_type: 'mechanic', technician_id: techId }],
    total_amount: 1000, vat_amount: 150, final_amount: 1150, discount_amount: 100, status: 'invoiced',
  });
  check('put to invoiced rejected', r.status >= 400, `status=${r.status} ${JSON.stringify(r.data)}`);
  // إعادة حفظ الكرت بخصم عام 100 دون حالة invoiced (لاختبار VAT دون خصم مزدوج)
  r = await req('PUT', `/api/inspections/${cardId}`, {
    customer_name: 'عميل وهمي', customer_phone: '0500000000', car_type: 'سيارة وهمية', car_model: '2099', plate_number: 'TEST1',
    items: [{ category: 'ميكانيكا', service_description: 'خدمة وهمية', quantity: 1, price: 1000, total: 1000, item_type: 'labor', work_type: 'mechanic', technician_id: techId }],
    total_amount: 1000, vat_amount: 150, final_amount: 1150, discount_amount: 100, status: 'job_order',
  });
  check('put job_order with discount', r.status === 200, JSON.stringify(r.data));

  // تسعيرة كبيرة لا تدخل VAT
  r = await req('POST', '/api/inspections', {
    inspector_id: techId, customer_name: 'عميل تسعيرة وهمي', customer_phone: '0500000001',
    car_type: 'سيارة وهمية', items: [{ category: 'ميكانيكا', service_description: 'تسعيرة وهمية', quantity: 1, price: 10000, total: 10000, item_type: 'labor', work_type: 'mechanic', technician_id: techId }],
    total_amount: 10000, vat_amount: 1500, final_amount: 11500, status: 'quotation',
  });
  check('quotation created', r.status === 201, JSON.stringify(r.data));

  // 1) إغلاق + idempotency: خصم 100 على 1000 => خاضع 900، VAT 135، إجمالي 1035
  const closeBody = { received_amount: 1035, payments: { cash: 1035 }, idempotency_key: 'close-key-1' };
  r = await req('POST', `/api/inspections/${cardId}/close-invoice`, closeBody);
  const invNum = r.data && r.data.invoice_number;
  check('close invoice 1035', r.status === 200 && r.data.final_amount === 1035 && r.data.vat_amount === 135, JSON.stringify(r.data));
  const retry = await req('POST', `/api/inspections/${cardId}/close-invoice`, closeBody);
  check('close retry same key idempotent', retry.status === 200 && retry.data.invoice_number === invNum, `status=${retry.status} ${JSON.stringify(retry.data)}`);
  r = await req('GET', '/api/cash-box');
  const invEntries = (r.data.entries || []).filter(e => Number(e.job_order_id) === Number(cardId) && e.entry_type === 'receipt');
  check('one cash entry after retry', invEntries.length === 1 && Number(invEntries[0].signed_amount) === 1035, JSON.stringify(invEntries.map(e => [e.id, e.signed_amount])));
  const invEntryId = invEntries[0] && invEntries[0].id;

  // إشعار دائن جزئي 450 دون ضريبة => VAT 67.5 إجمالي 517.5
  const g = await req('GET', `/api/inspections/${cardId}`);
  const items = (g.data && (g.data.items || (g.data.inspection && g.data.inspection.items))) || [];
  r = await req('POST', `/api/inspections/${cardId}/credit-notes`, {
    reason: 'مرتجع وهمي للاختبار', items: [{ item_id: items[0] && items[0].id, amount_ex_vat: 450 }], refund: { cash: 517.5 },
  });
  check('credit note 517.5', r.status === 201, `status=${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);

  // 5) VAT من المؤرشف فقط: صافي خاضع 450، VAT 67.5 (لا تسعيرة 10000، لا خصم مزدوج)
  r = await req('GET', `/api/reports/comprehensive?type=vat_tax_report&start_date=${today}&end_date=${today}`);
  const s = (r.data && r.data.summary) || {};
  check('vat_tax_report archived only', Number(s.total_taxable) === 450 && Number(s.total_vat) === 67.5, JSON.stringify(s));
  r = await req('GET', `/api/reports/vat?from=${today}&to=${today}`);
  check('reports/vat net 67.5', Number(r.data.net_vat_due) === 67.5, JSON.stringify(r.data));

  // 6) عكس قيد فاتورة ممنوع، وعكس قيد يدوي مسموح
  r = await req('POST', `/api/cash-box/${invEntryId}/reverse`, { reason: 'محاولة وهمية' });
  check('reverse invoice entry blocked', r.status === 409, `status=${r.status} ${JSON.stringify(r.data)}`);
  r = await req('POST', '/api/cash-box', { entry_type: 'receipt', payment_method: 'cash', amount: 10, description: 'قبض يدوي وهمي' });
  const manualId = r.data && r.data.id;
  r = await req('POST', `/api/cash-box/${manualId}/reverse`, { reason: 'تصحيح وهمي' });
  check('reverse manual entry allowed', r.status === 200, `status=${r.status} ${JSON.stringify(r.data)}`);

  // 3) CRUD/مزامنة عامة: الجداول المحاسبية قراءة فقط
  r = await req('POST', '/api/settings/mobile-api/generate-key', {});
  const apiKey = r.data && r.data.api_key;
  check('mobile key generated', !!apiKey, JSON.stringify(r.data).slice(0, 120));
  const kh = { 'x-api-key': apiKey || '' };
  const savedToken = token; token = '';
  r = await req('PUT', `/api/v1/db/inspections/${cardId}`, { final_amount: 1 }, kh);
  check('crud edit locked invoice blocked', r.status === 403, `status=${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
  r = await req('DELETE', `/api/v1/db/cash_box_entries/${invEntryId}`, undefined, kh);
  check('crud delete cash entry blocked', r.status === 403, `status=${r.status}`);
  r = await req('POST', '/api/v1/db/credit_notes', { inspection_id: cardId, total_amount: 1 }, kh);
  check('crud create credit note blocked', r.status === 403, `status=${r.status}`);
  r = await req('POST', '/api/v1/sync/push', { tables: { cash_box_entries: [{ id: invEntryId, signed_amount: 1 }] } }, kh);
  const syncSummary = r.data && r.data.summary && r.data.summary.cash_box_entries;
  check('sync push cash entries blocked', r.status === 403 || (syncSummary && syncSummary.status !== 'success'), `status=${r.status} ${JSON.stringify(syncSummary)}`);
  r = await req('GET', `/api/v1/db/inspections/${cardId}`, undefined, kh);
  check('crud read invoice allowed', r.status === 200 && Number(r.data.data.final_amount) === 1035, `status=${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
  token = savedToken;

  // 4) تحصيل ذمة: POS آجل 1000 من 1150
  r = await req('POST', '/api/parts', { sku: 'FAKE-1', name: 'قطعة وهمية', purchase_price: 500, sale_price: 1000 });
  const partId = r.data && r.data.part && r.data.part.id;
  check('part created', !!partId, JSON.stringify(r.data).slice(0, 200));
  r = await req('POST', `/api/parts/${partId}/movements`, { type: 'purchase', quantity: 2, unit_cost: 500 });
  check('part stock', r.status === 200 || r.status === 201, `status=${r.status} ${JSON.stringify(r.data).slice(0, 200)}`);
  r = await req('POST', '/api/pos/sales', {
    items: [{ part_id: partId, quantity: 1 }], received_amount: 150, payments: { cash: 150 },
    credit_reason: 'آجل وهمي للاختبار', customer_name: 'عميل وهمي', customer_phone: '0500000000',
  });
  const posId = r.data && r.data.id;
  check('pos credit sale remaining 1000', (r.status === 200 || r.status === 201) && Number(r.data.remaining_amount ?? r.data.credit_amount) === 1000, `status=${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);

  const collectBody = { amount: 400, method: 'card', idempotency_key: 'collect-key-1' };
  r = await req('POST', `/api/inspections/${posId}/collect-receivable`, collectBody);
  check('collect 400 card remaining 600', r.status === 200 && Number(r.data.remaining_amount) === 600, `status=${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
  const collectEntryId = r.data && r.data.cash_entry_id;
  const collectRetry = await req('POST', `/api/inspections/${posId}/collect-receivable`, collectBody);
  check('collect retry idempotent', collectRetry.status === 200 && Number(collectRetry.data.remaining_amount) === 600
    && Number(collectRetry.data.cash_entry_id) === Number(collectEntryId), `status=${collectRetry.status} ${JSON.stringify(collectRetry.data).slice(0, 300)}`);
  r = await req('POST', `/api/inspections/${posId}/collect-receivable`, { amount: 700, method: 'cash' });
  check('collect over remaining rejected', r.status >= 400, `status=${r.status}`);
  r = await req('POST', `/api/inspections/${posId}/collect-receivable`, { amount: 600, method: 'cash', idempotency_key: 'collect-key-2' });
  check('collect 600 cash remaining 0', r.status === 200 && Number(r.data.remaining_amount) === 0, `status=${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
  r = await req('GET', '/api/cash-box');
  const entries = r.data.entries || [];
  const recvSum = entries.filter(e => Number(e.job_order_id) === Number(posId) && e.account === 'customer_receivable')
    .reduce((sum, e) => sum + Number(e.signed_amount || 0), 0);
  check('receivable ledger zero after collection', Math.abs(recvSum) < 0.005, `sum=${recvSum}`);
  const cardSum = entries.filter(e => Number(e.job_order_id) === Number(posId) && e.account === 'card_pending')
    .reduce((sum, e) => sum + Number(e.signed_amount || 0), 0);
  check('card pending 400 from collection', cardSum === 400, `sum=${cardSum}`);
  r = await req('GET', `/api/inspections/${posId}/receipt-voucher`);
  check('voucher remaining 0', Number(r.data.remaining_amount) === 0, JSON.stringify(r.data).slice(0, 300));

  // 1) إغلاق متزامن مكرر: قيد واحد فقط
  r = await mkInspection({});
  const card2 = r.data && r.data.id;
  const [c1, c2] = await Promise.all([
    req('POST', `/api/inspections/${card2}/close-invoice`, { received_amount: 1150, payments: { cash: 1150 }, idempotency_key: 'race-1' }),
    req('POST', `/api/inspections/${card2}/close-invoice`, { received_amount: 1150, payments: { cash: 1150 }, idempotency_key: 'race-2' }),
  ]);
  const okCount = [c1, c2].filter(x => x.status === 200).length;
  r = await req('GET', '/api/cash-box');
  const raceEntries = (r.data.entries || []).filter(e => Number(e.job_order_id) === Number(card2) && e.entry_type === 'receipt');
  check('concurrent close single entry', okCount === 1 && raceEntries.length === 1, `ok=${okCount} entries=${raceEntries.length} statuses=${c1.status},${c2.status}`);
} catch (e) {
  fail++; console.log('FAIL harness :: ' + (e.stack || e));
} finally {
  server.kill('SIGTERM');
  console.log(`RESULT pass=${pass} fail=${fail} tmp=${tmp}`);
  if (fail) console.log('--- server log tail ---\n' + log.slice(-3000));
  process.exit(fail ? 1 : 0);
}
