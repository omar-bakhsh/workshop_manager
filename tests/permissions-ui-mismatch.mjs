// بند 14: تطابق الصلاحيات والواجهات
// - الرافعات مصممة للفني: يصلها ويعمل على رافعته فقط، مع تحقق حالة/وجود فني/404
// - الاستقبال لا يُمنح صلاحيات مالية جديدة، لكن الواجهة لا تعرض ما لا يصل إليه
// - حذف رسالة الموظف يعمل لصاحبها فقط
// - صفحات معلومات الموظف/الوثائق/ملخص الرواتب تظهر رسالة واضحة عند 403 لا تعطل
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

// ---- فحوص واجهة ساكنة ----
const read = f => fs.readFileSync(path.join(repo, f), 'utf8');
check('ui clients: default-file import hidden for non-admin',
  /role\s*!==\s*'admin'[\s\S]{0,300}btnDefaultImport[\s\S]{0,200}display\s*=\s*'none'/.test(read('clients_manager.html')));
check('ui reports: metrics card hidden for non-admin',
  /role\s*!==\s*'admin'[\s\S]{0,200}metricsCard[\s\S]{0,120}display\s*=\s*'none'/.test(read('reports.html')));
check('ui employees: sections management hidden for non-admin',
  /id=\"sectionsManageBtn\"[\s\S]*role\s*!==\s*'admin'[\s\S]{0,300}sectionsManageBtn[\s\S]{0,200}display\s*=\s*'none'/.test(read('employees_manager.html')));
for (const [f, label] of [['employee_info.html', 'employee info'], ['company_documents.html', 'company documents'], ['salaries_summary.html', 'salaries summary']]) {
  const src = read(f);
  check(`ui ${label}: clear message on 403 instead of crash`,
    /!r\.ok/.test(src) && src.includes('لا تملك صلاحية'));
}
check('sw cache v8.33', read('sw.js').includes('v8.33'));

// ---- خادم معزول ببيانات وهمية ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'perm-ui-'));
for (const f of ['server.js', 'db.js', 'import_clients.js', 'push-internal.js', 'tabby-checkout.js', 'tabby-refund-core.js', 'package.json']) {
  fs.copyFileSync(path.join(repo, f), path.join(tmp, f));
}
fs.symlinkSync(process.env.NODE_MODULES_DIR || path.join(repo, 'node_modules'), path.join(tmp, 'node_modules'), 'dir');
const PORT = 18214;
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, PORT: String(PORT) };
delete env.DB_HOST; delete env.DB_NAME; delete env.DB_USER; delete env.DB_PASSWORD;
const server = spawn(process.execPath, ['server.js'], { cwd: tmp, env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', d => { log += d; });
server.stderr.on('data', d => { log += d; });

async function req(method, p, body, token) {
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
    admin: { password: 'FakePass123' }, lifts: 2, opening: { cash: 0, bank: 0 },
  });
  check('setup', r.status === 200, JSON.stringify(r.data));
  r = await req('POST', '/api/login', { username: 'admin', password: 'FakePass123' });
  const admin = r.data && r.data.token;
  check('admin login', !!admin);

  async function mkUser(name, username, role) {
    const c = await req('POST', '/api/employees', { name, username, password: 'FakePass123', role }, admin);
    const l = await req('POST', '/api/login', { username, password: 'FakePass123' });
    return { id: c.data && c.data.id, token: l.data && l.data.token, createStatus: c.status };
  }
  const tech = await mkUser('فني وهمي', 'fake_tech', 'technician');
  const tech2 = await mkUser('فني وهمي ثان', 'fake_tech2', 'technician');
  const reception = await mkUser('استقبال وهمي', 'fake_reception', 'reception');
  check('users created', !!(tech.id && tech.token && tech2.id && reception.token),
    JSON.stringify({ tech: tech.createStatus, tech2: tech2.createStatus }));

  // الرافعات للفني
  r = await req('GET', '/api/lifts', undefined, tech.token);
  check('technician can list lifts', r.status === 200 && Array.isArray(r.data) && r.data.length === 2, r.status + ' ' + JSON.stringify(r.data).slice(0, 160));
  r = await req('PUT', '/api/lifts/L1', { status: 'working', technician_id: tech.id }, tech.token);
  check('technician starts work on lift (assign self)', r.status === 200, r.status + ' ' + JSON.stringify(r.data));
  r = await req('PUT', '/api/lifts/L1', { status: 'bogus-status' }, tech.token);
  check('invalid lift status rejected 400', r.status === 400, r.status + ' ' + JSON.stringify(r.data));
  r = await req('PUT', '/api/lifts/L1', { technician_id: 999999 }, admin);
  check('nonexistent technician rejected 404', r.status === 404, r.status + ' ' + JSON.stringify(r.data));
  r = await req('PUT', '/api/lifts/L99', { status: 'working' }, admin);
  check('nonexistent lift 404', r.status === 404, r.status);
  r = await req('PUT', '/api/lifts/L2', { status: 'working', technician_id: tech2.id }, admin);
  check('admin assigns lift to other technician', r.status === 200, r.status);
  r = await req('PUT', '/api/lifts/L2', { status: 'parts' }, tech.token);
  check('technician cannot change other technician lift', r.status === 403, r.status + ' ' + JSON.stringify(r.data));
  r = await req('PUT', '/api/lifts/L1', { technician_id: tech2.id }, tech.token);
  check('technician cannot assign lift to someone else', r.status === 403, r.status);
  r = await req('POST', '/api/lifts/L2/release', {}, tech.token);
  check('technician cannot release other technician lift', r.status === 403, r.status);
  r = await req('POST', '/api/lifts/L99/release', {}, tech.token);
  check('release nonexistent lift 404', r.status === 404, r.status);
  r = await req('POST', '/api/lifts/L1/release', {}, tech.token);
  check('technician releases own lift', r.status === 200, r.status + ' ' + JSON.stringify(r.data));

  // حذف رسالة الموظف لصاحبها
  await req('POST', '/api/messages', { employee_id: tech.id, sender: 'employee', message: 'رسالة وهمية' }, tech.token);
  await req('POST', '/api/messages', { employee_id: tech2.id, sender: 'employee', message: 'رسالة وهمية أخرى' }, tech2.token);
  r = await req('GET', `/api/messages/${tech.id}`, undefined, tech.token);
  const myMsg = Array.isArray(r.data) && r.data[0];
  r = await req('GET', `/api/messages/${tech2.id}`, undefined, admin);
  const otherMsg = Array.isArray(r.data) && r.data[0];
  check('messages created', !!(myMsg && otherMsg));
  r = await req('DELETE', `/api/messages/${otherMsg && otherMsg.id}`, undefined, tech.token);
  check('technician cannot delete other employee message', r.status === 403, r.status);
  r = await req('DELETE', '/api/messages/999999', undefined, tech.token);
  check('delete nonexistent message 404', r.status === 404, r.status);
  r = await req('DELETE', `/api/messages/${myMsg && myMsg.id}`, undefined, tech.token);
  check('employee deletes own message', r.status === 200, r.status + ' ' + JSON.stringify(r.data));

  // الاستقبال: لا صلاحيات مالية/رواتب جديدة (حراسة ضد منح زائد)
  for (const [method, p, body, label] of [
    ['GET', '/api/salaries-summary', undefined, 'salaries summary'],
    ['GET', '/api/dashboard-metrics', undefined, 'dashboard metrics'],
    ['GET', '/api/company-documents', undefined, 'company documents'],
    ['GET', '/api/employee-info', undefined, 'employee info'],
    ['POST', '/api/clients/import-default', {}, 'clients default import'],
    ['POST', '/api/sections', { name: 'قسم وهمي' }, 'create section'],
  ]) {
    r = await req(method, p, body, reception.token);
    check(`reception still blocked: ${label}`, r.status === 403, r.status);
  }
} catch (e) {
  check('no exception', false, e.message + '\n' + log.slice(-500));
} finally {
  server.kill();
}
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
