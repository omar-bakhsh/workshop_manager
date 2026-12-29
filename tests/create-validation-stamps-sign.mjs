// بند 15: تحقق الإنشاء، أختام الفاتورة من الخادم، ورفض إعادة التوقيع.
// بيانات وهمية فقط، قاعدة SQLite معزولة في مجلد مؤقت.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fix15-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
}
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (!fs.existsSync(nm)) { console.error('node_modules غير موجودة: ' + nm); process.exit(2); }
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');

const PORT = 18151;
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
async function req(method, p, body, useToken = true) {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(useToken && token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  let r = await req('POST', '/api/setup/complete', {
    establishment: { workshop_name: 'ورشة وهمية للاختبار', vat_number: '300000000000003', commercial_register: '1000000000', national_address: 'عنوان وهمي' },
    admin: { password: 'FakePass123' }, lifts: 1, opening: { cash: 0, bank: 0 },
  }, false);
  check('setup', r.status === 200, JSON.stringify(r.data));
  r = await req('POST', '/api/login', { username: 'admin', password: 'FakePass123' }, false);
  token = (r.data && (r.data.token || r.data.access_token)) || '';
  check('login', !!token, JSON.stringify(r.data).slice(0, 200));
  r = await req('POST', '/api/employees', { name: 'فني وهمي', username: 'fake_tech15', password: 'FakePass123', specialty: 'mechanic', role: 'technician' });
  const techId = r.data && r.data.id;
  check('employee', !!techId, JSON.stringify(r.data));

  const item = (extra = {}) => ({ category: 'ميكانيكا', service_description: 'خدمة وهمية', quantity: 1, price: 1000, total: 1000, item_type: 'labor', work_type: 'mechanic', technician_id: techId, ...extra });
  const card = (extra = {}) => ({
    inspector_id: techId, customer_name: 'عميل وهمي', customer_phone: '0500000000',
    car_type: 'سيارة وهمية', car_model: '2099', plate_number: 'TEST15',
    items: [item()], total_amount: 1000, vat_amount: 150, final_amount: 1150,
    paid_amount: 0, remaining_amount: 1150, status: 'job_order', car_status: 'in_progress', ...extra,
  });

  // كشف فارغ أساسي / سالب
  r = await req('POST', '/api/inspections', { items: [], total_amount: -500, vat_amount: -75, final_amount: -575 });
  check('empty-no-customer-negative rejected', r.status === 400, `status=${r.status} ${JSON.stringify(r.data)}`);
  r = await req('POST', '/api/inspections', card({ items: [] }));
  check('no items rejected', r.status === 400, `status=${r.status}`);
  r = await req('POST', '/api/inspections', card({ customer_name: '  ', customer_phone: '' }));
  check('no customer rejected', r.status === 400, `status=${r.status}`);
  r = await req('POST', '/api/inspections', card({ items: [item({ price: -100, total: -100 })] }));
  check('negative item price rejected', r.status === 400, `status=${r.status}`);
  r = await req('POST', '/api/inspections', card({ items: [item({ quantity: 0 })] }));
  check('zero quantity rejected', r.status === 400, `status=${r.status}`);
  r = await req('POST', '/api/inspections', card({ items: [item({ quantity: -1 })] }));
  check('negative quantity rejected', r.status === 400, `status=${r.status}`);
  r = await req('POST', '/api/inspections', card({ items: [item({ line_discount: 2000 })] }));
  check('line discount over gross rejected', r.status === 400, `status=${r.status}`);
  r = await req('POST', '/api/inspections', card({ discount_amount: -50 }));
  check('negative discount rejected', r.status === 400, `status=${r.status}`);
  r = await req('POST', '/api/inspections', card({ paid_amount: -10 }));
  check('negative paid rejected', r.status === 400, `status=${r.status}`);
  r = await req('POST', '/api/inspections', card({ items: [item({ service_description: '  ' })] }));
  check('blank item description rejected', r.status === 400, `status=${r.status}`);

  // مجاميع متناقضة من العميل يعيد الخادم حسابها
  r = await req('POST', '/api/inspections', card({
    items: [item({ quantity: 2, price: 100, total: 99999 })],
    total_amount: 99999, vat_amount: 99999, final_amount: -1, remaining_amount: -1,
  }));
  const inconsistentId = r.data && r.data.id;
  check('inconsistent totals accepted with server recompute', r.status === 201 && !!inconsistentId, `status=${r.status} ${JSON.stringify(r.data)}`);
  if (inconsistentId) {
    const g = await req('GET', `/api/inspections/${inconsistentId}`);
    check('stored totals recomputed 200/30/230',
      Number(g.data.total_amount) === 200 && Number(g.data.vat_amount) === 30 &&
      Number(g.data.final_amount) === 230 && Number(g.data.remaining_amount) === 230,
      JSON.stringify({ t: g.data.total_amount, v: g.data.vat_amount, f: g.data.final_amount, rem: g.data.remaining_amount }));
  }
  // خصم عام: 1000 - 100 = 900، ضريبة 135، إجمالي 1035
  r = await req('POST', '/api/inspections', card({ discount_amount: 100, total_amount: 1, vat_amount: 1, final_amount: 1 }));
  const discountId = r.data && r.data.id;
  if (discountId) {
    const g = await req('GET', `/api/inspections/${discountId}`);
    check('discount totals recomputed 900/135/1035',
      Number(g.data.total_amount) === 900 && Number(g.data.vat_amount) === 135 && Number(g.data.final_amount) === 1035,
      JSON.stringify({ t: g.data.total_amount, v: g.data.vat_amount, f: g.data.final_amount }));
  } else check('discount totals recomputed 900/135/1035', false, `status=${r.status}`);

  // مسار شرعي: بند مجاني بسعر صفر
  r = await req('POST', '/api/inspections', card({ items: [item({ price: 0, total: 0 })], total_amount: 0, vat_amount: 0, final_amount: 0, remaining_amount: 0 }));
  check('free item price zero accepted', r.status === 201, `status=${r.status} ${JSON.stringify(r.data)}`);

  // تحديث لا يلتف على التحقق
  r = await req('POST', '/api/inspections', card({}));
  const cardId = r.data && r.data.id;
  check('legit card created', r.status === 201 && !!cardId, `status=${r.status}`);
  r = await req('PUT', `/api/inspections/${cardId}`, card({ items: [item({ price: -5, total: -5 })], total_amount: -5, final_amount: -5 }));
  check('update negative item rejected', r.status === 400, `status=${r.status}`);
  r = await req('PUT', `/api/inspections/${cardId}`, card({ total_amount: 77777, vat_amount: 77777, final_amount: 77777, remaining_amount: 77777 }));
  check('update accepted', r.status === 200, `status=${r.status} ${JSON.stringify(r.data)}`);
  {
    const g = await req('GET', `/api/inspections/${cardId}`);
    check('update totals recomputed 1000/150/1150',
      Number(g.data.total_amount) === 1000 && Number(g.data.final_amount) === 1150,
      JSON.stringify({ t: g.data.total_amount, f: g.data.final_amount }));
  }

  // عميل بجوال قصير / خدمة بسعر سالب
  r = await req('POST', '/api/clients', { name: 'عميل وهمي', phone: '123' });
  check('client short phone rejected', r.status === 400, `status=${r.status} ${JSON.stringify(r.data)}`);
  r = await req('POST', '/api/clients', { name: 'عميل وهمي ب', phone: '0500000001' });
  check('client valid phone accepted', r.status === 201, `status=${r.status}`);
  r = await req('POST', '/api/clients', { name: 'عميل وهمي ج', phone: '500000002' });
  check('client 9-digit phone accepted', r.status === 201, `status=${r.status}`);
  r = await req('POST', '/api/clients', { name: 'عميل وهمي د' });
  check('client name only accepted', r.status === 201, `status=${r.status}`);
  r = await req('POST', '/api/services', { category: 'ميكانيكا', service_name: 'خدمة سالبة وهمية', price: -5 });
  check('service negative price rejected', r.status === 400, `status=${r.status}`);
  r = await req('POST', '/api/services', { category: 'ميكانيكا', service_name: 'خدمة مجانية وهمية', price: 0 });
  const svcId = r.data && r.data.id;
  check('service zero price accepted', r.status === 201 && !!svcId, `status=${r.status}`);
  if (svcId) {
    r = await req('PUT', `/api/services/${svcId}`, { category: 'ميكانيكا', service_name: 'خدمة مجانية وهمية', price: -1 });
    check('service update negative price rejected', r.status === 400, `status=${r.status}`);
    r = await req('PUT', `/api/services/${svcId}`, { category: 'ميكانيكا', service_name: '  ', price: 10 });
    check('service update blank name rejected', r.status === 400, `status=${r.status}`);
  }

  // لا رابط توقيع قبل القفل
  r = await req('POST', `/api/inspections/${cardId}/sign-link`, {});
  check('sign link before close rejected', r.status === 409, `status=${r.status} ${JSON.stringify(r.data)}`);

  // تقفيل بختم extra فقط (دون warranty)
  r = await req('POST', `/api/inspections/${cardId}/close-invoice`, {
    received_amount: 1150, payments: { cash: 1150 }, invoice_stamps: ['extra'],
    assignments: [], item_types: {},
  });
  check('close with extra stamp only', r.status === 200 && !!(r.data && r.data.invoice_number), `status=${r.status} ${JSON.stringify(r.data).slice(0, 300)}`);
  {
    const g = await req('GET', `/api/inspections/${cardId}`);
    check('stamps saved on invoice at close', String(g.data.invoice_stamps || '') === 'extra',
      `invoice_stamps=${JSON.stringify(g.data.invoice_stamps)}`);
  }
  r = await req('POST', `/api/inspections/${cardId}/sign-link`, {});
  const signToken = r.data && r.data.token;
  check('sign link after close issued', r.status === 200 && !!signToken, `status=${r.status}`);
  if (signToken) {
    const pub = await req('GET', `/api/public/invoice/${encodeURIComponent(signToken)}`, undefined, false);
    const chosen = pub.data && pub.data.stamps && pub.data.stamps.chosen;
    check('public stamps from server chosen=extra only',
      Array.isArray(chosen) && chosen.length === 1 && chosen[0] === 'extra' &&
      !(pub.data.stamps && pub.data.stamps.warranty_text),
      JSON.stringify(pub.data && pub.data.stamps));
    const sig = 'data:image/png;base64,' + 'A'.repeat(2000);
    r = await req('POST', `/api/public/invoice/${encodeURIComponent(signToken)}/sign`, { signature: sig, method: 'customer_device' }, false);
    check('first signature accepted', r.status === 200, `status=${r.status} ${JSON.stringify(r.data)}`);
    const sig2 = 'data:image/png;base64,' + 'B'.repeat(2000);
    r = await req('POST', `/api/public/invoice/${encodeURIComponent(signToken)}/sign`, { signature: sig2, method: 'customer_device' }, false);
    check('second signature rejected', r.status === 409, `status=${r.status} ${JSON.stringify(r.data)}`);
    r = await req('POST', `/api/inspections/${cardId}/void-signature`, {});
    check('void signature without reason rejected', r.status === 400, `status=${r.status}`);
    r = await req('POST', `/api/inspections/${cardId}/void-signature`, { reason: 'توقيع خاطئ وهمي للاختبار' });
    check('void signature with reason accepted', r.status === 200, `status=${r.status} ${JSON.stringify(r.data)}`);
    {
      const g = await req('GET', `/api/inspections/${cardId}`);
      check('void documented on invoice',
        !g.data.customer_signed_at && !!g.data.customer_signature_voided_at &&
        String(g.data.customer_signature_void_reason || '').includes('خاطئ'),
        JSON.stringify({ signed: g.data.customer_signed_at, voided: g.data.customer_signature_voided_at, reason: g.data.customer_signature_void_reason }));
    }
    r = await req('POST', `/api/public/invoice/${encodeURIComponent(signToken)}/sign`, { signature: sig2, method: 'customer_device' }, false);
    check('re-sign after documented void accepted', r.status === 200, `status=${r.status}`);
  }

  // فحص ثابت: صفحة العميل لا تقرأ الأختام من الرابط، والرابط لا يحملها
  const signHtml = fs.readFileSync(path.join(repo, 'invoice_sign.html'), 'utf8');
  check('invoice_sign ignores stamps URL param', !/get\(['"]stamps['"]\)/.test(signHtml), 'وجدت قراءة stamps من الرابط');
  const jobHtml = fs.readFileSync(path.join(repo, 'job_order.html'), 'utf8');
  check('job_order sign link carries no stamps param', !jobHtml.includes('&stamps='), 'وجد &stamps=');
  check('job_order close sends invoice_stamps', jobHtml.includes('invoice_stamps'), 'لا invoice_stamps في job_order');
  const inspHtml = fs.readFileSync(path.join(repo, 'inspector.html'), 'utf8');
  check('inspector close sends invoice_stamps', inspHtml.includes('invoice_stamps'), 'لا invoice_stamps في inspector');
  const sw = fs.readFileSync(path.join(repo, 'sw.js'), 'utf8');
  check('sw cache v8.33', sw.includes('v8.33'), sw.split('\n').find(l => l.includes('CACHE_NAME')) || '');
} catch (e) {
  fail++;
  console.log('FAIL harness :: ' + (e && e.stack || e));
} finally {
  server.kill();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log('--- server log tail ---\n' + log.slice(-2000));
  process.exit(fail ? 1 : 0);
}
