import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' :: ' + d)); ok ? pass++ : fail++; };

// Excel (source of truth) net formula: base - withdrawals - absence
// - institution deposit + target. Deposit already paid out, so it
// reduces remaining; system was adding it (3450 instead of 450).
// Static: admin import must read summary labels from first column too,
// because matrix right half has its own date column and labels live
// only in column A (right-half deposit/base were lost on import).
const adminJs = fs.readFileSync(path.join(repo, 'public/js/admin.js'), 'utf8');
check('import-summary-label-first-column-fallback',
  /summaryLabels\[label\] \|\| summaryLabels\[firstLabel\]|firstLabel/.test(adminJs), 'no first-column label fallback');
check('print-summary-deposit-subtracted',
  /-\s*\n?\s*\(e\.institution_deposit \|\| 0\) \+ \(e\.target_incentive/.test(adminJs), 'print summary still adds deposit');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'salary-deposit-'));
for (const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json','package-lock.json'])
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
const modules = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (fs.existsSync(modules)) fs.symlinkSync(modules, path.join(tmp, 'node_modules'), 'dir');
else {
  const install = spawnSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: tmp, encoding: 'utf8', timeout: 240000 });
  check('deps-install', install.status === 0, (install.stderr || install.stdout || '').slice(-500));
}
const PORT = 18237, BASE = `http://127.0.0.1:${PORT}`, env = { ...process.env, PORT: String(PORT) };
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
  r = await req('POST', '/api/employees', { name: 'Fake Deposit Employee', username: 'fake_deposit', password: 'FakePass123', role: 'technician', section_id: 1, base_salary: 3000 }, admin);
  const empId = r.data.id;
  check('employee-created', !!empId, JSON.stringify(r.data));

  // Excel shape: base 3000, withdrawals 1050, deposit 1500 => net 450.
  const entry = { employees: [{ name: 'Fake Deposit Employee', base_salary: 3000,
    institution_deposit: 1500, target_incentive: 0, absence_deduction: 0,
    withdrawals: [{ date: '2026-12-03', amount: 1050 }], absences: [] }] };
  r = await req('POST', '/api/employees/import-salaries-detailed/preview', entry, admin);
  check('preview-net-450', Number(r.data.previews?.[0]?.remaining_after) === 450, JSON.stringify(r.data));
  r = await req('POST', '/api/employees/import-salaries-detailed', entry, admin);
  check('import-ok', r.status === 200 && r.data.matched === 1, JSON.stringify(r.data));

  r = await req('GET', '/api/employees', undefined, admin);
  let emp = (r.data || []).find(e => e.id === empId) || {};
  check('employees-net-450', Number(emp.net_remaining) === 450, JSON.stringify(emp));

  r = await req('GET', '/api/salaries-summary', undefined, admin);
  emp = (r.data.employees || []).find(e => e.id === empId) || {};
  check('salaries-report-net-450', Number(emp.net_remaining) === 450, JSON.stringify(emp));

  r = await req('GET', '/api/reports/withdrawal-list', undefined, admin);
  emp = (r.data.employees || []).find(e => e.name === 'Fake Deposit Employee') || {};
  check('withdrawal-list-matches-report-450', Number(emp.net_remaining) === 450, JSON.stringify(emp));

  r = await req('GET', `/api/my-finance?employee_id=${empId}`, undefined, admin);
  check('my-finance-net-450', Number(r.data.summary?.net_remaining) === 450, JSON.stringify(r.data.summary));
} catch (e) { check('exception', false, e.stack + '\n' + log.slice(-2000)); }
finally { server.kill('SIGTERM'); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
