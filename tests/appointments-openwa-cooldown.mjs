// بند 16: موعد ماض/عشوائي الحالة/مزدوج يرفض، تعديل وإلغاء وحالة،
// وتهدئة OpenWA خادميًا مع تسجيل المرسل. بيانات وهمية وخادم OpenWA وهمي محلي.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} :: ${detail}`); }
}

// واجهة المواعيد: تعديل وإلغاء وحالة (دون حذف أي نص قائم)
const apptHtml = fs.readFileSync(path.join(repo, 'appointments.html'), 'utf8');
check('ui edit control', /saveEdit|تعديل/.test(apptHtml) && /method:\s*'PUT'/.test(apptHtml));
check('ui cancel control', /cancelAppt/.test(apptHtml) && /cancelled/.test(apptHtml));
check('ui status control', /changeStatus/.test(apptHtml) && /confirmed/.test(apptHtml) && /completed/.test(apptHtml));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'appt-openwa-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  if (fs.existsSync(path.join(repo, f))) fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
}
fs.symlinkSync(path.join(repo, 'node_modules'), path.join(tmp, 'node_modules'), 'dir');

// OpenWA وهمي
let openwaHits = [];
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => { openwaHits.push({ url: req.url, body }); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); });
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const mockBase = `http://127.0.0.1:${mock.address().port}`;

