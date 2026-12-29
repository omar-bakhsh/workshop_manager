import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' :: ' + d)); ok ? pass++ : fail++; };

// Omar: daily withdrawal list (كشف السحبيات اليومية) showed 0 for
// employees whose Excel remaining is negative; it must show the
// negative amount as in Excel, not clamp it to zero.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'withdrawal-negative-'));
for (const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json','package-lock.json'])
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
const modules = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (fs.existsSync(modules)) fs.symlinkSync(modules, path.join(tmp, 'node_modules'), 'dir');
else {
  const install = spawnSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: tmp, encoding: 'utf8', timeout: 240000 });
  check('deps-install', install.status === 0, (install.stderr || install.stdout || '').slice(-500));
}
const PORT = 18238, BASE = `http://127.0.0.1:${PORT}`, env = { ...process.env, PORT: String(PORT) };
delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
const server = spawn(process.execPath, ['server.js'], { cwd: tmp, env, stdio: ['ignore','pipe','pipe'] });
let log = ''; server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
async function req(method, p, body, token = '') {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let data; try { data = JSON.parse(t); } catch { data = t; }
  return { status: r.status, data };
}
try {
  for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {} await new Promise(r => setTimeout(r, 500)); }
  let r = await req('POST', '/api/setup/complete', { establishment: { workshop_name: 'ورشة وهمية', vat_number: '300000000000003', commercial_register: '1000000000', national_address: 'عنوان وهمي' }, admin: { password: 'FakePass123' }, lifts: 1, opening: { cash: 0, bank: 0 } });
  check('setup', r.status === 200, JSON.stringify(r.data));
  r = await req('POST', '/api/login', { username: 'admin', password: 'FakePass123' });
  const admin = r.data.token || '';
  r = await req('POST', '/api/employees', { name: 'Fake Negative Employee', username: 'fake_negative', password: 'FakePass123', role: 'technician', section_id: 1, base_salary: 2000 }, admin);
  const empId = r.data.id;
  check('employee-created', !!empId, JSON.stringify(r.data));
  r = await req('POST', '/api/employees', { name: 'Fake Positive Employee', username: 'fake_positive', password: 'FakePass123', role: 'technician', section_id: 1, base_salary: 3000 }, admin);
  check('positive-employee-created', !!r.data.id, JSON.stringify(r.data));

  // Excel shape: base 2000, withdrawals 2600 => remaining -600.
  // Positive control: base 3000, withdrawals 1000 => remaining 2000.
  const entry = { employees: [
    { name: 'Fake Negative Employee', base_salary: 2000, institution_deposit: 0,
      target_incentive: 0, absence_deduction: 0,
      withdrawals: [{ date: '2026-12-03', amount: 2600 }], absences: [] },
    { name: 'Fake Positive Employee', base_salary: 3000, institution_deposit: 0,
      target_incentive: 0, absence_deduction: 0,
      withdrawals: [{ date: '2026-12-03', amount: 1000 }], absences: [] },
  ] };
  r = await req('POST', '/api/employees/import-salaries-detailed', entry, admin);
  check('import-ok', r.status === 200 && r.data.matched === 2, JSON.stringify(r.data));

  r = await req('GET', '/api/salaries-summary', undefined, admin);
  let emp = (r.data.employees || []).find(e => e.id === empId) || {};
  check('salaries-report-negative-minus-600', Number(emp.net_remaining) === -600, JSON.stringify(emp));

  r = await req('GET', '/api/reports/withdrawal-list', undefined, admin);
  emp = (r.data.employees || []).find(e => e.name === 'Fake Negative Employee') || {};
  check('withdrawal-list-negative-minus-600-not-zero', Number(emp.net_remaining) === -600, JSON.stringify(emp));
  check('withdrawal-list-remaining-salary-negative', Number(emp.remaining_salary) === -600, JSON.stringify(emp));
  const pos = (r.data.employees || []).find(e => e.name === 'Fake Positive Employee') || {};
  check('withdrawal-list-positive-unchanged-2000', Number(pos.net_remaining) === 2000, JSON.stringify(pos));
} catch (e) { check('exception', false, e.stack + '\n' + log.slice(-2000)); }
finally { server.kill('SIGTERM'); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
