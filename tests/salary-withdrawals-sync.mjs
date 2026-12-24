import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : ' :: ' + d)); ok ? pass++ : fail++; };

// Static: employee card must prefer actual approved withdrawals over stale stored net_remaining.
const employeeHtml = fs.readFileSync(path.join(repo, 'employee.html'), 'utf8');
const calcStart = employeeHtml.indexOf('const netRemainingFromExcel');
const calc = employeeHtml.slice(calcStart, calcStart + 1400);
check('card-prefers-actual-withdrawals', /recordedWithdrawals\s*>\s*0[\s\S]*withdrawals\s*=\s*recordedWithdrawals/.test(calc)
  && calc.indexOf('recordedWithdrawals') < calc.indexOf('base - netRemainingFromExcel'), calc.slice(0, 500));
check('card-remaining-from-actual', /basicSalaryRemaining[\s\S]*recordedWithdrawals\s*>\s*0[\s\S]*base\s*-\s*withdrawals/.test(calc), calc.slice(0, 700));

// Live: fake employee, base 2500, withdrawals 260 then 800, stale stored net 2240.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'salary-sync-'));
for (const f of ['server.js','db.js','import_clients.js','push-internal.js','tabby-checkout.js','tabby-refund-core.js','package.json','package-lock.json'])
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
const modules = process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules');
if (fs.existsSync(modules)) fs.symlinkSync(modules, path.join(tmp, 'node_modules'), 'dir');
else {
  const install = spawnSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: tmp, encoding: 'utf8', timeout: 240000 });
  check('deps-install', install.status === 0, (install.stderr || install.stdout || '').slice(-500));
}
const PORT = 18197, BASE = `http://127.0.0.1:${PORT}`, env = { ...process.env, PORT: String(PORT) };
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
  r = await req('POST', '/api/employees', { name: 'Fake Salary Employee', username: 'fake_salary', password: 'FakePass123', role: 'technician', section_id: 1, base_salary: 2500 }, admin);
  const empId = r.data.id;
  check('employee-created', !!empId, JSON.stringify(r.data));

  const entry = withdrawals => ({ employees: [{ name: 'Fake Salary Employee', base_salary: 2500, withdrawals, absences: [] }] });
  const first = [
    { date: '2026-12-01', amount: 25 }, { date: '2026-12-03', amount: 30 },
    { date: '2026-12-05', amount: 150 }, { date: '2026-12-09', amount: 55 }
  ];
  r = await req('POST', '/api/employees/import-salaries-detailed', entry(first), admin);
  check('import-260', r.status === 200 && r.data.withdrawals === 4, JSON.stringify(r.data));
  r = await req('GET', '/api/employees', undefined, admin);
  let emp = (r.data || []).find(e => e.id === empId) || {};
  check('stored-after-260', Number(emp.total_withdrawals) === 260 && Number(emp.net_remaining) === 2240, JSON.stringify(emp));

  // Re-import same file shape including the later 800: only the new one is added.
  const full = [...first, { date: '2026-12-17', amount: 800 }];
  r = await req('POST', '/api/employees/import-salaries-detailed', entry(full), admin);
  check('reimport-replaces-period', r.status === 200 && r.data.withdrawals === 5, JSON.stringify(r.data));
  r = await req('GET', '/api/employees', undefined, admin);
  emp = (r.data || []).find(e => e.id === empId) || {};
  check('actual-total-1060', Number(emp.total_withdrawal) === 1060, JSON.stringify(emp));
  check('stored-synced-1060-1440', Number(emp.total_withdrawals) === 1060 && Number(emp.net_remaining) === 1440, JSON.stringify(emp));

  r = await req('GET', `/api/employee-stats/${empId}`, undefined, admin);
  check('stats-actual-1060', Number(r.data.total_withdrawal) === 1060, JSON.stringify(r.data).slice(0, 400));
  check('stats-stored-1440', Number(r.data.net_remaining) === 1440 && Number(r.data.total_withdrawals) === 1060, JSON.stringify(r.data).slice(0, 400));

  // Third import: nothing duplicated, figures unchanged.
  r = await req('POST', '/api/employees/import-salaries-detailed', entry(full), admin);
  check('third-import-replaces-no-duplicates', r.status === 200 && r.data.withdrawals === 5, JSON.stringify(r.data));
  r = await req('GET', '/api/employees', undefined, admin);
  emp = (r.data || []).find(e => e.id === empId) || {};
  check('unchanged-after-third', Number(emp.total_withdrawal) === 1060 && Number(emp.net_remaining) === 1440, JSON.stringify(emp));
} catch (e) { check('exception', false, e.stack + '\n' + log.slice(-2000)); }
finally { server.kill('SIGTERM'); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
