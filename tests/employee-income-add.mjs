// إضافة دخل للموظف: المبلغ المدخل يجب أن يحدّث العرض في بطاقة المدير
// وملخص القسم وصفحة الموظف، والإضافة الثانية تتراكم ولا تمسح الأولى.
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
  check('income starts 0', Number(emp.total_income) === 0, 'total_income=' + emp.total_income);

  r = await req('POST', `/api/employees/${emp.id}/income`, { income: 500, details: 'دخل وهمي أول', section_id: secId });
  check('add income 500 accepted', r.status === 200, r.status + ' ' + JSON.stringify(r.data));

  r = await req('GET', '/api/employees');
  const after1 = (r.data || []).find(e => e.id === emp.id);
  check('admin card income updates to 500', Number(after1.total_income) === 500, 'total_income=' + after1.total_income);

  r = await req('GET', '/api/sections-summary');
  const secRow = (r.data || []).find(s => s.id === secId);
  check('section summary income updates to 500', !!secRow && Number(secRow.total_income) === 500, JSON.stringify(secRow));

  r = await req('GET', `/api/employee-stats/${emp.id}`);
  check('employee page income 500', Number(r.data.total_income) === 500, 'total_income=' + r.data.total_income);

  r = await req('POST', `/api/employees/${emp.id}/income`, { income: 300, details: 'دخل وهمي ثان', section_id: secId });
  check('add income 300 accepted', r.status === 200, r.status + ' ' + JSON.stringify(r.data));

  r = await req('GET', '/api/employees');
  const after2 = (r.data || []).find(e => e.id === emp.id);
  check('second addition accumulates to 800 in admin card', Number(after2.total_income) === 800, 'total_income=' + after2.total_income);

  r = await req('GET', `/api/employee-stats/${emp.id}`);
  check('employee page accumulates to 800 after reload', Number(r.data.total_income) === 800, 'total_income=' + r.data.total_income);
  check('both entries kept', Array.isArray(r.data.entries) && r.data.entries.length === 2, 'entries=' + (r.data.entries || []).length);
} catch (e) {
  check('no exception', false, e.message + '\n' + log.slice(-500));
} finally {
  server.kill();
}
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