const PORT = 18216;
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
const iso = ms => new Date(Date.now() + ms).toISOString().slice(0, 16);
const future = iso(86400000), future2 = iso(2 * 86400000), past = iso(-86400000);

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

  // --- المواعيد ---
  r = await req('POST', '/api/appointments', { customer_name: 'عميل وهمي', customer_phone: '0500000001', appointment_at: past });
  check('past appointment rejected', r.status === 400, r.status + ' ' + JSON.stringify(r.data));
  r = await req('POST', '/api/appointments', { customer_name: 'عميل وهمي', customer_phone: '0500000001', appointment_at: 'not-a-date' });
  check('invalid date rejected', r.status === 400, r.status + ' ' + JSON.stringify(r.data));
  r = await req('POST', '/api/appointments', { customer_name: 'عميل وهمي', customer_phone: '0500000001', appointment_at: future, status: 'random-xyz' });
  check('random status rejected', r.status === 400, r.status + ' ' + JSON.stringify(r.data));

  r = await req('POST', '/api/appointments', { customer_name: 'عميل وهمي', customer_phone: '0500000001', car_type: 'مازدا', appointment_at: future, service_description: 'فحص' });
  check('future appointment accepted', r.status === 200 && !!r.data.id, r.status + ' ' + JSON.stringify(r.data));
  const id1 = r.data.id;

  r = await req('POST', '/api/appointments', { customer_name: 'عميل وهمي', customer_phone: '0500000001', appointment_at: future, service_description: 'فحص' });
  check('duplicate same phone+time rejected', r.status === 409, r.status + ' ' + JSON.stringify(r.data));
  r = await req('POST', '/api/appointments', { customer_name: 'عميل آخر وهمي', customer_phone: '0500000002', appointment_at: future });
  check('same time different customer accepted', r.status === 200, r.status + ' ' + JSON.stringify(r.data));
  const id2 = r.data.id;

  // تعديل
  r = await req('PUT', `/api/appointments/${id1}`, { customer_name: 'عميل وهمي', customer_phone: '0500000001', appointment_at: future2, service_description: 'صيانة', status: 'confirmed' });
  check('edit appointment accepted', r.status === 200, r.status + ' ' + JSON.stringify(r.data));
  r = await req('GET', '/api/appointments');
  const row1 = (r.data.appointments || []).find(a => a.id === id1);
  check('edit reflected with confirmed status', !!row1 && row1.status === 'confirmed' && row1.service_description === 'صيانة' && String(row1.appointment_at).slice(0, 16) === future2, JSON.stringify(row1));

  r = await req('PUT', `/api/appointments/${id1}`, { status: 'random-xyz' });
  check('edit random status rejected', r.status === 400, r.status + ' ' + JSON.stringify(r.data));
  r = await req('PUT', `/api/appointments/${id1}`, { appointment_at: past });
  check('edit to past rejected', r.status === 400, r.status + ' ' + JSON.stringify(r.data));
  r = await req('PUT', `/api/appointments/${id1}`, { customer_phone: '0500000002', appointment_at: future });
  check('edit into duplicate rejected', r.status === 409, r.status + ' ' + JSON.stringify(r.data));
  r = await req('PUT', '/api/appointments/999999', { status: 'confirmed' });
  check('edit missing appointment 404', r.status === 404, r.status + ' ' + JSON.stringify(r.data));

  // حالة ثم إلغاء، وبعد الإلغاء يقبل نفس الجوال والوقت من جديد
  r = await req('PUT', `/api/appointments/${id2}`, { status: 'completed' });
  check('status change to completed', r.status === 200, r.status + ' ' + JSON.stringify(r.data));
  r = await req('PUT', `/api/appointments/${id1}`, { status: 'cancelled' });
  check('cancel appointment', r.status === 200, r.status + ' ' + JSON.stringify(r.data));
  r = await req('GET', '/api/appointments');
  check('cancelled status stored', (r.data.appointments || []).find(a => a.id === id1)?.status === 'cancelled', JSON.stringify(r.data).slice(0, 300));
  r = await req('POST', '/api/appointments', { customer_name: 'عميل وهمي', customer_phone: '0500000001', appointment_at: future2 });
  check('rebook same slot after cancel accepted', r.status === 200, r.status + ' ' + JSON.stringify(r.data));

  // --- OpenWA: تهدئة خادمية + مرسل ---
  r = await req('POST', '/api/settings', { openwa_url: mockBase, openwa_session: 'default', retarget_cooldown_days: '30' });
  check('settings saved', r.status === 200, r.status + ' ' + JSON.stringify(r.data).slice(0, 200));

  r = await req('POST', '/api/retargeting/send-openwa', { phone: '0500000001', plan: 'maintenance', message: '<b>رسالة وهمية</b>' });
  check('first openwa send accepted', r.status === 200 && openwaHits.length === 1, r.status + ' hits=' + openwaHits.length + ' ' + JSON.stringify(r.data));
  check('openwa message plain text', openwaHits.length === 1 && !openwaHits[0].body.includes('<b>'), openwaHits[0]?.body);

  r = await req('POST', '/api/retargeting/send-openwa', { phone: '966500000001', plan: 'maintenance', message: 'رسالة ثانية وهمية' });
  check('second send within cooldown rejected server-side', (r.status === 429 || r.status === 409) && openwaHits.length === 1, r.status + ' hits=' + openwaHits.length + ' ' + JSON.stringify(r.data));

  r = await req('POST', '/api/retargeting/send-openwa', { phone: '0500000001', plan: 'sleeping', message: 'خطة أخرى وهمية' });
  check('different plan not blocked by cooldown', r.status === 200 && openwaHits.length === 2, r.status + ' hits=' + openwaHits.length);
  r = await req('POST', '/api/retargeting/send-openwa', { phone: '0500000002', plan: 'maintenance', message: 'عميل آخر وهمي' });
  check('different phone not blocked by cooldown', r.status === 200 && openwaHits.length === 3, r.status + ' hits=' + openwaHits.length);

  r = await req('POST', '/api/retargeting/log', { phone: '0500000003', plan: 'seasonal', message: 'سجل يدوي وهمي' });
  check('manual log accepted', r.status === 200, r.status + ' ' + JSON.stringify(r.data));

  const dbFile = fs.readdirSync(tmp).find(f => /\.sqlite$|\.db$/.test(f));
  const rows = execFileSync('sqlite3', [path.join(tmp, dbFile),
    "SELECT customer_phone || '|' || plan || '|' || COALESCE(sent_by,'') FROM retargeting_log ORDER BY id;"], { encoding: 'utf8' }).trim().split('\n');
  check('openwa sender recorded', rows.some(x => x.includes(':openwa|admin')), rows.join(' ; '));
  check('manual log sender recorded', rows.some(x => x.startsWith('0500000003|seasonal|admin')), rows.join(' ; '));

  // تهدئة صفر تعطل المنع (قرار الإعدادات)
  r = await req('POST', '/api/settings', { retarget_cooldown_days: '0' });
  r = await req('POST', '/api/retargeting/send-openwa', { phone: '0500000001', plan: 'maintenance', message: 'بعد تعطيل التهدئة وهمي' });
  check('cooldown 0 disables block', r.status === 200 && openwaHits.length === 4, r.status + ' hits=' + openwaHits.length + ' ' + JSON.stringify(r.data));
} catch (e) {
  check('no exception', false, e.message + '\n' + log.slice(-800));
} finally {
  server.kill();
  mock.close();
}
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
