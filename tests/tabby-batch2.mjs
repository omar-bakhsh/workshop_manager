// اختبار الدفعة 2 (استرداد تابي): بيانات وهمية فقط، قاعدة SQLite معزولة
// في مجلد مؤقت وخادم تابي وهمي محلي عبر TABBY_API_BASE. لا مفاتيح حقيقية
// ولا يلمس db.sqlite في المستودع. يحتاج node_modules (NODE_MODULES_DIR أو ./node_modules).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-batch2-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  const src = path.join(repo, f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(tmp, f));
}
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules غير موجودة: ' + nm); process.exit(2); }
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');

// ---------- خادم تابي وهمي ----------
const fakePayments = new Map(); // payment_id -> {id,status,amount,refunds[]}
let fakeSeq = 0;
let failNextRefund = false;
const fake = http.createServer((req, res) => {
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch {}
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const url = req.url;
    if (req.method === 'POST' && url === '/api/v2/checkout') {
      const pid = 'pay_fake_' + (++fakeSeq);
      fakePayments.set(pid, { id: pid, status: 'AUTHORIZED', amount: body.payment && body.payment.amount, refunds: [] });
      return send(200, {
        id: 'sess_fake_' + fakeSeq, status: 'created',
        payment: { id: pid },
        configuration: { available_products: { installments: [{ web_url: 'https://example.invalid/pay/' + pid }] } },
      });
    }
    const m = url.match(/^\/api\/v2\/payments\/([^/]+)(\/(captures|refunds))?$/);
    if (m) {
      const p = fakePayments.get(decodeURIComponent(m[1]));
      if (!p) return send(404, { errorMessage: 'not found' });
      if (req.method === 'GET' && !m[2]) return send(200, { id: p.id, status: p.status, amount: p.amount, refunds: p.refunds });
      if (req.method === 'POST' && m[3] === 'captures') { p.status = 'CLOSED'; return send(200, { id: p.id, status: 'CLOSED', refunds: p.refunds }); }
      if (req.method === 'POST' && m[3] === 'refunds') {
        if (failNextRefund) { failNextRefund = false; return send(400, { errorMessage: 'fake refund rejected' }); }
        const existing = p.refunds.find(r => r.reference_id === body.reference_id);
        if (!existing) {
          p.refunds.push({
            id: 'refund_fake_' + p.id + '_' + (p.refunds.length + 1),
            reference_id: body.reference_id, amount: body.amount,
            created_at: new Date().toISOString(), reason: body.reason || null,
          });
        }
        return send(200, { id: p.id, status: p.status, refunds: p.refunds });
      }
    }
    return send(404, { errorMessage: 'unknown fake route ' + req.method + ' ' + url });
  });
});
await new Promise(r => fake.listen(0, '127.0.0.1', r));
const FAKE_BASE = `http://127.0.0.1:${fake.address().port}`;

