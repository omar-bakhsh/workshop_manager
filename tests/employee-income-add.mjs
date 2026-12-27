// إضافة دخل للموظف تستبدل إجمالي الدخل المعروض ولا تزيد عليه:
// دخل فواتير 1000 ثم إدخال 2000 يصير 2000 لا 3000، في الشاشات الثلاث.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} :: ${detail}`); }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emp-income-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
}
const nm = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
fs.symlinkSync(nm, path.join(tmp, 'node_modules'), 'dir');

const PORT = 18197;
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, PORT: String(PORT) };
delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
let server = spawn(process.execPath, ['server.js'], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'] });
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

  r = await req('GET', '/api/sections');
  const secId = Array.isArray(r.data) && r.data[0] && r.data[0].id;
  r = await req('POST', '/api/employees', { name: 'موظف وهمي', section_id: secId, base_salary: 2000, target: 5000, username: 'fakeemp', password: '1234' });
  check('create employee', r.status === 200 || r.status === 201, r.status + ' ' + JSON.stringify(r.data).slice(0, 200));
  r = await req('GET', '/api/employees');
  const emp = (r.data || []).find(e => e.username === 'fakeemp') || (r.data || [])[0];
  check('employee listed', !!emp, JSON.stringify(r.data).slice(0, 200));

  // دخل فواتير مقفلة 1000 قبل أي إدخال يدوي
  server.kill('SIGTERM'); await new Promise(r => setTimeout(r, 700));
  const dbFile = fs.readdirSync(tmp).find(f => /\.sqlite$|\.db$/.test(f));
  execFileSync('sqlite3', [path.join(tmp, dbFile),
    `INSERT INTO inspections(id,inspector_id,customer_name,status,invoiced_at,locked_at,total_amount,final_amount) VALUES(9001,${emp.id},'عميل وهمي','invoiced','2026-12-10 10:00:00','2026-12-10 10:00:00',1000,1150);` +
    `INSERT INTO inspection_items(id,inspection_id,item_type,service_description,quantity,total,technician_id,work_type,technician_net_income) VALUES(9101,9001,'labor','عمل وهمي',1,1000,${emp.id},'mechanic',1000);`]);
  server = spawn(process.execPath, ['server.js'], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', d => { log += d; }); server.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 60; i++) { try { const h = await fetch(BASE + '/api/health'); if (h.ok) break; } catch {} await new Promise(r => setTimeout(r, 500)); }
  r = await req('POST', '/api/login', { username: 'admin', password: 'FakePass123' }); token = r.data && r.data.token;

  r = await req('GET', '/api/employees');
  const before = (r.data || []).find(e => e.id === emp.id);
  check('invoice income starts 1000', Number(before.total_income) === 1000, 'total_income=' + before.total_income);

  r = await req('POST', `/api/employees/${emp.id}/income`, { income: 2000, details: 'استبدال وهمي', section_id: secId });
  check('replace income 2000 accepted', r.status === 200, r.status + ' ' + JSON.stringify(r.data));

  r = await req('GET', '/api/employees');
  const after1 = (r.data || []).find(e => e.id === emp.id);
  check('admin card replaces 1000 with 2000 not 3000', Number(after1.total_income) === 2000, 'total_income=' + after1.total_income);

  r = await req('GET', '/api/sections-summary');
  const secRow = (r.data || []).find(s => s.id === secId);
  check('section summary replaces with 2000', !!secRow && Number(secRow.total_income) === 2000, JSON.stringify(secRow));

  r = await req('GET', `/api/employee-stats/${emp.id}`);
  check('employee page replaces with 2000', Number(r.data.total_income) === 2000, 'total_income=' + r.data.total_income);

  r = await req('POST', `/api/employees/${emp.id}/income`, { income: 1500, details: 'استبدال ثان وهمي', section_id: secId });
  check('replace income 1500 accepted', r.status === 200, r.status + ' ' + JSON.stringify(r.data));

  r = await req('GET', '/api/employees');
  const after2 = (r.data || []).find(e => e.id === emp.id);
  check('second replace is 1500 in admin card', Number(after2.total_income) === 1500, 'total_income=' + after2.total_income);

  r = await req('GET', '/api/sections-summary');
  const secRow2 = (r.data || []).find(s => s.id === secId);
  check('section summary second replace 1500', !!secRow2 && Number(secRow2.total_income) === 1500, JSON.stringify(secRow2));

  r = await req('GET', `/api/employee-stats/${emp.id}`);
  check('employee page second replace 1500 after reload', Number(r.data.total_income) === 1500, 'total_income=' + r.data.total_income);
} catch (e) {
  check('no exception', false, e.message + '\n' + log.slice(-500));
} finally {
  server.kill();
}
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