const PORT = 18132;
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, PORT: String(PORT), TABBY_API_BASE: FAKE_BASE };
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
async function req(method, p, body, token) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, text };
}
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
async function cashEntries(token) {
  const r = await req('GET', '/api/cash-box', undefined, token);
  return (r.data && r.data.entries) || [];
}
const sumEntries = (entries, pred) => r2(entries.filter(pred).reduce((s, e) => s + Number(e.signed_amount || 0), 0));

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
  const admin = r.data && r.data.token;
  check('admin login', !!admin, JSON.stringify(r.data).slice(0, 200));

  r = await req('POST', '/api/employees', { name: 'استقبال وهمي', username: 'fake_reception', password: 'FakePass123', role: 'reception' }, admin);
  check('reception employee', r.status === 201, JSON.stringify(r.data));
  r = await req('POST', '/api/employees', { name: 'فني وهمي', username: 'fake_tech', password: 'FakePass123', specialty: 'mechanic', role: 'technician' }, admin);
  const techId = r.data && r.data.id;
  check('technician employee', !!techId, JSON.stringify(r.data));
  const reception = (await req('POST', '/api/login', { username: 'fake_reception', password: 'FakePass123' })).data.token;
  const tech = (await req('POST', '/api/login', { username: 'fake_tech', password: 'FakePass123' })).data.token;
  check('reception+tech login', !!reception && !!tech, '');

  // مفاتيح وهمية من المدير فقط
  r = await req('POST', '/api/tabby/settings', { public_key: 'pk_test_fake', secret_key: 'sk_test_fake', merchant_code: 'default', enabled: true }, admin);
  check('admin sets fake tabby keys', r.status === 200 && r.data.secret_key.configured && !JSON.stringify(r.data).includes('sk_test_fake'), JSON.stringify(r.data));
  r = await req('GET', '/api/tabby/settings', undefined, reception);
  check('reception cannot read tabby settings/keys', r.status === 403 && !r.text.includes('sk_test_fake'), `status=${r.status}`);
  r = await req('POST', '/api/tabby/settings', { secret_key: 'sk_test_hacked' }, reception);
  check('reception cannot change tabby keys', r.status === 403, `status=${r.status}`);
  r = await req('POST', '/api/tabby/test', {}, reception);
  check('reception cannot test tabby keys', r.status === 403, `status=${r.status}`);
  r = await req('GET', '/api/settings', undefined, reception);
  check('general settings leak no tabby secret to reception', !r.text.includes('sk_test_fake'), `status=${r.status}`);
  r = await req('GET', '/api/tabby/config', undefined, reception);
  check('reception config has fees only, no key', r.status === 200 && r.data.configured === true && !r.text.includes('sk_test_fake'), JSON.stringify(r.data));
  r = await req('GET', '/api/tabby/payments', undefined, tech);
  check('technician cannot list tabby payments', r.status === 403, `status=${r.status}`);

  const mkStandalone = async (amount, name) => {
    const c = await req('POST', '/api/tabby/checkout', { amount, phone: '0500000000', customer_name: name }, reception);
    const payment = c.data && c.data.payment;
    const s = payment && await req('GET', `/api/tabby/checkout/${payment.id}/status`, undefined, reception);
    return { created: c, payment: s && s.data && s.data.payment };
  };

  // ---- 1) مباشرة: جزئي ثم باقيه، الرسوم متناسبة، العكس بحصة الفاتورة فقط ----
  // فاتورة 1000، نهائي تابي 1097.75 (رسوم 85 + ضريبتها 12.75)
  let a = await mkStandalone(1000, 'عميل مباشر وهمي');
  check('standalone closed total 1097.75', a.payment && a.payment.status === 'closed' && a.payment.total_amount === 1097.75, JSON.stringify(a.payment));
  const aId = a.payment.id, aFake = fakePayments.get(a.payment.payment_id);
  let entries = await cashEntries(reception);
  check('standalone receivable +1000', sumEntries(entries, e => e.entry_type === 'receipt' && e.account === 'tabby_receivable') === 1000,
    JSON.stringify(entries.map(e => [e.entry_type, e.account, e.signed_amount])));

  r = await req('POST', `/api/tabby/checkout/${aId}/refund`, { invoice_share: 250, idempotency_key: 'r-tech' }, tech);
  check('technician refund forbidden server-side', r.status === 403 && aFake.refunds.length === 0, `status=${r.status} fake=${aFake.refunds.length}`);

  const refundBody = { invoice_share: 250, idempotency_key: 'r-partial-1', reason: 'مرتجع وهمي' };
  const [d1, d2] = await Promise.all([
    req('POST', `/api/tabby/checkout/${aId}/refund`, refundBody, reception),
    req('POST', `/api/tabby/checkout/${aId}/refund`, refundBody, reception),
  ]);
  check('reception partial refund 250 -> tabby 274.44 (double click once)',
    [d1, d2].every(x => x.status === 200) && aFake.refunds.length === 1 && Number(aFake.refunds[0].amount) === 274.44,
    `statuses=${d1.status},${d2.status} fake=${JSON.stringify(aFake.refunds)} body=${JSON.stringify(d1.data).slice(0, 300)}`);
  entries = await cashEntries(reception);
  check('partial reversal -250 invoice share only, once',
    entries.filter(e => e.entry_type === 'tabby_refund').length === 1
    && sumEntries(entries, e => e.entry_type === 'tabby_refund') === -250
    && entries.find(e => e.entry_type === 'tabby_refund').account === 'tabby_receivable',
    JSON.stringify(entries.filter(e => e.entry_type === 'tabby_refund')));
  r = await req('GET', '/api/reports/daily-card', undefined, reception);
  check('daily card shows tabby_refund expense',
    ((r.data && r.data.expenses) || []).some(e => e.entry_type === 'tabby_refund' && Number(e.amount_abs) === 250),
    JSON.stringify(r.data && r.data.expenses));

  r = await req('POST', `/api/tabby/checkout/${aId}/refund`, { idempotency_key: 'r-rest-1' }, reception);
  check('reception refunds remainder 750 -> tabby 823.31, total exact 1097.75',
    r.status === 200 && aFake.refunds.length === 2 && Number(aFake.refunds[1].amount) === 823.31
    && r2(aFake.refunds.reduce((s, x) => s + Number(x.amount), 0)) === 1097.75
    && r.data.payment && r.data.payment.refunded_invoice_amount === 1000 && r.data.payment.remaining_invoice_amount === 0,
    `status=${r.status} fake=${JSON.stringify(aFake.refunds)} body=${JSON.stringify(r.data).slice(0, 300)}`);
  entries = await cashEntries(reception);
  check('standalone receivable fully reversed -1000', sumEntries(entries, e => e.entry_type === 'tabby_refund') === -1000, '');
  r = await req('POST', `/api/tabby/checkout/${aId}/refund`, { invoice_share: 1, idempotency_key: 'r-over' }, reception);
  check('refund beyond remaining rejected, no fake call', r.status === 409 && aFake.refunds.length === 2, `status=${r.status}`);

  // ---- 2) إشعار دائن برد تابي مرتبط بكرت ----
  const mkInspection = async () => {
    const c = await req('POST', '/api/inspections', {
      inspector_id: techId, customer_name: 'عميل وهمي', customer_phone: '0500000000',
      car_type: 'سيارة وهمية', car_model: '2099', plate_number: 'TEST1',
      items: [{ category: 'ميكانيكا', service_description: 'خدمة وهمية', quantity: 1, price: 1000, total: 1000, item_type: 'labor', work_type: 'mechanic', technician_id: techId }],
      total_amount: 1000, vat_amount: 150, final_amount: 1150, paid_amount: 0, remaining_amount: 1150,
      status: 'job_order', car_status: 'in_progress',
    }, reception);
    const id = c.data && c.data.id;
    const g = await req('GET', `/api/inspections/${id}`, undefined, reception);
    const items = (g.data && (g.data.items || (g.data.inspection && g.data.inspection.items))) || [];
    return { id, itemId: items[0] && items[0].id };
  };
  const inspB = await mkInspection();
  // حصة فاتورة 1150، نهائي تابي 1262.41
  r = await req('POST', '/api/tabby/checkout', { amount: 1150, phone: '0500000000', inspection_id: inspB.id }, reception);
  const bPay = r.data && r.data.payment;
  r = await req('GET', `/api/tabby/checkout/${bPay.id}/status`, undefined, reception);
  check('linked tabby closed total 1262.41', r.data.payment.status === 'closed' && r.data.payment.total_amount === 1262.41, JSON.stringify(r.data.payment));
  const bFake = fakePayments.get(bPay.payment_id);
  r = await req('POST', `/api/inspections/${inspB.id}/close-invoice`,
    { received_amount: 1150, payments: { tabby: 1150 }, tabby_payment_id: bPay.id, idempotency_key: 'close-b' }, reception);
  check('close invoice paid by linked tabby', r.status === 200, JSON.stringify(r.data).slice(0, 300));

  const noteBody = key => ({
    reason: 'مرتجع وهمي', items: [{ item_id: inspB.itemId, amount_ex_vat: 217.39 }],
    refund: { tabby: 250 }, tabby_idempotency_key: key,
  });
  const [n1, n2] = await Promise.all([
    req('POST', `/api/inspections/${inspB.id}/credit-notes`, noteBody('cn-1'), reception),
    req('POST', `/api/inspections/${inspB.id}/credit-notes`, noteBody('cn-1'), reception),
  ]);
  const noteNums = [n1, n2].map(x => x.data && x.data.note && x.data.note.note_number);
  check('credit note tabby refund actual 274.44, parallel same key one note',
    [n1, n2].every(x => x.status === 200 || x.status === 201) && noteNums[0] && noteNums[0] === noteNums[1]
    && bFake.refunds.length === 1 && Number(bFake.refunds[0].amount) === 274.44,
    `statuses=${n1.status},${n2.status} notes=${noteNums} fake=${JSON.stringify(bFake.refunds)} body=${JSON.stringify(n1.data).slice(0, 300)}`);
  entries = await cashEntries(reception);
  check('credit reversal -250 once, no extra tabby_refund entry for linked',
    entries.filter(e => e.entry_type === 'credit_note_refund' && Number(e.job_order_id) === Number(inspB.id)).length === 1
    && sumEntries(entries, e => e.entry_type === 'credit_note_refund' && Number(e.job_order_id) === Number(inspB.id)) === -250
    && entries.filter(e => e.entry_type === 'tabby_refund').length === 2,
    JSON.stringify(entries.filter(e => e.entry_type.includes('refund')).map(e => [e.entry_type, e.signed_amount, e.job_order_id])));

  // فشل تابي يمنع الإصدار، وإعادة نفس المفتاح تنجح مرة واحدة
  failNextRefund = true;
  r = await req('POST', `/api/inspections/${inspB.id}/credit-notes`, noteBody('cn-2'), reception);
  let notes = await req('GET', `/api/inspections/${inspB.id}/credit-notes`, undefined, reception);
  check('tabby failure blocks credit note issuance',
    r.status >= 400 && Array.isArray(notes.data) && notes.data.length === 1 && bFake.refunds.length === 1,
    `status=${r.status} notes=${notes.data && notes.data.length} fake=${bFake.refunds.length} body=${JSON.stringify(r.data).slice(0, 200)}`);
  r = await req('POST', `/api/inspections/${inspB.id}/credit-notes`, noteBody('cn-2'), reception);
  notes = await req('GET', `/api/inspections/${inspB.id}/credit-notes`, undefined, reception);
  check('retry same key after tabby failure issues once',
    r.status === 201 && notes.data.length === 2 && bFake.refunds.length === 2 && Number(bFake.refunds[1].amount) === 274.44,
    `status=${r.status} notes=${notes.data && notes.data.length} fake=${JSON.stringify(bFake.refunds)}`);

  // ---- 3) منع إشعار تابي بلا عملية مرتبطة (صريح وافتراضي) ----
  const inspC = await mkInspection();
  await req('POST', `/api/inspections/${inspC.id}/close-invoice`,
    { received_amount: 1150, payments: { cash: 1150 }, idempotency_key: 'close-c' }, reception);
  r = await req('POST', `/api/inspections/${inspC.id}/credit-notes`, {
    reason: 'مرتجع وهمي', items: [{ item_id: inspC.itemId, amount_ex_vat: 217.39 }],
    refund: { tabby: 250 }, tabby_idempotency_key: 'cn-nolink',
  }, reception);
  notes = await req('GET', `/api/inspections/${inspC.id}/credit-notes`, undefined, reception);
  check('tabby credit note without linked payment blocked',
    r.status === 409 && Array.isArray(notes.data) && notes.data.length === 0,
    `status=${r.status} notes=${notes.data && notes.data.length} body=${JSON.stringify(r.data).slice(0, 200)}`);

  const inspD0 = await mkInspection();
  await req('POST', `/api/inspections/${inspD0.id}/close-invoice`,
    { received_amount: 1150, payments: { tabby: 1150 }, idempotency_key: 'close-d0' }, reception);
  r = await req('POST', `/api/inspections/${inspD0.id}/credit-notes`, {
    reason: 'مرتجع وهمي', items: [{ item_id: inspD0.itemId, amount_ex_vat: 217.39 }],
    tabby_idempotency_key: 'cn-default-nolink',
  }, reception);
  notes = await req('GET', `/api/inspections/${inspD0.id}/credit-notes`, undefined, reception);
  check('default split allocating tabby without linked payment blocked',
    r.status === 409 && Array.isArray(notes.data) && notes.data.length === 0,
    `status=${r.status} notes=${notes.data && notes.data.length} body=${JSON.stringify(r.data).slice(0, 200)}`);

  // ---- 4) مزامنة استرداد لوحة تابي: مباشرة ----
  let d = await mkStandalone(500, 'عميل لوحة وهمي'); // نهائي 548.88
  const dFake = fakePayments.get(d.payment.payment_id);
  dFake.refunds.push({ id: 'refund_dashboard_d', reference_id: 'dashboard-ref-d', amount: '548.88', created_at: new Date().toISOString(), reason: 'dashboard' });
  r = await req('GET', `/api/tabby/checkout/${d.payment.id}/status`, undefined, reception);
  entries = await cashEntries(reception);
  const dReversals = entries.filter(e => e.entry_type === 'tabby_refund' && Number(e.signed_amount) === -500);
  check('dashboard standalone refund synced, receivable reversed once',
    r.data.payment.refunded_invoice_amount === 500 && r.data.payment.remaining_invoice_amount === 0 && dReversals.length === 1,
    `payment=${JSON.stringify(r.data.payment)} reversals=${dReversals.length}`);
  await req('GET', '/api/tabby/payments', undefined, reception);
  await req('GET', `/api/tabby/checkout/${d.payment.id}/status`, undefined, reception);
  entries = await cashEntries(reception);
  check('dashboard sync idempotent on repeat',
    entries.filter(e => e.entry_type === 'tabby_refund' && Number(e.signed_amount) === -500).length === 1, '');

  // ---- 4ب) استرداد لوحة لمرتبطة: يوسم، والإشعار يستهلكه دون نداء جديد ----
  bFake.refunds.push({ id: 'refund_dashboard_b', reference_id: 'dashboard-ref-b', amount: '274.44', created_at: new Date().toISOString(), reason: 'dashboard' });
  r = await req('GET', `/api/tabby/checkout/${bPay.id}/status`, undefined, reception);
  entries = await cashEntries(reception);
  check('dashboard linked refund flags needs_credit_note, no cash reversal yet',
    r.data.payment.needs_credit_note === true
    && entries.filter(e => e.entry_type === 'credit_note_refund' && Number(e.job_order_id) === Number(inspB.id)).length === 2,
    `payment=${JSON.stringify(r.data.payment)}`);
  const bFakeCount = bFake.refunds.length;
  r = await req('POST', `/api/inspections/${inspB.id}/credit-notes`, noteBody('cn-3'), reception);
  check('credit note consumes dashboard refund without new tabby call',
    r.status === 201 && bFake.refunds.length === bFakeCount,
    `status=${r.status} fake=${bFake.refunds.length} body=${JSON.stringify(r.data).slice(0, 300)}`);
  r = await req('GET', `/api/tabby/checkout/${bPay.id}/status`, undefined, reception);
  check('needs_credit_note cleared after consuming note', r.data.payment.needs_credit_note === false, JSON.stringify(r.data.payment));

  // تقرير صافٍ: إجمالي فواتير 2650 (1000+1150+500)، مسترد 2250، صافٍ 400
  // نهائي إجمالي 2909.04، مسترد 2469.95، صافٍ 439.09
  r = await req('GET', '/api/tabby/payments', undefined, reception);
  const s = (r.data && r.data.summary) || {};
  check('tabby report net after refunds',
    s.success_invoice_gross === 2650 && s.refunded_invoice_total === 2250 && s.success_invoice_total === 400
    && s.success_total_gross === 2909.04 && s.refunded_total === 2469.95 && s.success_total === 439.09,
    JSON.stringify(s));

  // ---- مباشرة سُوّيت ثم استُردت: العكس من البنك ----
  let e = await mkStandalone(200, 'عميل مسوّى وهمي'); // نهائي 219.55
  entries = await cashEntries(reception);
  const balance = sumEntries(entries, x => x.account === 'tabby_receivable');
  r = await req('POST', '/api/cash-box/settle', { source: 'tabby', gross_amount: balance, net_amount: balance, fee_amount: 0 }, reception);
  check('settle tabby receivable', r.status === 200, `balance=${balance} ${JSON.stringify(r.data)}`);
  r = await req('POST', `/api/tabby/checkout/${e.payment.id}/refund`, { idempotency_key: 'r-settled' }, reception);
  entries = await cashEntries(reception);
  const settledReversal = entries.find(x => x.entry_type === 'tabby_refund' && Number(x.signed_amount) === -200);
  check('settled standalone refund reverses from bank',
    r.status === 200 && settledReversal && settledReversal.account === 'bank',
    `status=${r.status} entry=${JSON.stringify(settledReversal)}`);
} catch (err) {
  fail++; console.log('FAIL harness :: ' + (err.stack || err));
} finally {
  server.kill('SIGTERM');
  fake.close();
  console.log(`RESULT pass=${pass} fail=${fail} tmp=${tmp}`);
  if (fail) console.log('--- server log tail ---\n' + log.slice(-3000));
  process.exit(fail ? 1 : 0);
}
